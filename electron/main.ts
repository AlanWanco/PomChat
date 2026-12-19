/* eslint-disable @typescript-eslint/no-explicit-any */
import { app, BrowserWindow, ipcMain, dialog, clipboard, shell, session, nativeImage, Notification, net } from 'electron';
import { AVATAR_PLACEHOLDER } from '../src/utils/avatarFallback';
import { execFileSync, fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, fileURLToPath as urlToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';
import { registerBiliup } from './biliup';
import { decodeAudioWaveform } from './audioWaveform';
import { encodeAudioVizGridForIpc, getAudioVizGrid, writeAudioVizGridFile } from './audioViz';

const GITHUB_REPO_URL = 'https://github.com/AlanWanco/PomChat';
const GITHUB_LATEST_RELEASE_API = 'https://api.github.com/repos/AlanWanco/PomChat/releases/latest';
const require = createRequire(import.meta.url);
let cachedPatchedBinariesDir: string | null = null;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

process.env.APP_ROOT = path.join(__dirname, '..');
app.disableHardwareAcceleration();

// Configuration file paths (priority order: ~/.config/pomchat > legacy/default locations)
function getConfigFileCandidates() {
  const homeDir = os.homedir();
  const primaryConfigFile = path.join(homeDir, '.config', 'pomchat', 'config.json');
  const legacyConfigFile = path.join(homeDir, '.config', 'podchat', 'config.json');
  const appConfigFile = path.join(process.env.APP_ROOT || '', 'pomchat-config.json');
  const candidates = [primaryConfigFile, legacyConfigFile, appConfigFile];

  // Older builds or manually migrated Windows installations may use Electron's
  // default per-user directory instead of the project's portable path.
  try {
    candidates.splice(2, 0, path.join(app.getPath('userData'), 'config.json'));
  } catch {
    // app.getPath() is unavailable before Electron is ready; the other paths remain valid.
  }

  return [...new Set(candidates)];
}

function readConfigFile(filePath: string) {
  const content = fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
  return JSON.parse(content);
}

function loadConfigFromDisk() {
  for (const configPath of getConfigFileCandidates()) {
    if (!fs.existsSync(configPath)) continue;
    try {
      return { configPath, config: readConfigFile(configPath) };
    } catch (error) {
      console.error(`[Config] Failed to read ${configPath}:`, error);
    }
  }
  return null;
}

// Ensure config directory exists
function ensureConfigDir() {
  const userConfigDir = path.join(os.homedir(), '.config', 'pomchat');
  if (!fs.existsSync(userConfigDir)) {
    fs.mkdirSync(userConfigDir, { recursive: true });
  }
}

function getRemoteAssetCacheDir() {
  const dir = path.join(os.homedir(), '.config', 'pomchat', 'cache', 'remote-assets');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getAvatarGifTranscodeDir() {
  const dir = path.join(os.homedir(), '.config', 'pomchat', 'cache', 'avatar-gif-transcodes');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function getAudioPreviewTranscodeDir() {
  const dir = path.join(os.homedir(), '.config', 'pomchat', 'cache', 'audio-preview-transcodes');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function getRemotionPersistentCacheDirs() {
  const cacheRoot = path.join(os.homedir(), '.config', 'pomchat', 'cache');
  return [
    path.join(cacheRoot, 'remotion-bundles'),
    path.join(cacheRoot, 'remotion-compositor-bin'),
    path.join(cacheRoot, 'background-video-transcodes'),
    path.join(cacheRoot, 'audio-preview-transcodes'),
  ];
}


function getExportLogDir() {
  const dir = path.join(os.homedir(), '.config', 'pomchat', 'export-logs');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getPresetAvatarDir() {
  const dir = path.join(os.homedir(), '.config', 'pomchat', 'avatar');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function collectMediaFiles(config: any) {
  const speakerAvatars = Object.entries(config?.speakers || {})
    .map(([speakerId, speaker]: [string, any]) => ({ speakerId, path: speaker?.avatar || '' }))
    .filter((entry) => entry.path);

  return {
    subtitle: config?.assPath || '',
    audio: config?.audioPath || '',
    background: config?.background?.image || '',
    speakerAvatars,
  };
}

function writeExportLog(entry: Record<string, unknown>) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(getExportLogDir(), `export-${timestamp}.json`);
  fs.writeFileSync(filePath, JSON.stringify(entry, null, 2), 'utf-8');
  return filePath;
}

function getCpuCount() {
  return Math.max(1, typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length);
}

function patchMacCompositorBinaries() {
  if (process.platform !== 'darwin') {
    return null;
  }

  if (cachedPatchedBinariesDir) {
    return cachedPatchedBinariesDir;
  }

  const compositorPkgName = process.arch === 'arm64'
    ? '@remotion/compositor-darwin-arm64/package.json'
    : '@remotion/compositor-darwin-x64/package.json';
  const pkgJsonPath = require.resolve(compositorPkgName);
  const sourceDir = path.dirname(pkgJsonPath);
  const hash = crypto.createHash('sha1').update(sourceDir).digest('hex').slice(0, 8);
  const tempRoot = fs.realpathSync.native ? fs.realpathSync.native(os.tmpdir()) : fs.realpathSync(os.tmpdir());
  const targetDir = path.join(tempRoot, `pomchat-remotion-bin-${process.arch}-${hash}-${process.pid}`);
  const marker = path.join(targetDir, '.patched-v2');

  if (!fs.existsSync(marker)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
    fs.cpSync(sourceDir, targetDir, { recursive: true });

    const dylibs = fs.readdirSync(targetDir).filter((name) => name.endsWith('.dylib'));
    const patchTarget = (filePath: string) => {
      dylibs.forEach((libName) => {
        execFileSync('install_name_tool', ['-change', libName, `@loader_path/${libName}`, filePath]);
      });
    };

    dylibs.forEach((libName) => {
      const dylibPath = path.join(targetDir, libName);
      execFileSync('install_name_tool', ['-id', `@loader_path/${libName}`, dylibPath]);
      patchTarget(dylibPath);
    });

    ['ffmpeg', 'ffprobe', 'remotion'].forEach((binary) => {
      patchTarget(path.join(targetDir, binary));
    });

    const signTarget = (filePath: string) => {
      execFileSync('codesign', ['--force', '--sign', '-', '--timestamp=none', filePath]);
    };

    dylibs.forEach((libName) => {
      signTarget(path.join(targetDir, libName));
    });
    ['ffmpeg', 'ffprobe', 'remotion'].forEach((binary) => {
      signTarget(path.join(targetDir, binary));
    });

    fs.writeFileSync(marker, 'ok');
  }

  cachedPatchedBinariesDir = targetDir;
  return cachedPatchedBinariesDir;
}

function getExportWorkerPath() {
  const appRoot = process.env.APP_ROOT || process.cwd();
  const workerCandidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'remotion-worker.cjs') : null,
    path.join(appRoot, 'app.asar.unpacked', 'electron', 'remotion-worker.cjs'),
    path.join(appRoot, 'electron', 'remotion-worker.cjs'),
  ].filter(Boolean) as string[];
  const workerPath = workerCandidates.find((p) => fs.existsSync(p)) || workerCandidates[workerCandidates.length - 1];
  if (!workerPath || !fs.existsSync(workerPath)) {
    throw new Error(`Export worker not found. Tried: ${workerCandidates.join(', ')}`);
  }
  return workerPath;
}

function resolveRemotionBinary(binaryName: 'ffmpeg' | 'ffprobe') {
  const patchedDir = patchMacCompositorBinaries();
  if (patchedDir) {
    const patchedBinaryPath = path.join(patchedDir, process.platform === 'win32' ? `${binaryName}.exe` : binaryName);
    if (fs.existsSync(patchedBinaryPath)) {
      return patchedBinaryPath;
    }
  }

  const appRoot = process.env.APP_ROOT || process.cwd();
  const remotionDirs = [
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', '@remotion') : null,
    path.join(appRoot, 'app.asar.unpacked', 'node_modules', '@remotion'),
    path.join(appRoot, 'node_modules', '@remotion'),
  ].filter(Boolean) as string[];

  for (const dir of remotionDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir)) {
      if (!entry.startsWith('compositor-')) continue;
      const binaryPath = path.join(dir, entry, process.platform === 'win32' ? `${binaryName}.exe` : binaryName);
      if (fs.existsSync(binaryPath)) {
        return binaryPath;
      }
    }
  }

  try {
    const pkgPath = require.resolve(`@remotion/compositor-${process.platform}-${process.arch}/package.json`);
    const binaryPath = path.join(path.dirname(pkgPath), process.platform === 'win32' ? `${binaryName}.exe` : binaryName);
    if (fs.existsSync(binaryPath)) {
      return binaryPath;
    }
  } catch {
    // Fall back to PATH below.
  }

  return process.platform === 'win32' ? `${binaryName}.exe` : binaryName;
}

function probeHasAudioStream(inputPath: string) {
  try {
    const output = execFileSync(resolveRemotionBinary('ffprobe'), [
      '-v', 'error',
      '-select_streams', 'a:0',
      '-show_entries', 'stream=index',
      '-of', 'csv=p=0',
      inputPath,
    ], { ...mediaProcessOptions, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
    return output.length > 0;
  } catch {
    return false;
  }
}

function probeOutputMedia(outputPath: string) {
  if (!outputPath || !fs.existsSync(outputPath)) {
    return null;
  }
  try {
    const raw = execFileSync(resolveRemotionBinary('ffprobe'), [
      '-v', 'error',
      '-show_entries', 'stream=index,codec_type,codec_name,pix_fmt:stream_tags=encoder,alpha_mode:format=duration',
      '-of', 'json',
      outputPath,
    ], { ...mediaProcessOptions, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
    const parsed = JSON.parse(raw);
    const streams = Array.isArray(parsed?.streams)
      ? parsed.streams.map((stream: any) => {
          const tags = stream.tags || {};
          return {
            index: stream.index,
            codecType: stream.codec_type || null,
            codecName: stream.codec_name || null,
            pixelFormat: stream.pix_fmt || null,
            encoder: tags.encoder || tags.ENCODER || null,
            alphaMode: tags.alpha_mode || tags.ALPHA_MODE || null,
          };
        })
      : [];
    const duration = Number(parsed?.format?.duration);
    return {
      durationSeconds: Number.isFinite(duration) ? duration : null,
      streams,
    };
  } catch {
    return null;
  }
}

function replaceExportOutput(sourcePath: string, outputPath: string) {
  if (path.resolve(sourcePath) === path.resolve(outputPath)) {
    return;
  }

  if (process.platform !== 'win32' || !fs.existsSync(outputPath)) {
    fs.renameSync(sourcePath, outputPath);
    return;
  }

  const backupPath = `${outputPath}.pomchat-previous-${process.pid}-${Date.now()}`;
  fs.renameSync(outputPath, backupPath);
  try {
    fs.renameSync(sourcePath, outputPath);
    fs.rmSync(backupPath, { force: true });
  } catch (error) {
    try {
      if (fs.existsSync(outputPath)) fs.rmSync(outputPath, { force: true });
      if (fs.existsSync(backupPath)) fs.renameSync(backupPath, outputPath);
    } catch {
      // Preserve the original error; the failed replacement is reported to the user.
    }
    throw error;
  }
}

function muxPcmAudioIntoVideo({
  silentVideoPath,
  audioSourcePath,
  outputPath,
  startTime,
  duration,
}: {
  silentVideoPath: string;
  audioSourcePath: string;
  outputPath: string;
  startTime: number;
  duration: number;
}) {
  const ffmpegBinary = resolveRemotionBinary('ffmpeg');
  const exportDuration = Math.max(0.1, Number.isFinite(duration) ? duration : 0.1);
  const baseArgs = [
    '-y',
    '-i', silentVideoPath,
    ...(startTime > 0 ? ['-ss', String(startTime)] : []),
    '-t', String(exportDuration),
    '-i', audioSourcePath,
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-c:v', 'copy',
    '-c:a', 'pcm_s16le',
    '-af', 'aresample=async=1:first_pts=0',
    '-movflags', '+faststart',
    '-avoid_negative_ts', 'make_zero',
    '-t', String(exportDuration),
    outputPath,
  ];

  execFileSync(ffmpegBinary, baseArgs, { ...mediaProcessOptions, stdio: 'pipe' });
  return {
    audioMode: 'pcm-transcode',
    audioEncoder: 'pcm_s16le',
  };
}

function runConcatMp4(segmentPaths: string[], outputPath: string) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pomchat-concat-'));
  const listPath = path.join(tempDir, 'segments.txt');
  const escapeConcatPath = (value: string) => value.replace(/'/g, `'\\''`);

  fs.writeFileSync(
    listPath,
    segmentPaths.map((segmentPath) => `file '${escapeConcatPath(path.resolve(segmentPath))}'`).join('\n'),
    'utf-8'
  );

  try {
    const ffmpegBinary = resolveRemotionBinary('ffmpeg');

    try {
      execFileSync(ffmpegBinary, [
        '-y',
        '-fflags', '+genpts',
        '-f', 'concat',
        '-safe', '0',
        '-i', listPath,
        '-c', 'copy',
        '-movflags', '+faststart',
        '-avoid_negative_ts', 'make_zero',
        outputPath,
      ], { ...mediaProcessOptions, stdio: 'pipe' });
      return {
        mode: 'copy',
        videoEncoder: null,
        audioEncoder: null,
      };
    } catch {
      const hasAudioInAllSegments = segmentPaths.every((segmentPath) => probeHasAudioStream(segmentPath));
      execFileSync(ffmpegBinary, [
        '-y',
        '-i', segmentPaths[0],
        '-i', segmentPaths[1],
        '-filter_complex', hasAudioInAllSegments
          ? '[0:v:0][0:a:0][1:v:0][1:a:0]concat=n=2:v=1:a=1[outv][outa]'
          : '[0:v:0][1:v:0]concat=n=2:v=1:a=0[outv]',
        '-map', '[outv]',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '20',
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        ...(hasAudioInAllSegments
          ? ['-map', '[outa]', '-c:a', 'pcm_s16le', '-af', 'aresample=async=1:first_pts=0']
          : []),
        outputPath,
      ], { ...mediaProcessOptions, stdio: 'pipe' });
      return {
        mode: 'reencode',
        videoEncoder: 'libx264',
        audioEncoder: hasAudioInAllSegments ? 'pcm_s16le' : null,
      };
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

const activeExportWorkers = new Set<any>();
const MAX_WORKER_LOG_CHARS = 64 * 1024;
const WORKER_LOG_TRUNCATION_MARKER = '\n...[worker log truncated]...\n';

function compactWorkerLog(text: string) {
  return stripVTControlCharacters(text)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => !/Setting the current frame to \d+|delayRender\(\).*handle was cleared after \d+ms/.test(line))
    .join('\n');
}

function appendWorkerLog(current: string, chunk: Buffer | string) {
  const combined = compactWorkerLog(current + chunk.toString());
  if (combined.length <= MAX_WORKER_LOG_CHARS) return combined;
  const available = Math.max(0, MAX_WORKER_LOG_CHARS - WORKER_LOG_TRUNCATION_MARKER.length);
  const headLength = Math.ceil(available * 0.4);
  const tailLength = Math.max(0, available - headLength);
  return `${combined.slice(0, headLength)}${WORKER_LOG_TRUNCATION_MARKER}${combined.slice(-tailLength)}`;
}

const mediaProcessOptions = { windowsHide: true };

function runWorkerExport(workerPath: string, config: any, onProgress?: (payload: any) => void) {
  return new Promise<any>((resolve, reject) => {
    let workerStdErr = '';
    let workerStdOut = '';
    let settled = false;

    const workerCwd = app.getPath('userData');
    fs.mkdirSync(workerCwd, { recursive: true });
    const worker = fork(workerPath, [], {
      ...mediaProcessOptions,
      cwd: workerCwd,
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
      env: {
        ...process.env,
        APP_ROOT: process.env.APP_ROOT || process.cwd(),
        VITE_PUBLIC: process.env.VITE_PUBLIC || '',
      },
    });
    activeExportWorkers.add(worker);

    worker.stdout?.on('data', (chunk) => {
      workerStdOut = appendWorkerLog(workerStdOut, chunk);
    });

    worker.stderr?.on('data', (chunk) => {
      workerStdErr = appendWorkerLog(workerStdErr, chunk);
    });

    const timeout = setTimeout(() => {
      finishReject(new Error('Export timeout: operation took too long'));
      worker.kill();
    }, 5 * 60 * 60 * 1000);

    const finishResolve = (value: any) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      activeExportWorkers.delete(worker);
      resolve(value);
    };

    const finishReject = (error: Error & { cancelled?: boolean }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      activeExportWorkers.delete(worker);
      reject(error);
    };

    worker.on('message', (message: any) => {
      if (!message) return;
      if (message.type === 'progress') {
        onProgress?.(message.payload);
        return;
      }

      if (message.type === 'result') {
        finishResolve({
          ...message.payload,
          workerDetails: {
            stdout: workerStdOut.trim() || null,
            stderr: workerStdErr.trim() || null,
          },
        });
        worker.kill();
        return;
      }

      if (message.type === 'error') {
        const detail = [message.payload?.message, workerStdErr.trim() || '', workerStdOut.trim() || ''].filter(Boolean).join('\n');
        const error = new Error(detail || 'Export failed') as Error & { cancelled?: boolean };
        error.cancelled = message.payload?.cancelled === true;
        finishReject(error);
        worker.kill();
      }
    });

    worker.on('error', (error) => {
      finishReject(error as Error & { cancelled?: boolean });
    });

    worker.on('exit', (code) => {
      if (settled) return;
      const detail = code && code !== 0
        ? [
            `Export worker exited with code ${code}`,
            workerStdErr.trim() || '',
            workerStdOut.trim() || '',
          ].filter(Boolean).join('\n')
        : 'Export worker exited before returning a result';
      finishReject(new Error(detail));
    });

    try {
      worker.send({
        type: 'render',
        payload: config,
      });
    } catch (error) {
      finishReject(error instanceof Error ? error : new Error(String(error)));
      worker.kill();
    }
  });
}

const preparingExports = new Set<AbortController>();
ipcMain.handle('cancel-export', () => {
  for (const controller of preparingExports) controller.abort();
  let cancelledWorkers = 0;
  for (const worker of activeExportWorkers) {
    try {
      worker.send({ type: 'cancel' });
      cancelledWorkers += 1;
    } catch {
      // The worker may have exited between the set iteration and send().
    }
  }
  return preparingExports.size > 0 || cancelledWorkers > 0;
});

function getPomchatRemotionTempEntries() {
  const tempDir = os.tmpdir();
  if (!fs.existsSync(tempDir)) {
    return [];
  }

  const SAFE_PREFIXES = ['pomchat-remotion-', 'remotion-'];
  return fs.readdirSync(tempDir)
    .filter((name) => SAFE_PREFIXES.some((prefix) => name.startsWith(prefix)))
    .map((name) => path.join(tempDir, name));
}

function getPathSizeStats(targetPath: string): { bytes: number; files: number } {
  if (!targetPath || !fs.existsSync(targetPath)) {
    return { bytes: 0, files: 0 };
  }

  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    return { bytes: stat.size, files: 1 };
  }

  if (!stat.isDirectory()) {
    return { bytes: 0, files: 0 };
  }

  let bytes = 0;
  let files = 0;
  const stack = [targetPath];

  while (stack.length > 0) {
    const current = stack.pop() as string;
    for (const name of fs.readdirSync(current)) {
      const child = path.join(current, name);
      const childStat = fs.statSync(child);
      if (childStat.isDirectory()) {
        stack.push(child);
      } else if (childStat.isFile()) {
        bytes += childStat.size;
        files += 1;
      }
    }
  }

  return { bytes, files };
}

async function applyProxySettings(proxy: unknown) {
  const proxyRules = typeof proxy === 'string' ? proxy.trim() : '';

  if (proxyRules) {
    process.env.HTTP_PROXY = proxyRules;
    process.env.HTTPS_PROXY = proxyRules;
    process.env.http_proxy = proxyRules;
    process.env.https_proxy = proxyRules;
  } else {
    delete process.env.HTTP_PROXY;
    delete process.env.HTTPS_PROXY;
    delete process.env.http_proxy;
    delete process.env.https_proxy;
  }

  await session.defaultSession.setProxy({
    proxyRules,
    proxyBypassRules: '<local>'
  });

  if (win) {
    await win.webContents.session.setProxy({
      proxyRules,
      proxyBypassRules: '<local>'
    });
  }
}

function guessExtensionFromContentType(contentType: string | null) {
  const type = (contentType || '').toLowerCase();
  if (type.includes('image/png')) return '.png';
  if (type.includes('image/jpeg')) return '.jpg';
  if (type.includes('image/webp')) return '.webp';
  if (type.includes('image/gif')) return '.gif';
  if (type.includes('image/svg')) return '.svg';
  return '';
}

function saveImageBufferToCache(buffer: Buffer, contentType?: string | null, preferredName?: string | null) {
  const cacheDir = getRemoteAssetCacheDir();
  const preferredExtension = preferredName ? path.extname(preferredName).toLowerCase() : '';
  const extension = guessExtensionFromContentType(contentType || null) || preferredExtension || '.png';
  const hash = crypto.createHash('sha1').update(buffer).digest('hex');
  const outputPath = path.join(cacheDir, `${hash}${extension}`);

  if (!fs.existsSync(outputPath)) {
    fs.writeFileSync(outputPath, buffer);
  }

  return outputPath;
}

function ensureProjectAssetsDir(projectFilePath: string) {
  const projectDir = path.dirname(resolveAppFilePath(projectFilePath));
  const assetsDir = path.join(projectDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  return assetsDir;
}

function createUniqueProjectAssetPath(projectFilePath: string, preferredName?: string | null, fallbackExtension?: string | null) {
  const assetsDir = ensureProjectAssetsDir(projectFilePath);
  const rawName = (preferredName || '').trim();
  const parsed = rawName ? path.parse(rawName) : null;
  const extension = (parsed?.ext || fallbackExtension || '.bin').toLowerCase();
  const baseName = sanitizeFileStem(parsed?.name || 'asset');
  let attempt = 0;

  while (true) {
    const fileName = attempt === 0 ? `${baseName}${extension}` : `${baseName}-${attempt + 1}${extension}`;
    const outputPath = path.join(assetsDir, fileName);
    if (!fs.existsSync(outputPath)) {
      return outputPath;
    }
    attempt += 1;
  }
}

function importFileToProjectAssets(projectFilePath: string, sourcePath: string, preferredName?: string | null) {
  const resolvedSourcePath = resolveProjectResourcePath(projectFilePath, sourcePath);
  if (!resolvedSourcePath || !fs.existsSync(resolvedSourcePath)) {
    throw new Error('Source file does not exist');
  }

  const stat = fs.statSync(resolvedSourcePath);
  if (!stat.isFile()) {
    throw new Error('Source path is not a file');
  }

  const normalizedSource = path.resolve(resolvedSourcePath);
  const assetsDir = ensureProjectAssetsDir(projectFilePath);
  const normalizedAssetsDir = path.resolve(assetsDir);
  if (normalizedSource === normalizedAssetsDir || normalizedSource.startsWith(`${normalizedAssetsDir}${path.sep}`)) {
    return {
      storedPath: toProjectRelativePath(projectFilePath, normalizedSource),
      absolutePath: normalizedSource,
    };
  }

  const outputPath = createUniqueProjectAssetPath(projectFilePath, preferredName || path.basename(normalizedSource), path.extname(normalizedSource));
  fs.copyFileSync(normalizedSource, outputPath);
  return {
    storedPath: toProjectRelativePath(projectFilePath, outputPath),
    absolutePath: outputPath,
  };
}

function saveImageBufferToProjectAssets(projectFilePath: string, buffer: Buffer, contentType?: string | null, preferredName?: string | null) {
  const preferredExtension = preferredName ? path.extname(preferredName).toLowerCase() : '';
  const extension = guessExtensionFromContentType(contentType || null) || preferredExtension || '.png';
  const outputPath = createUniqueProjectAssetPath(projectFilePath, preferredName || 'clipboard-image', extension);
  fs.writeFileSync(outputPath, buffer);
  return {
    storedPath: toProjectRelativePath(projectFilePath, outputPath),
    absolutePath: outputPath,
  };
}

function fetchRemoteWithSession(urlString: string, timeoutMs: number, cancel?: AbortSignal) {
  const url = new URL(urlString);
  const timeout = AbortSignal.timeout(timeoutMs);
  return net.fetch(urlString, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 PomChat/1.0',
        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        'Referer': `${url.origin}/`
      },
      redirect: 'follow',
      signal: cancel ? AbortSignal.any([timeout, cancel]) : timeout,
  });
}

async function cacheRemoteAssetToDisk(assetUrl: string, timeoutMs = 12000, cancel?: AbortSignal): Promise<string | null> {
  if (!assetUrl || !/^https?:\/\//i.test(assetUrl)) {
    return null;
  }
  const url = new URL(assetUrl);
  const cacheDir = getRemoteAssetCacheDir();
  const hash = crypto.createHash('sha1').update(assetUrl).digest('hex');
  const urlExtension = path.extname(url.pathname || '').toLowerCase();

  const existing = fs.readdirSync(cacheDir).find((name) => name.startsWith(`${hash}.`));
  if (existing) {
    return path.join(cacheDir, existing);
  }

  const response = await fetchRemoteWithSession(assetUrl, timeoutMs, cancel);
  if (!response.ok) {
    throw new Error(`Failed to cache remote asset: ${response.status} ${response.statusText}`);
  }

  const contentType = response.headers.get('content-type');
  const extension = guessExtensionFromContentType(contentType) || urlExtension || '.bin';
  const outputPath = path.join(cacheDir, `${hash}${extension}`);
  const arrayBuffer = await response.arrayBuffer();
  fs.writeFileSync(outputPath, Buffer.from(arrayBuffer));
  return outputPath;
}

// The IPC payload is a private copy. Resolve each avatar once for all frames and workers.
async function prepareExportAvatars(speakers: Record<string, { avatar?: string }>, signal: AbortSignal) {
  const downloads = new Map<string, Promise<string | null>>();
  await Promise.all(Object.values(speakers).map(async (speaker) => {
    const url = speaker.avatar?.trim();
    if (!url || !/^https?:\/\//i.test(url)) return;
    let download = downloads.get(url);
    if (!download) {
      download = cacheRemoteAssetToDisk(url, 8000, signal).catch(() => {
        if (!signal.aborted) console.warn('[Export] Avatar unavailable, using placeholder');
        return null;
      });
      downloads.set(url, download);
    }
    speaker.avatar = (await download) ?? AVATAR_PLACEHOLDER;
  }));
}

async function persistAvatarToPresetDir(projectFilePath: string | null | undefined, value: string, preferredName?: string | null) {
  const avatarDir = getPresetAvatarDir();
  const trimmed = (value || '').trim();
  if (!trimmed) {
    throw new Error('Empty avatar value');
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const url = new URL(trimmed);
    const response = await fetchRemoteWithSession(trimmed, 15000);
    if (!response.ok) {
      throw new Error(`Failed to fetch avatar: ${response.status} ${response.statusText}`);
    }
    const contentType = response.headers.get('content-type');
    const urlExt = path.extname(url.pathname || '').toLowerCase();
    const extension = guessExtensionFromContentType(contentType) || urlExt || '.png';
    const buffer = Buffer.from(await response.arrayBuffer());
    const outputPath = createUniqueAvatarPath(avatarDir, preferredName, extension);
    fs.writeFileSync(outputPath, buffer);
    return outputPath;
  }
  const resolved = projectFilePath
    ? resolveProjectResourcePath(projectFilePath, trimmed)
    : (path.isAbsolute(trimmed) || trimmed.startsWith('\\\\') ? trimmed : resolveAppFilePath(trimmed));
  if (!resolved || !fs.existsSync(resolved)) {
    throw new Error('Avatar file does not exist');
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new Error('Avatar path is not a file');
  }
  const normalized = path.resolve(resolved);
  const normalizedAvatarDir = path.resolve(avatarDir);
  if (normalized.startsWith(`${normalizedAvatarDir}${path.sep}`) || normalized === normalizedAvatarDir) {
    return normalized;
  }
  const extension = path.extname(normalized).toLowerCase() || '.png';
  const outputPath = createUniqueAvatarPath(avatarDir, preferredName, extension);
  fs.copyFileSync(normalized, outputPath);
  return outputPath;
}

function createUniqueAvatarPath(avatarDir: string, preferredName: string | null | undefined, fallbackExtension: string) {
  const rawName = (preferredName || '').trim();
  const parsed = rawName ? path.parse(rawName) : null;
  const extension = (parsed?.ext || fallbackExtension || '.png').toLowerCase();
  const baseName = sanitizeFileStem(parsed?.name || 'avatar');
  let attempt = 0;
  while (true) {
    const fileName = attempt === 0 ? `${baseName}${extension}` : `${baseName}-${attempt + 1}${extension}`;
    const outputPath = path.join(avatarDir, fileName);
    if (!fs.existsSync(outputPath)) {
      return outputPath;
    }
    attempt += 1;
  }
}

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL'];
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron');
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist');

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, 'public') : RENDERER_DIST;

let win: BrowserWindow | null;
let allowWindowClose = false;
let pendingWindowCloseRequest = false;
let appCloseListenerReady = false;

function updateNativeExportProgress(progress: unknown) {
  if (!win || win.isDestroyed()) {
    return;
  }

  const numericProgress = typeof progress === 'number' && Number.isFinite(progress) ? progress : 0;
  const normalizedProgress = Math.max(0, Math.min(1, numericProgress));
  try {
    // Electron maps this to the Windows taskbar and macOS Dock. Linux support
    // is desktop-environment dependent, so keep it best-effort as well.
    win.setProgressBar(normalizedProgress);
  } catch {
    // Unsupported desktop integrations must not affect exporting.
  }
}

function clearNativeExportProgress() {
  if (!win || win.isDestroyed()) {
    return;
  }

  try {
    win.setProgressBar(-1);
  } catch {
    // Unsupported desktop integrations must not affect exporting.
  }
}

function sendExportProgress(payload: any) {
  updateNativeExportProgress(payload?.progress);
  win?.webContents.send('export-progress', payload);
}

function resolveAppFilePath(filePath: string) {
  if (!filePath) {
    return filePath;
  }

  const normalized = filePath.replace(/\\/g, '/');
  if (normalized.startsWith('/projects/') || normalized.startsWith('projects/')) {
    return path.join(process.env.VITE_PUBLIC || process.env.APP_ROOT || '', normalized.replace(/^\//, ''));
  }

  return filePath;
}

function resolveLocalMediaPath(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  const trimmed = value.trim();
  if (/^file:/i.test(trimmed)) {
    try {
      const filePath = urlToPath(trimmed);
      return path.isAbsolute(filePath) ? filePath : null;
    } catch {
      return null;
    }
  }
  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return null;
  }

  const resolved = resolveAppFilePath(trimmed);
  return path.isAbsolute(resolved) ? resolved : null;
}

function resolveProjectResourcePath(projectFilePath: string, resourcePath: string) {
  if (!resourcePath) return resourcePath;
  const trimmed = resourcePath.trim();
  if (!trimmed) return trimmed;
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  if (trimmed.startsWith('file://')) {
    try {
      return urlToPath(trimmed);
    } catch {
      return trimmed;
    }
  }

  const baseDir = path.dirname(resolveAppFilePath(projectFilePath));
  if (path.isAbsolute(trimmed) || trimmed.startsWith('\\\\')) {
    return trimmed;
  }
  return path.resolve(baseDir, trimmed);
}

function toProjectRelativePath(projectFilePath: string, absolutePath: string) {
  const baseDir = path.dirname(resolveAppFilePath(projectFilePath));
  const relativePath = path.relative(baseDir, absolutePath);
  return relativePath.replace(/\\/g, '/');
}

function isPathInsideProjectDir(projectFilePath: string, absolutePath: string) {
  const baseDir = path.resolve(path.dirname(resolveAppFilePath(projectFilePath)));
  const targetPath = path.resolve(absolutePath);
  const relativePath = path.relative(baseDir, targetPath);
  if (!relativePath) {
    return true;
  }
  return relativePath !== '..' && !relativePath.startsWith(`..${path.sep}`) && relativePath !== path.parse(relativePath).root;
}

function findSiblingFileByBasename(projectFilePath: string, resourcePath: string) {
  const baseDir = path.dirname(resolveAppFilePath(projectFilePath));
  const targetBasename = path.basename(resourcePath);
  if (!targetBasename || !fs.existsSync(baseDir)) {
    return null;
  }

  for (const entry of fs.readdirSync(baseDir)) {
    if (entry !== targetBasename) {
      continue;
    }
    const candidate = path.join(baseDir, entry);
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) {
        return candidate;
      }
    } catch {
      // Ignore race conditions while scanning sibling files.
    }
  }

  return null;
}

function tryRecoverPseudoAbsolutePath(resourcePath: string) {
  const normalized = String(resourcePath || '').trim().replace(/\\/g, '/');
  const match = normalized.match(/^(?:\.\.\/)+((?:Users|Volumes|private|tmp)\/.*)$/);
  if (!match) {
    return null;
  }

  const candidate = `/${match[1]}`;
  return fs.existsSync(candidate) ? candidate : null;
}

async function inspectProjectResources(projectFilePath: string, resources: Array<{ id: string; value: string }>) {
  const results: Array<{ id: string; state: 'ok' | 'updated-relative' | 'missing'; resolvedValue: string; suggestedValue?: string }> = [];

  for (const resource of resources) {
    const originalValue = String(resource.value || '').trim();
    if (!originalValue) continue;

    const resolvedValue = resolveProjectResourcePath(projectFilePath, originalValue);
    if (/^https?:\/\//i.test(resolvedValue)) {
      try {
        const response = await fetch(resolvedValue, { method: 'HEAD', redirect: 'follow' });
        if (response.ok) {
          results.push({ id: resource.id, state: 'ok', resolvedValue });
          continue;
        }
      } catch {
        // fall through to GET retry
      }

      try {
        const response = await fetch(resolvedValue, { method: 'GET', redirect: 'follow' });
        results.push({ id: resource.id, state: response.ok ? 'ok' : 'missing', resolvedValue });
      } catch {
        results.push({ id: resource.id, state: 'missing', resolvedValue });
      }
      continue;
    }

    const recoveredAbsolutePath = tryRecoverPseudoAbsolutePath(originalValue);
    if (recoveredAbsolutePath) {
      results.push({ id: resource.id, state: 'ok', resolvedValue: recoveredAbsolutePath, suggestedValue: recoveredAbsolutePath });
      continue;
    }

    if (fs.existsSync(resolvedValue)) {
      if (isPathInsideProjectDir(projectFilePath, resolvedValue)) {
        const suggestedValue = toProjectRelativePath(projectFilePath, resolvedValue);
        results.push({ id: resource.id, state: suggestedValue && suggestedValue !== originalValue ? 'updated-relative' : 'ok', resolvedValue, suggestedValue });
      } else {
        results.push({ id: resource.id, state: 'ok', resolvedValue });
      }
      continue;
    }

    const siblingMatch = findSiblingFileByBasename(projectFilePath, resolvedValue);
    if (siblingMatch) {
      results.push({
        id: resource.id,
        state: 'updated-relative',
        resolvedValue: siblingMatch,
        suggestedValue: toProjectRelativePath(projectFilePath, siblingMatch),
      });
      continue;
    }

    results.push({ id: resource.id, state: 'missing', resolvedValue });
  }

  return results;
}

function getRuntimeDirectory() {
  return process.env.APP_ROOT || path.dirname(app.getPath('exe'));
}

function sanitizeFileStem(value: string) {
  const trimmed = value.trim();
  const base = trimmed || 'pomchat-export';
  return base.replace(/[<>:"/\\|?*]+/g, '-').replace(/\s+/g, '-');
}

function normalizeVersionTag(version: string) {
  return (version || '').trim().replace(/^v/i, '');
}

function compareVersions(a: string, b: string) {
  const parse = (value: string) => {
    const normalized = normalizeVersionTag(value);
    const [core, prerelease = ''] = normalized.split('-', 2);
    const coreParts = core.split('.').map((part) => {
      const numeric = Number(part);
      return Number.isFinite(numeric) ? numeric : 0;
    });
    const prereleaseParts = prerelease
      ? prerelease.split('.').map((part) => {
          const numeric = Number(part);
          return Number.isFinite(numeric) ? numeric : part;
        })
      : [];
    return { coreParts, prereleaseParts };
  };

  const compareIdentifiers = (leftValue: string | number, rightValue: string | number) => {
    if (typeof leftValue === 'number' && typeof rightValue === 'number') {
      return leftValue === rightValue ? 0 : leftValue > rightValue ? 1 : -1;
    }
    if (typeof leftValue === 'number') return -1;
    if (typeof rightValue === 'number') return 1;
    if (leftValue === rightValue) return 0;
    return leftValue > rightValue ? 1 : -1;
  };

  const left = parse(a);
  const right = parse(b);
  const coreLength = Math.max(left.coreParts.length, right.coreParts.length);
  for (let index = 0; index < coreLength; index += 1) {
    const diff = compareIdentifiers(left.coreParts[index] ?? 0, right.coreParts[index] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }

  const leftHasPrerelease = left.prereleaseParts.length > 0;
  const rightHasPrerelease = right.prereleaseParts.length > 0;
  if (!leftHasPrerelease && !rightHasPrerelease) return 0;
  if (!leftHasPrerelease) return 1;
  if (!rightHasPrerelease) return -1;

  const prereleaseLength = Math.max(left.prereleaseParts.length, right.prereleaseParts.length);
  for (let index = 0; index < prereleaseLength; index += 1) {
    const leftPart = left.prereleaseParts[index];
    const rightPart = right.prereleaseParts[index];
    if (typeof leftPart === 'undefined') return -1;
    if (typeof rightPart === 'undefined') return 1;
    const diff = compareIdentifiers(leftPart, rightPart);
    if (diff !== 0) {
      return diff;
    }
  }

  return 0;
}

// Keep OS open requests until React has hydrated and subscribed to the bridge.
let projectOpenListenerReady = false;
const pendingProjectOpenPaths: string[] = [];

function flushProjectOpenRequests() {
  if (!projectOpenListenerReady || !win || win.isDestroyed()) return;
  for (const filePath of pendingProjectOpenPaths.splice(0)) {
    win.webContents.send('project-open-requested', filePath);
  }
}

function enqueueProjectOpen(filePath: string, workingDirectory = process.cwd()) {
  if (!filePath || filePath.startsWith('-') || !/\.pomchat$/i.test(filePath)) return;
  const resolvedPath = path.resolve(workingDirectory, filePath);
  if (!pendingProjectOpenPaths.includes(resolvedPath)) pendingProjectOpenPaths.push(resolvedPath);
  flushProjectOpenRequests();
}

function focusProjectWindow() {
  if (!app.isReady()) return;
  if (!win || win.isDestroyed()) createWindow();
  if (win?.isMinimized()) win.restore();
  win?.show();
  win?.focus();
}

const isDevelopment = Boolean(VITE_DEV_SERVER_URL);
// Electron/Vite restarts the development main process during HMR. A global
// single-instance lock would make the replacement process exit immediately.
const hasSingleInstanceLock = isDevelopment || app.requestSingleInstanceLock();

if (isDevelopment) {
  // Electron may translate the dev server's SIGTERM into an app quit without
  // invoking the Node signal handler. Allow that quit to pass the window guard.
  app.on('before-quit', () => {
    allowWindowClose = true;
    pendingWindowCloseRequest = false;
    // A SIGTERM can arrive while the window close event is already blocked;
    // force the dev process out on the next turn so Vite can restart it.
    setImmediate(() => app.exit(0));
  });
}

// vite-plugin-electron terminates the previous Electron process during a rebuild.
// Let that signal bypass the unsaved-project close guard; otherwise the old
// process can stay alive and the next renderer may be left on a white screen.
if (isDevelopment) {
  const terminateDevelopmentProcess = () => {
    allowWindowClose = true;
    pendingWindowCloseRequest = false;
    app.quit();
    // Do not let a renderer close guard block vite-plugin-electron's restart.
    setTimeout(() => app.exit(0), 500);
  };
  process.once('SIGTERM', terminateDevelopmentProcess);
  process.once('SIGINT', terminateDevelopmentProcess);
  process.on('message', (message) => {
    if (message !== 'electron-vite&type=hot-reload') return;
    for (const browserWindow of BrowserWindow.getAllWindows()) {
      if (!browserWindow.isDestroyed()) browserWindow.webContents.reload();
    }
  });
}
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  // macOS delivers Finder requests here, sometimes before app.ready.
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    enqueueProjectOpen(filePath);
    focusProjectWindow();
  });
  app.on('second-instance', (_event, argv, workingDirectory) => {
    for (const argument of argv.slice(1)) enqueueProjectOpen(argument, workingDirectory);
    focusProjectWindow();
  });
  if (process.platform !== 'darwin' && !isDevelopment) {
    for (const argument of process.argv.slice(app.isPackaged ? 1 : 2)) enqueueProjectOpen(argument);
  }
}

function createWindow() {
  projectOpenListenerReady = false;
  appCloseListenerReady = false;
  allowWindowClose = false;
  pendingWindowCloseRequest = false;
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      webSecurity: false, // For local files
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });

  if (process.platform !== 'darwin') {
    win.setMenuBarVisibility(false);
  }

  win.webContents.on('did-start-loading', () => {
    projectOpenListenerReady = false;
    appCloseListenerReady = false;
  });

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL);
    win.webContents.openDevTools();
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'));
  }

  win.webContents.on('console-message', (...args: any[]) => {
    const eventOrLevel = args[0];
    const details = args[1] && typeof args[1] === 'object'
      ? args[1]
      : null;

    if (details) {
      console.log(`[Renderer:${details.level}] ${details.message} (at ${details.sourceId}:${details.lineNumber})`);
      return;
    }

    const [, level, message, lineNumber, sourceId] = args;
    console.log(`[Renderer:${level}] ${message} (at ${sourceId}:${lineNumber})`, eventOrLevel ? '' : '');
  });

  win.webContents.on('did-finish-load', () => {
    console.log('[Renderer loaded]', win?.webContents.getURL());
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame) {
      console.error('[Renderer load failed]', errorCode, errorDescription, validatedURL);
    }
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[Renderer gone]', details.reason, details.exitCode);
  });

  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.error('[Preload error]', preloadPath, error);
  });

  win.on('close', (event) => {
    if (allowWindowClose || (isDevelopment && !appCloseListenerReady)) {
      return;
    }

    event.preventDefault();

    if (pendingWindowCloseRequest) {
      return;
    }

    pendingWindowCloseRequest = true;
    win?.webContents.send('app-close-requested');
  });

  win.on('closed', () => {
    projectOpenListenerReady = false;
    appCloseListenerReady = false;
    win = null;
    allowWindowClose = false;
    pendingWindowCloseRequest = false;
  });
}

app.on('window-all-closed', () => {
  // Keep the normal macOS application behavior in packaged builds, but let
  // the development Electron process exit when its window is closed.
  if (process.platform !== 'darwin' || isDevelopment) {
    app.quit();
  }
  win = null;
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  try {
    const loadedConfig = loadConfigFromDisk();
    await applyProxySettings(loadedConfig?.config?.ui?.proxy || '');
    if (loadedConfig) {
      console.info(`[Config] Using ${loadedConfig.configPath}`);
    }
  } catch (error) {
    console.error('Failed to apply proxy on startup:', error);
  }

  if (!win || win.isDestroyed()) createWindow();
});

// IPC Handlers
ipcMain.handle('project-open-listener-ready', (event, ready: boolean) => {
  if (event.sender !== win?.webContents) return;
  projectOpenListenerReady = ready === true;
  flushProjectOpenRequests();
});
ipcMain.handle('app-close-listener-ready', (event, ready: boolean) => {
  if (event.sender !== win?.webContents) return;
  appCloseListenerReady = ready === true;
});
ipcMain.handle('ping', () => 'pong');
registerBiliup(() => win?.webContents);

ipcMain.handle('confirm-app-close', () => {
  if (!win || win.isDestroyed()) {
    return false;
  }

  allowWindowClose = true;
  pendingWindowCloseRequest = false;
  win.close();
  return true;
});

ipcMain.handle('cancel-app-close', () => {
  pendingWindowCloseRequest = false;
  return true;
});

ipcMain.handle('open-external', async (_event, url: string) => {
  if (!url) return false;
  await shell.openExternal(url);
  return true;
});

ipcMain.handle('check-for-updates', async () => {
  try {
    const response = await fetch(GITHUB_LATEST_RELEASE_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'PomChat-Studio'
      }
    });

    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }

    const release = await response.json() as { tag_name?: string; html_url?: string; published_at?: string };
    const currentVersion = app.getVersion();
    const latestVersion = normalizeVersionTag(release.tag_name || currentVersion);
    return {
      ok: true,
      currentVersion,
      latestVersion,
      htmlUrl: release.html_url || `${GITHUB_REPO_URL}/releases`,
      publishedAt: release.published_at,
      hasUpdate: compareVersions(latestVersion, currentVersion) > 0,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
});

ipcMain.handle('export-video', async (_event, config) => {
  const outputPath = typeof config?.outputPath === 'string' ? config.outputPath : '';
  const exportStartedAt = Date.now();
  if (!outputPath) {
    return {
      success: false,
      error: 'Missing output path',
    };
  }

  updateNativeExportProgress(0);
  let temporaryOutputPath: string | null = null;
  let audioVizGridPath: string | null = null;

  try {
    const outputExtension = path.extname(outputPath) || (config?.exportFormat === 'mov-alpha' ? '.mov' : config?.exportFormat === 'webm-alpha' ? '.webm' : '.mp4');
    temporaryOutputPath = path.join(
      path.dirname(outputPath),
      `.${path.basename(outputPath)}.${process.pid}.${exportStartedAt}.part${outputExtension}`,
    );
    const workerConfig = { ...config, outputPath: temporaryOutputPath };
    const preparation = new AbortController();
    preparingExports.add(preparation);
    try {
      await prepareExportAvatars(workerConfig.speakers ?? {}, preparation.signal);
      if (preparation.signal.aborted) throw new Error('Export cancelled');
      if (config?.audioPath && Array.isArray(config?.background?.slides)
        && config.background.slides.some((slide: { type?: string }) => slide?.type === 'audio-viz')) {
        // Precompute the analysis once, then hand it to the worker as a local file.
        const audioSource = resolveLocalMediaPath(config.audioPath) || config.audioPath;
        try {
          audioVizGridPath = await writeAudioVizGridFile(resolveRemotionBinary('ffmpeg'), audioSource, app.getPath('temp'));
          workerConfig.audioVizGridPath = audioVizGridPath;
        } catch (error) {
          console.error('Failed to prepare the audio visualization grid for export:', error);
        }
      }
    } finally {
      preparingExports.delete(preparation);
    }
    if (preparation.signal.aborted) throw new Error('Export cancelled');
    const exportMetaBase = {
      outputPath,
      outputFilename: path.basename(outputPath),
      exportType: config?.exportFormat === 'mov-alpha' || config?.exportFormat === 'webm-alpha' ? config.exportFormat : 'mp4',
      exportQuality: config?.exportQuality || 'balance',
      exportHardware: config?.exportHardware || 'auto',
      exportParallelSegments: Boolean(config?.exportParallelSegments),
      exportRange: config?.exportRange || null,
      exportDurationSeconds: typeof config?.exportRange?.start === 'number' && typeof config?.exportRange?.end === 'number'
        ? Math.max(0, config.exportRange.end - config.exportRange.start)
        : null,
      dimensions: config?.dimensions || null,
      fps: config?.fps || null,
      mediaFiles: collectMediaFiles(config),
      projectTitle: config?.projectTitle || '',
      subtitleCount: Array.isArray(config?.content) ? config.content.length : 0,
      startedAt: new Date(exportStartedAt).toISOString(),
    };

    const workerPath = getExportWorkerPath();
    const exportRange = config?.exportRange || null;
    const fps = typeof config?.fps === 'number' && Number.isFinite(config.fps) ? config.fps : 30;
    const canUseParallelSegments = Boolean(
      config?.exportParallelSegments &&
      config?.exportFormat !== 'mov-alpha' &&
      config?.exportFormat !== 'webm-alpha' &&
      exportRange &&
      typeof exportRange.start === 'number' &&
      typeof exportRange.end === 'number' &&
      exportRange.end > exportRange.start
    );
    const localAudioSourcePath = resolveLocalMediaPath(config?.audioPath);
    const shouldPcmMuxParallelAudio = Boolean(
      canUseParallelSegments &&
      localAudioSourcePath &&
      fs.existsSync(localAudioSourcePath)
    );
    // A manually selected export range is a clip operation. Use lossless PCM
    // rather than stream-copy/AAC so the end of the clip has no codec padding.
    const shouldPcmTranscodeClippedAudio = Boolean(
      config?.exportRangeCustomized === true &&
      config?.exportFormat !== 'webm-alpha'
    );
    const singleWorkerConfig = shouldPcmTranscodeClippedAudio
      ? { ...workerConfig, audioTranscodeCodec: 'pcm-16' }
      : workerConfig;

    let result: any = null;

    if (canUseParallelSegments) {
      const requestedFrames = Math.max(0.1, exportRange.end - exportRange.start) * fps;
      const nearestRequestedFrames = Math.round(requestedFrames);
      const totalFrames = Math.max(
        1,
        Math.abs(requestedFrames - nearestRequestedFrames) < 1e-7
          ? nearestRequestedFrames
          : Math.ceil(requestedFrames),
      );
      const firstSegmentFrames = Math.floor(totalFrames / 2);

      if (firstSegmentFrames >= 1 && totalFrames - firstSegmentFrames >= 1) {
        const splitTime = exportRange.start + firstSegmentFrames / fps;
        const tempRoot = fs.realpathSync.native ? fs.realpathSync.native(os.tmpdir()) : fs.realpathSync(os.tmpdir());
        const tempDir = fs.mkdtempSync(path.join(tempRoot, 'pomchat-parallel-export-'));
        const outputExt = path.extname(outputPath) || '.mp4';
        const shouldPcmTranscodeParallelRenderedAudio = Boolean(
          canUseParallelSegments &&
          config?.audioPath &&
          !shouldPcmMuxParallelAudio
        );
        // Remotion only permits H.264 + PCM when the intermediate file uses a
        // MOV/MKV extension. The final file remains the requested MP4.
        const segmentOutputExt = shouldPcmTranscodeParallelRenderedAudio ? '.mov' : outputExt;
        const segmentAPath = path.join(tempDir, `segment-a${segmentOutputExt}`);
        const segmentBPath = path.join(tempDir, `segment-b${segmentOutputExt}`);
        const renderConcurrency = Math.max(1, Math.min(4, Math.floor(getCpuCount() / 2)));
        const workerProgress = [0, 0];
        const parallelSegmentConfig = shouldPcmMuxParallelAudio
          ? { ...workerConfig, audioPath: '' }
          : shouldPcmTranscodeParallelRenderedAudio
            ? { ...workerConfig, audioTranscodeCodec: 'pcm-16' }
            : workerConfig;

        try {
          const aggregateProgress = (segmentIndex: number, payload: any) => {
            workerProgress[segmentIndex] = Math.max(0, Math.min(1, payload?.progress || 0));
            const combined = (workerProgress[0] + workerProgress[1]) / 2;
            sendExportProgress({
              ...payload,
              // The worker already reserves 0–10% for preparation and 10–95%
              // for encoding. Keep that allocation when aggregating two workers.
              progress: Math.min(0.95, combined),
              stage: `Parallel render ${segmentIndex + 1}/2: ${payload?.stage || 'Rendering'}`,
            });
          };

          const segmentResults = await Promise.allSettled([
            runWorkerExport(workerPath, {
              ...parallelSegmentConfig,
              outputPath: segmentAPath,
              exportRange: {
                start: exportRange.start,
                end: splitTime,
              },
              renderConcurrency,
            }, (payload) => aggregateProgress(0, payload)),
            runWorkerExport(workerPath, {
              ...parallelSegmentConfig,
              outputPath: segmentBPath,
              exportRange: {
                start: splitTime,
                end: exportRange.end,
              },
              renderConcurrency,
            }, (payload) => aggregateProgress(1, payload)),
          ]);

          const firstRejected = segmentResults.find((entry) => entry.status === 'rejected') as PromiseRejectedResult | undefined;
          if (firstRejected) {
            throw firstRejected.reason;
          }

          sendExportProgress({
            progress: 0.97,
            elapsedMs: Date.now() - exportStartedAt,
            estimatedRemainingMs: null,
            stage: 'Concatenating parallel segments',
          });

          const concatenatedVideoPath = shouldPcmMuxParallelAudio
            ? path.join(tempDir, `concatenated${outputExt}`)
            : temporaryOutputPath as string;
          const concatStartedAt = Date.now();
          const concatResult = runConcatMp4([segmentAPath, segmentBPath], concatenatedVideoPath);
          const concatMs = Date.now() - concatStartedAt;
          const segmentDiagnostics = segmentResults
            .filter((entry): entry is PromiseFulfilledResult<any> => entry.status === 'fulfilled')
            .map((entry) => entry.value?.renderDiagnostics)
            .filter(Boolean);
          const renderedDurationSeconds = segmentDiagnostics.reduce((total: number, diagnostics: any) => (
            total + (typeof diagnostics.renderedDurationSeconds === 'number' ? diagnostics.renderedDurationSeconds : 0)
          ), 0);
          const durationSeconds = Math.max(0.1, renderedDurationSeconds || (exportRange.end - exportRange.start));
          let parallelAudioMuxResult: { audioMode: string; audioEncoder: string } | null = null;
          let audioMuxMs = 0;
          if (shouldPcmMuxParallelAudio) {
            sendExportProgress({
              progress: 0.985,
              elapsedMs: Date.now() - exportStartedAt,
              estimatedRemainingMs: null,
              stage: 'Muxing PCM audio',
            });
            const audioMuxStartedAt = Date.now();
            parallelAudioMuxResult = muxPcmAudioIntoVideo({
              silentVideoPath: concatenatedVideoPath,
              audioSourcePath: localAudioSourcePath as string,
              outputPath: temporaryOutputPath as string,
              startTime: Math.max(0, exportRange.start || 0),
              duration: durationSeconds,
            });
            audioMuxMs = Date.now() - audioMuxStartedAt;
          }
          const outputMedia = probeOutputMedia(temporaryOutputPath as string);
          const elapsedMs = Date.now() - exportStartedAt;
          const actualEncoders = [...new Set(segmentDiagnostics.map((diagnostics: any) => diagnostics.actualEncoder).filter(Boolean))];
          const expectedEncoders = [...new Set(segmentDiagnostics.map((diagnostics: any) => diagnostics.expectedEncoder).filter(Boolean))];
          const hardwareStates = segmentDiagnostics.map((diagnostics: any) => diagnostics.hardwareAccelerated).filter((value: unknown): value is boolean => typeof value === 'boolean');
          const segmentHardwareAccelerated = hardwareStates.length === 2 ? hardwareStates.every(Boolean) : null;
          const finalEncoder = concatResult.videoEncoder || actualEncoders[0] || expectedEncoders[0] || null;
          const finalHardwareAccelerated = concatResult.mode === 'reencode' ? false : segmentHardwareAccelerated;
          const audioPipelines = [
            ...segmentDiagnostics.map((diagnostics: any) => diagnostics.audioPipeline),
            ...(parallelAudioMuxResult ? ['ffmpeg-postmux'] : []),
          ].filter(Boolean);
          const audioMuxModes = [
            ...segmentDiagnostics.map((diagnostics: any) => diagnostics.audioMuxMode),
            parallelAudioMuxResult?.audioMode,
          ].filter(Boolean);
          const renderDiagnostics = {
            mode: 'parallel-segments',
            requestedHardware: config?.exportHardware || 'auto',
            actualEncoders,
            expectedEncoders,
            finalEncoder,
            finalEncoderSource: concatResult.mode === 'reencode' ? 'parallelConcat' : 'segmentCopy',
            encoderSources: [...new Set(segmentDiagnostics.map((diagnostics: any) => diagnostics.encoderSource).filter(Boolean))],
            ffmpegVideoEncoders: [...new Set(segmentDiagnostics.flatMap((diagnostics: any) => diagnostics.ffmpegVideoEncoders || []))],
            hardwareAccelerated: finalHardwareAccelerated,
            browserGls: [...new Set(segmentDiagnostics.map((diagnostics: any) => diagnostics.browserGl).filter(Boolean))],
            fallbackUsed: segmentDiagnostics.some((diagnostics: any) => diagnostics.fallbackUsed),
            concatMode: concatResult.mode,
            concatVideoEncoder: concatResult.videoEncoder,
            concatAudioEncoder: concatResult.audioEncoder,
            audioPipelines: [...new Set(audioPipelines)],
            audioMuxModes: [...new Set(audioMuxModes)],
            audioTranscodeCodec: parallelAudioMuxResult?.audioEncoder
              || segmentDiagnostics.map((diagnostics: any) => diagnostics.audioTranscodeCodec).find(Boolean)
              || null,
            audioMuxMs: parallelAudioMuxResult ? audioMuxMs : null,
            outputMedia,
            concatMs,
            renderedDurationSeconds: durationSeconds,
            segments: segmentDiagnostics,
          };
          const encoderLabel = finalEncoder || 'unknown';
          const accelerationLabel = renderDiagnostics.hardwareAccelerated === true
            ? 'hardware'
            : renderDiagnostics.hardwareAccelerated === false
              ? 'software'
              : 'unconfirmed';
          result = {
            success: true,
            outputPath,
            elapsedMs,
            realTimeFactor: elapsedMs / (durationSeconds * 1000),
            renderDiagnostics,
            message: `Exported with parallel segments in ${(elapsedMs / 1000).toFixed(2)}s, encoder ${encoderLabel} (${accelerationLabel}), concat ${(concatMs / 1000).toFixed(2)}s`,
            workerDetails: {
              stdout: null,
              stderr: null,
            },
          };
        } finally {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      }
    }

    if (!result) {
      result = await runWorkerExport(workerPath, singleWorkerConfig, (payload) => {
        sendExportProgress(payload);
      });
    }

    replaceExportOutput(temporaryOutputPath as string, outputPath);
    result = { ...result, outputPath };

    const workerDetails = result?.workerDetails || null;

    const successPayload = {
      success: true,
      placeholder: false,
      outputPath: result.outputPath,
      elapsedMs: result.elapsedMs,
      realTimeFactor: result.realTimeFactor,
      renderDiagnostics: result.renderDiagnostics || null,
      message: result.message,
    };
    if (config?.exportLogEnabled) {
      writeExportLog({
        ...exportMetaBase,
        success: true,
        finishedAt: new Date().toISOString(),
        elapsedMs: result.elapsedMs ?? Date.now() - exportStartedAt,
        realTimeFactor: result.realTimeFactor ?? null,
        resultMessage: result.message || '',
        renderDiagnostics: result.renderDiagnostics || null,
        workerStdOut: workerDetails?.stdout ?? null,
        workerStdErr: workerDetails?.stderr ?? null,
      });
    }
    return successPayload;
  } catch (error: any) {
    if (temporaryOutputPath) {
      try {
        fs.rmSync(temporaryOutputPath, { force: true });
      } catch {
        // A failed/cancelled export must not mask the original error.
      }
    }
    const cancelled = error?.cancelled === true || error?.message === 'Export cancelled';
    if (config?.exportLogEnabled) {
      writeExportLog({
        outputPath,
        outputFilename: path.basename(outputPath),
        exportType: config?.exportFormat === 'mov-alpha' || config?.exportFormat === 'webm-alpha' ? config.exportFormat : 'mp4',
        exportQuality: config?.exportQuality || 'balance',
        exportHardware: config?.exportHardware || 'auto',
        exportParallelSegments: Boolean(config?.exportParallelSegments),
        exportRange: config?.exportRange || null,
        exportDurationSeconds: typeof config?.exportRange?.start === 'number' && typeof config?.exportRange?.end === 'number'
          ? Math.max(0, config.exportRange.end - config.exportRange.start)
          : null,
        dimensions: config?.dimensions || null,
        fps: config?.fps || null,
        mediaFiles: collectMediaFiles(config),
        projectTitle: config?.projectTitle || '',
        subtitleCount: Array.isArray(config?.content) ? config.content.length : 0,
        startedAt: new Date(exportStartedAt).toISOString(),
        finishedAt: new Date().toISOString(),
        elapsedMs: Date.now() - exportStartedAt,
        success: false,
        error: error?.message || 'Export failed',
      });
    }
    return {
      success: false,
      cancelled,
      error: error?.message || 'Export failed',
    };
  } finally {
    clearNativeExportProgress();
    if (audioVizGridPath) {
      try {
        fs.rmSync(audioVizGridPath, { force: true });
      } catch {
        // The analysis file lives in the temp directory; leaving it behind is harmless.
      }
    }
  }
});

ipcMain.handle('get-export-paths', async (_event, options) => {
  const runtimeDir = getRuntimeDirectory();
  const projectPath = typeof options?.projectPath === 'string' && options.projectPath ? resolveAppFilePath(options.projectPath) : '';
  const projectDir = projectPath ? path.dirname(projectPath) : runtimeDir;
  const fileStem = sanitizeFileStem(options?.projectTitle || 'pomchat-export');
  return {
    runtimeDir,
    quickSavePath: projectDir,
    suggestedPath: projectDir,
    suggestedFilename: `${fileStem}.mp4`
  };
});

ipcMain.handle('get-render-cache-info', async () => {
  const remoteAssetsDir = getRemoteAssetCacheDir();
  const avatarGifDir = getAvatarGifTranscodeDir();
  const presetAvatarDir = getPresetAvatarDir();
  const remoteStats = getPathSizeStats(remoteAssetsDir);
  const avatarGifStats = getPathSizeStats(avatarGifDir);
  const presetAvatarStats = getPathSizeStats(presetAvatarDir);

  const remotionTempEntries = getPomchatRemotionTempEntries();
  const remotionPersistentCacheDirs = getRemotionPersistentCacheDirs().filter((dir) => fs.existsSync(dir));
  const remotionEntries = [...remotionTempEntries, ...remotionPersistentCacheDirs];
  const remotionStats = remotionEntries.reduce((acc, entryPath) => {
    const stat = getPathSizeStats(entryPath);
    return {
      bytes: acc.bytes + stat.bytes,
      files: acc.files + stat.files,
    };
  }, { bytes: 0, files: 0 });

  return {
    remoteAssets: {
      path: remoteAssetsDir,
      files: remoteStats.files + avatarGifStats.files,
      bytes: remoteStats.bytes + avatarGifStats.bytes,
    },
    presetAvatars: {
      path: presetAvatarDir,
      files: presetAvatarStats.files,
      bytes: presetAvatarStats.bytes,
    },
    remotionTemp: {
      path: os.tmpdir(),
      entries: remotionEntries,
      files: remotionStats.files,
      bytes: remotionStats.bytes,
    }
  };
});

ipcMain.handle('clear-render-cache', async (_event, type: 'remote-assets' | 'remotion-temp') => {
  if (type === 'remote-assets') {
    const dirs = [getRemoteAssetCacheDir(), getAvatarGifTranscodeDir()];
    dirs.forEach((dir) => {
      if (fs.existsSync(dir)) {
        for (const name of fs.readdirSync(dir)) {
          fs.rmSync(path.join(dir, name), { recursive: true, force: true });
        }
      }
    });
    return { cleared: true, type };
  }

  if (type === 'remotion-temp') {
    const targets = getPomchatRemotionTempEntries();
    targets.forEach((entryPath) => {
      fs.rmSync(entryPath, { recursive: true, force: true });
    });
    getRemotionPersistentCacheDirs().forEach((dir) => {
      if (!fs.existsSync(dir)) return;
      for (const name of fs.readdirSync(dir)) {
        const entryPath = path.join(dir, name);
        fs.rmSync(entryPath, { recursive: true, force: true });
        targets.push(entryPath);
      }
    });
    return { cleared: true, type, targets };
  }

  return { cleared: false, type };
});

ipcMain.handle('show-open-dialog', async (_event, options) => {
  if (!win) return null;
  return await dialog.showOpenDialog(win, options);
});

ipcMain.handle('cache-remote-asset', async (_event, assetUrl: string) => {
  return await cacheRemoteAssetToDisk(assetUrl);
});

ipcMain.handle('save-clipboard-image-to-cache', async (_event, payload: { bytes: number[]; contentType?: string; preferredName?: string }) => {
  if (!payload || !Array.isArray(payload.bytes) || payload.bytes.length === 0) {
    return null;
  }

  return saveImageBufferToCache(Buffer.from(payload.bytes), payload.contentType, payload.preferredName);
});

ipcMain.handle('import-project-asset', async (_event, payload: { projectFilePath: string; sourcePath: string; preferredName?: string }) => {
  if (!payload?.projectFilePath || !payload?.sourcePath) {
    return null;
  }

  return importFileToProjectAssets(payload.projectFilePath, payload.sourcePath, payload.preferredName);
});

ipcMain.handle('persist-preset-avatar', async (_event, payload: { value: string; projectFilePath?: string | null; preferredName?: string }) => {
  if (!payload?.value) {
    return null;
  }
  return await persistAvatarToPresetDir(payload.projectFilePath ?? null, payload.value, payload.preferredName);
});

ipcMain.handle('read-binary-file', async (_event, payload: string | { filePath: string; projectFilePath?: string | null }) => {
  const filePath = typeof payload === 'string' ? payload : payload?.filePath;
  const projectFilePath = typeof payload === 'string' ? null : payload?.projectFilePath;
  if (!filePath) {
    return null;
  }
  const resolvedPath = projectFilePath
    ? resolveProjectResourcePath(projectFilePath, filePath)
    : resolveAppFilePath(filePath);
  if (!resolvedPath || !fs.existsSync(resolvedPath)) {
    return null;
  }
  const buffer = fs.readFileSync(resolvedPath);
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
});

const decodedWaveformCache = new Map<string, { signature: string; samples: Float32Array; durationSeconds: number }>();
const MAX_DECODED_WAVEFORM_CACHE = 4;

async function getDecodedAudioWaveform(audioPath: string): Promise<{ samples: Float32Array; durationSeconds: number }> {
  const stat = fs.statSync(audioPath);
  const signature = `${stat.size}:${stat.mtimeMs}`;
  const cached = decodedWaveformCache.get(audioPath);
  if (cached?.signature === signature) {
    return { samples: cached.samples, durationSeconds: cached.durationSeconds };
  }
  const decoded = await decodeAudioWaveform(resolveRemotionBinary('ffmpeg'), audioPath);
  decodedWaveformCache.set(audioPath, { signature, ...decoded });
  while (decodedWaveformCache.size > MAX_DECODED_WAVEFORM_CACHE) {
    const oldestKey = decodedWaveformCache.keys().next().value;
    if (oldestKey === undefined) break;
    decodedWaveformCache.delete(oldestKey);
  }
  return decoded;
}

const RAW_AAC_EXTENSIONS = new Set(['.aac', '.adts']);

/** Chromium cannot compute an accurate duration or seekable range for raw ADTS
 *  AAC, so losslessly remux it into an MP4 container for preview playback. */
function prepareAudioFileForPreview(sourcePath: string): { filePath: string; mimeType: string | null } {
  if (!RAW_AAC_EXTENSIONS.has(path.extname(sourcePath).toLowerCase())) {
    return { filePath: sourcePath, mimeType: null };
  }
  const stat = fs.statSync(sourcePath);
  const hash = crypto.createHash('sha1').update(`${sourcePath}:${stat.size}:${stat.mtimeMs}`).digest('hex');
  const outputPath = path.join(getAudioPreviewTranscodeDir(), `${hash}.m4a`);
  if (fs.existsSync(outputPath)) {
    return { filePath: outputPath, mimeType: 'audio/mp4' };
  }
  const tempOutputPath = `${outputPath}.tmp-${process.pid}-${Date.now()}.m4a`;
  try {
    execFileSync(resolveRemotionBinary('ffmpeg'), [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', sourcePath,
      '-vn', '-map', '0:a:0',
      '-c:a', 'copy',
      '-movflags', '+faststart',
      tempOutputPath,
    ], { ...mediaProcessOptions, stdio: 'pipe' });
    try {
      fs.renameSync(tempOutputPath, outputPath);
    } catch (renameError) {
      fs.rmSync(tempOutputPath, { force: true });
      if (!fs.existsSync(outputPath)) throw renameError;
    }
    return { filePath: outputPath, mimeType: 'audio/mp4' };
  } catch (error) {
    fs.rmSync(tempOutputPath, { force: true });
    console.warn('[Audio] Failed to remux raw AAC for preview:', error);
    return { filePath: sourcePath, mimeType: null };
  }
}

function resolveAudioRequestPath(payload: string | { filePath?: string; audioPath?: string; projectFilePath?: string | null }) {
  const rawPath = typeof payload === 'string' ? payload : (payload?.filePath || payload?.audioPath);
  const projectFilePath = typeof payload === 'string' ? null : (payload?.projectFilePath || null);
  if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) {
    return null;
  }
  const candidatePath = projectFilePath
    ? resolveProjectResourcePath(projectFilePath, rawPath)
    : resolveAppFilePath(rawPath);
  try {
    const audioPath = resolveLocalMediaPath(candidatePath);
    if (!audioPath || !fs.statSync(audioPath).isFile()) {
      return null;
    }
    return audioPath;
  } catch {
    return null;
  }
}

ipcMain.handle('read-audio-file', async (_event, payload: string | { filePath: string; projectFilePath?: string | null }) => {
  const audioPath = resolveAudioRequestPath(payload);
  if (!audioPath) {
    return null;
  }
  const prepared = prepareAudioFileForPreview(audioPath);
  const buffer = fs.readFileSync(prepared.filePath);
  return {
    bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
    mimeType: prepared.mimeType,
  };
});

ipcMain.handle('probe-audio-duration', async (_event, payload: { audioPath: string; projectFilePath?: string | null }) => {
  const audioPath = resolveAudioRequestPath(payload);
  if (!audioPath) {
    return null;
  }
  try {
    const decoded = await getDecodedAudioWaveform(audioPath);
    return Number.isFinite(decoded.durationSeconds) && decoded.durationSeconds > 0 ? decoded.durationSeconds : null;
  } catch (error) {
    console.error('Failed to probe audio duration:', error);
    return null;
  }
});

ipcMain.handle('generate-audio-waveform-samples', async (_event, payload: { audioPath: string; projectFilePath?: string | null }) => {
  const audioPath = resolveAudioRequestPath(payload);
  if (!audioPath) {
    return null;
  }
  try {
    return await getDecodedAudioWaveform(audioPath);
  } catch (error) {
    console.error('Failed to generate waveform samples:', error);
    return null;
  }
});

ipcMain.handle('generate-audio-viz-grid', async (_event, payload: { audioPath: string; projectFilePath?: string | null }) => {
  if (!payload || typeof payload.audioPath !== 'string' || !payload.audioPath.trim()) {
    return null;
  }

  let source: string;
  try {
    const projectFilePath = typeof payload.projectFilePath === 'string' ? payload.projectFilePath : null;
    const candidatePath = projectFilePath
      ? resolveProjectResourcePath(projectFilePath, payload.audioPath)
      : payload.audioPath;
    source = resolveLocalMediaPath(candidatePath) || candidatePath;
    if (!/^(https?:)?\/\//i.test(source) && !fs.statSync(source).isFile()) {
      return null;
    }
  } catch {
    return null;
  }

  try {
    // FFmpeg also reads remote URLs, so cached remote audio is analyzed the same way.
    return encodeAudioVizGridForIpc(await getAudioVizGrid(resolveRemotionBinary('ffmpeg'), source));
  } catch (error) {
    console.error('Failed to analyze audio for visualization:', error);
    return null;
  }
});

ipcMain.handle('save-clipboard-image-to-project-assets', async (_event, payload: { projectFilePath: string; bytes: number[]; contentType?: string; preferredName?: string }) => {
  if (!payload?.projectFilePath || !Array.isArray(payload.bytes) || payload.bytes.length === 0) {
    return null;
  }

  return saveImageBufferToProjectAssets(payload.projectFilePath, Buffer.from(payload.bytes), payload.contentType, payload.preferredName);
});

ipcMain.handle('show-save-dialog', async (_event, options) => {
  if (!win) return null;
  return await dialog.showSaveDialog(win, options);
});

ipcMain.handle('show-item-in-folder', async (_event, filePath) => {
  if (!filePath) return false;
  shell.showItemInFolder(resolveAppFilePath(filePath));
  return true;
});

ipcMain.handle('open-export-log-dir', async () => {
  const result = await shell.openPath(getExportLogDir());
  return result === '';
});

ipcMain.handle('read-file', async (_event, filePath) => {
  try {
    return fs.readFileSync(resolveAppFilePath(filePath), 'utf-8');
  } catch (error: any) {
    throw new Error(`Failed to read file: ${error.message}`);
  }
});

ipcMain.handle('inspect-project-resources', async (_event, payload: { projectFilePath: string; resources: Array<{ id: string; value: string }> }) => {
  return inspectProjectResources(payload.projectFilePath, payload.resources || []);
});

ipcMain.handle('write-file', async (_event, filePath, content) => {
  try {
    fs.writeFileSync(resolveAppFilePath(filePath), content, 'utf-8');
    return true;
  } catch (error: any) {
    throw new Error(`Failed to write file: ${error.message}`);
  }
});

ipcMain.handle('write-binary-file', async (_event, payload: { filePath: string; bytes: number[] }) => {
  try {
    if (!payload?.filePath || !Array.isArray(payload.bytes)) {
      return false;
    }
    fs.writeFileSync(resolveAppFilePath(payload.filePath), Buffer.from(payload.bytes));
    return true;
  } catch (error: any) {
    throw new Error(`Failed to write binary file: ${error.message}`);
  }
});

ipcMain.handle('copy-image-bytes-to-clipboard', async (_event, payload: { bytes: number[] }) => {
  try {
    if (!payload || !Array.isArray(payload.bytes) || payload.bytes.length === 0) {
      return false;
    }
    const image = nativeImage.createFromBuffer(Buffer.from(payload.bytes));
    clipboard.writeImage(image);
    return true;
  } catch (error: any) {
    throw new Error(`Failed to copy image to clipboard: ${error.message}`);
  }
});

ipcMain.handle('copy-image-data-url-to-clipboard', async (_event, payload: { dataUrl: string }) => {
  try {
    if (!payload?.dataUrl) {
      return false;
    }
    const image = nativeImage.createFromDataURL(payload.dataUrl);
    clipboard.writeImage(image);
    return true;
  } catch (error: any) {
    throw new Error(`Failed to copy image data URL to clipboard: ${error.message}`);
  }
});

ipcMain.handle('write-image-data-url-to-file', async (_event, payload: { filePath: string; dataUrl: string }) => {
  try {
    if (!payload?.filePath || !payload?.dataUrl) {
      return false;
    }
    const image = nativeImage.createFromDataURL(payload.dataUrl);
    fs.writeFileSync(resolveAppFilePath(payload.filePath), image.toPNG());
    return true;
  } catch (error: any) {
    throw new Error(`Failed to write image data URL to file: ${error.message}`);
  }
});

ipcMain.handle('render-svg-data-url-to-png', async (_event, payload: { dataUrl: string; width: number; height: number }) => {
  let tempWindow: BrowserWindow | null = null;
  try {
    if (!payload?.dataUrl || !Number.isFinite(payload.width) || !Number.isFinite(payload.height)) {
      return null;
    }
    const width = Math.max(1, Math.ceil(payload.width));
    const height = Math.max(1, Math.ceil(payload.height));

    tempWindow = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      useContentSize: true,
      width,
      height,
      webPreferences: {
        sandbox: false,
      },
    });

    const html = `
      <!doctype html>
      <html>
        <body style="margin:0;padding:0;overflow:hidden;background:transparent;">
          <img src="${payload.dataUrl.replace(/"/g, '&quot;')}" style="display:block;width:${width}px;height:${height}px;" />
        </body>
      </html>
    `;
    await tempWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const image = await tempWindow.webContents.capturePage({ x: 0, y: 0, width, height });
    return Array.from(image.toPNG());
  } catch (error: any) {
    throw new Error(`Failed to render SVG data URL to PNG: ${error.message}`);
  } finally {
    if (tempWindow && !tempWindow.isDestroyed()) {
      tempWindow.destroy();
    }
  }
});

ipcMain.handle('render-html-to-png', async (_event, payload: { html: string; width: number; height: number; scale?: number }) => {
  let tempWindow: BrowserWindow | null = null;
  try {
    if (!payload?.html || !Number.isFinite(payload.width) || !Number.isFinite(payload.height)) {
      return null;
    }
    const width = Math.max(1, Math.ceil(payload.width));
    const height = Math.max(1, Math.ceil(payload.height));
    const scale = Number.isFinite(payload.scale) ? Math.max(0.1, Math.min(8, Number(payload.scale))) : 1;
    const applyViewport = async (viewportHeight: number, topOffset = 0) => {
      if (!tempWindow || tempWindow.isDestroyed()) {
        throw new Error('Temporary capture window is unavailable');
      }
      tempWindow.setContentSize(width, viewportHeight);
      await tempWindow.webContents.executeJavaScript(`
        (() => {
          const viewport = document.getElementById('capture-viewport');
          const root = document.getElementById('capture-root');
          if (!viewport || !root) {
            return false;
          }
          document.body.style.minHeight = '${viewportHeight}px';
          viewport.style.height = '${viewportHeight}px';
          root.style.transform = 'translateY(-${topOffset}px)';
          return true;
        })();
      `);
      await tempWindow.webContents.executeJavaScript(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));`);
    };

    tempWindow = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      useContentSize: true,
      width,
      height,
      webPreferences: {
        sandbox: false,
      },
    });

    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <style>
            html, body {
              margin: 0;
              padding: 0;
              width: ${width}px;
              background: transparent;
            }
            body {
              min-height: ${height}px;
              overflow: hidden;
            }
            #capture-viewport {
              width: ${width}px;
              height: ${height}px;
              overflow: hidden;
              position: relative;
              background: transparent;
            }
            #capture-root {
              width: ${width}px;
              position: absolute;
              left: 0;
              top: 0;
              transform-origin: top left;
            }
          </style>
        </head>
        <body><div id="capture-viewport"><div id="capture-root">${payload.html}</div></div></body>
      </html>
    `;
    await tempWindow.loadURL('about:blank');
    await tempWindow.webContents.executeJavaScript(`
      document.open();
      document.write(${JSON.stringify(html)});
      document.close();
      true;
    `);
    await tempWindow.webContents.executeJavaScript(`
      (async () => {
        const waitForImages = (images) => Promise.all(images.map((image) => new Promise((resolve) => {
          if (image.complete) {
            resolve();
            return;
          }
          const done = () => {
            image.removeEventListener('load', done);
            image.removeEventListener('error', done);
            resolve();
          };
          image.addEventListener('load', done, { once: true });
          image.addEventListener('error', done, { once: true });
        })));
        const preloadUrls = async (urls) => {
          await Promise.all(Array.from(urls).map((url) => new Promise((resolve) => {
            const image = new Image();
            const done = () => resolve();
            image.onload = done;
            image.onerror = done;
            image.src = url;
          })));
        };
        const collectBackgroundUrls = () => {
          const urls = new Set();
          const nodes = [document.body, ...Array.from(document.body.querySelectorAll('*'))];
          const pattern = /url\\((["']?)(.*?)\\1\\)/g;
          nodes.forEach((node) => {
            const value = window.getComputedStyle(node).backgroundImage;
            if (!value || value === 'none') {
              return;
            }
            pattern.lastIndex = 0;
            let match;
            while ((match = pattern.exec(value))) {
              if (match[2]) {
                urls.add(match[2]);
              }
            }
          });
          return urls;
        };
        if (document.fonts?.ready) {
          try {
            await document.fonts.ready;
          } catch {}
        }
        await waitForImages(Array.from(document.images));
        await preloadUrls(collectBackgroundUrls());
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return true;
      })();
    `);
    const renderedHeight = await tempWindow.webContents.executeJavaScript(`
      (() => {
        const root = document.getElementById('capture-root');
        if (!root) {
          return ${height};
        }
        const rect = root.getBoundingClientRect();
        return Math.max(
          ${height},
          Math.ceil(rect.height || 0),
          root.scrollHeight || 0,
          root.clientHeight || 0
        );
      })();
    `);
    const captureHeight = Math.max(1, Math.ceil(Number(renderedHeight) || height));
    await applyViewport(captureHeight, 0);
    const image = await tempWindow.webContents.capturePage({ x: 0, y: 0, width, height: captureHeight });
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(captureHeight * scale));
    const capturedSize = image.getSize();
    const widthRatio = capturedSize.width / width;
    const heightRatio = capturedSize.height / captureHeight;

    const isTruncatedCapture = (capturedSize.height < captureHeight && heightRatio < 0.9) || Math.abs(widthRatio - heightRatio) > 0.08;

    if (isTruncatedCapture && process.platform === 'win32') {
      const maxSliceHeight = Math.max(256, Math.floor(capturedSize.height * 0.85));
      const sliceHeight = Math.min(captureHeight, maxSliceHeight);
      if (sliceHeight >= captureHeight) {
        throw new Error(`Captured image height is smaller than expected (${capturedSize.width}x${capturedSize.height} vs ${targetWidth}x${targetHeight})`);
      }
      const slices: Array<{ top: number; height: number; dataUrl: string }> = [];
      for (let top = 0; top < captureHeight; top += sliceHeight) {
        const currentSliceHeight = Math.min(sliceHeight, captureHeight - top);
        await applyViewport(currentSliceHeight, top);
        const sliceImage = await tempWindow.webContents.capturePage({ x: 0, y: 0, width, height: currentSliceHeight });
        const sliceSize = sliceImage.getSize();
        const expectedSliceHeight = currentSliceHeight;
        if (sliceSize.height < expectedSliceHeight * 0.95) {
          throw new Error(`Captured slice height is smaller than expected (${sliceSize.width}x${sliceSize.height} vs ${targetWidth}x${expectedSliceHeight})`);
        }
        slices.push({ top, height: currentSliceHeight, dataUrl: sliceImage.toDataURL() });
      }
      const pngDataUrl = await tempWindow.webContents.executeJavaScript(`
        (async () => {
          const slices = ${JSON.stringify(slices)};
          const canvas = document.createElement('canvas');
          canvas.width = ${targetWidth};
          canvas.height = ${targetHeight};
          const context = canvas.getContext('2d');
          if (!context) {
            throw new Error('Canvas 2D context unavailable');
          }
          context.clearRect(0, 0, canvas.width, canvas.height);
          for (const slice of slices) {
            const image = await new Promise((resolve, reject) => {
              const img = new Image();
              img.onload = () => resolve(img);
              img.onerror = () => reject(new Error('Failed to load capture slice'));
              img.src = slice.dataUrl;
            });
            const destY = Math.round(slice.top * ${scale});
            const destHeight = Math.max(1, Math.round((slice.top + slice.height) * ${scale}) - destY);
            context.drawImage(image, 0, 0, image.width, image.height, 0, destY, canvas.width, destHeight);
          }
          return canvas.toDataURL('image/png');
        })();
      `);
      return Array.from(nativeImage.createFromDataURL(pngDataUrl).toPNG());
    }

    // On Windows long captures can silently return only the top slice.
    // Never stretch a truncated bitmap into the requested output size.
    if (isTruncatedCapture) {
      throw new Error(`Captured image height is smaller than expected (${capturedSize.width}x${capturedSize.height} vs ${targetWidth}x${targetHeight})`);
    }

    const normalizedImage = image.getSize().width === targetWidth && image.getSize().height === targetHeight
      ? image
      : image.resize({ width: targetWidth, height: targetHeight, quality: 'best' });
    return Array.from(normalizedImage.toPNG());
  } catch (error: any) {
    throw new Error(`Failed to render HTML to PNG: ${error.message}`);
  } finally {
    if (tempWindow && !tempWindow.isDestroyed()) {
      tempWindow.destroy();
    }
  }
});

ipcMain.handle('backup-ass-file', async (_event, filePath) => {
  try {
    const resolvedPath = resolveAppFilePath(filePath);
    if (!resolvedPath || !/\.ass$/i.test(resolvedPath)) {
      return null;
    }

    const runtimeDir = getRuntimeDirectory();
    const backupDir = path.join(runtimeDir, 'backup');
    fs.mkdirSync(backupDir, { recursive: true });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const baseName = path.basename(resolvedPath).replace(/\.ass$/i, '');
    const backupPath = path.join(backupDir, `${baseName}.${timestamp}.backup.ass`);

    const content = fs.readFileSync(resolvedPath, 'utf-8');
    fs.writeFileSync(backupPath, content, 'utf-8');
    return backupPath;
  } catch (error: any) {
    throw new Error(`Failed to backup ASS file: ${error.message}`);
  }
});

ipcMain.handle('capture-preview-to-clipboard', async (_event, payload: { html: string; width: number; height: number }) => {
  let tempWindow: BrowserWindow | null = null;
  let tempPath: string | null = null;
  try {
    if (!payload?.html || !Number.isFinite(payload.width) || !Number.isFinite(payload.height)) {
      return false;
    }
    const width = Math.max(1, Math.ceil(payload.width));
    const height = Math.max(1, Math.ceil(payload.height));

    tempPath = path.join(os.tmpdir(), `pomchat-preview-${Date.now()}.html`);
    await fs.promises.writeFile(tempPath, payload.html, 'utf-8');

    tempWindow = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      useContentSize: true,
      width: 100,
      height: 100,
      webPreferences: {
        sandbox: false,
        webSecurity: false,
      },
    });

    await tempWindow.loadURL(`file://${tempPath}`);

    await tempWindow.webContents.executeJavaScript(`
      (async () => {
        if (document.fonts?.ready) {
          try { await document.fonts.ready; } catch {}
        }
        await Promise.all(Array.from(document.images).map((img) => new Promise((resolve) => {
          if (img.complete) { resolve(undefined); return; }
          img.addEventListener('load', () => resolve(undefined), { once: true });
          img.addEventListener('error', () => resolve(undefined), { once: true });
        })));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return true;
      })();
    `);

    tempWindow.setContentSize(width, height, true);
    await new Promise((resolve) => setTimeout(resolve, 100));

    const image = await tempWindow.webContents.capturePage({ x: 0, y: 0, width, height });
    const resized = image.resize({ width, height });
    clipboard.writeImage(resized);
    return true;
  } catch (error: any) {
    throw new Error(`Failed to capture preview: ${error.message}`);
  } finally {
    if (tempWindow && !tempWindow.isDestroyed()) {
      tempWindow.destroy();
    }
    if (tempPath) {
      fs.promises.unlink(tempPath).catch(() => {});
    }
  }
});

ipcMain.handle('capture-rect-to-clipboard', async (_event, rect) => {
  if (!win) return false;

  try {
    const image = await win.webContents.capturePage(rect);
    clipboard.writeImage(image);
    return true;
  } catch (error: any) {
    throw new Error(`Failed to capture rect: ${error.message}`);
  }
});

// Config file handling
ipcMain.handle('load-config', async () => {
  try {
    return loadConfigFromDisk()?.config || null;
  } catch (error: any) {
    console.error('Failed to load config:', error);
    return null;
  }
});

ipcMain.handle('save-config', async (_event, config) => {
  try {
    ensureConfigDir();
    const userConfigDir = path.join(os.homedir(), '.config', 'pomchat');
    const configPath = path.join(userConfigDir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');
    await applyProxySettings(config?.ui?.proxy);
    return true;
  } catch (error: any) {
    console.error('Failed to save config:', error);
    return false;
  }
});

ipcMain.handle('show-message-box', async (_event, options: any) => {
  if (!win) return { response: 0 };
  return await dialog.showMessageBox(win, options);
});

ipcMain.handle('show-notification', async (_event, payload: { title: string; body: string }) => {
  if (Notification.isSupported()) {
    const notification = new Notification({ title: payload.title, body: payload.body });
    notification.show();
    return true;
  }
  return false;
});

ipcMain.handle('set-proxy', async (_event, proxy) => {
  try {
    await applyProxySettings(proxy);
    return true;
  } catch (error: any) {
    console.error('Failed to set proxy:', error);
    return false;
  }
});
