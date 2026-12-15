const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { fileURLToPath } = require('node:url');
const { planFrames, renderSparse } = require('./static-frames.cjs');

let cachedBundle = null;
let cachedPatchedBinariesDir = null;
let activeCancel = null;
let cancelRequested = false;

const getBundledBrowserExecutable = () => {
  const manifestPaths = [
    process.resourcesPath ? path.join(process.resourcesPath, 'remotion-browser', 'manifest.json') : null,
    path.join(process.env.APP_ROOT || process.cwd(), 'build', 'remotion-browser', 'manifest.json'),
  ].filter(Boolean);

  for (const manifestPath of manifestPaths) {
    try {
      if (!fs.existsSync(manifestPath)) {
        continue;
      }

      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const executablePath = path.join(
        path.dirname(manifestPath),
        manifest.bundleDir || '',
        ...(typeof manifest.executableSubpath === 'string' ? manifest.executableSubpath.split('/') : []),
      );

      if (fs.existsSync(executablePath)) {
        return executablePath;
      }
    } catch (error) {
      console.warn('Failed to resolve bundled Remotion browser:', error);
    }
  }

  return null;
};

const resolveAppFilePath = (filePath) => {
  if (!filePath) {
    return filePath;
  }

  const normalized = filePath.replace(/\\/g, '/');
  if (normalized.startsWith('/@fs/')) {
    const fsPath = normalized.slice('/@fs'.length);
    try {
      return decodeURIComponent(fsPath);
    } catch (_error) {
      return fsPath;
    }
  }

  if (normalized.startsWith('/projects/') || normalized.startsWith('projects/')) {
    return path.join(process.env.VITE_PUBLIC || process.env.APP_ROOT || process.cwd(), normalized.replace(/^\//, ''));
  }

  return filePath;
};

const getContentType = (filePath) => {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.mp3':
      return 'audio/mpeg';
    case '.aac':
      return 'audio/aac';
    case '.m4a':
      return 'audio/mp4';
    case '.wav':
      return 'audio/wav';
    case '.flac':
      return 'audio/flac';
    case '.mp4':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    case '.mkv':
      return 'video/x-matroska';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.svg':
      return 'image/svg+xml';
    case '.ttf':
      return 'font/ttf';
    case '.otf':
      return 'font/otf';
    case '.woff':
      return 'font/woff';
    case '.woff2':
      return 'font/woff2';
    default:
      return 'application/octet-stream';
  }
};

const getAvatarGifTranscodeDir = () => {
  const dir = path.join(os.homedir(), '.config', 'pomchat', 'cache', 'avatar-gif-transcodes');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const getBackgroundVideoTranscodeDir = () => {
  const dir = path.join(os.homedir(), '.config', 'pomchat', 'cache', 'background-video-transcodes');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const getRemotionBundleCacheDir = () => {
  const dir = path.join(os.homedir(), '.config', 'pomchat', 'cache', 'remotion-bundles');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const getRemotionCompositorCacheDir = () => {
  const dir = path.join(os.homedir(), '.config', 'pomchat', 'cache', 'remotion-compositor-bin');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const pruneCacheSubdirs = (parentDir, keepName, maxKeep = 2) => {
  try {
    const now = Date.now();
    const entries = fs.readdirSync(parentDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== keepName)
      .map((entry) => {
        const fullPath = path.join(parentDir, entry.name);
        let mtimeMs = 0;
        try { mtimeMs = fs.statSync(fullPath).mtimeMs; } catch (_error) { /* ignore */ }
        return { name: entry.name, fullPath, mtimeMs, isTemp: entry.name.includes('.tmp-') };
      });
    for (const entry of entries) {
      if (entry.isTemp && now - entry.mtimeMs > 10 * 60 * 1000) {
        fs.rmSync(entry.fullPath, { recursive: true, force: true });
      }
    }
    const stableEntries = entries
      .filter((entry) => !entry.isTemp)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const entry of stableEntries.slice(Math.max(0, maxKeep - 1))) {
      fs.rmSync(entry.fullPath, { recursive: true, force: true });
    }
  } catch (_error) {
    // Cache pruning is best-effort only.
  }
};

const parseFfmpegFraction = (value) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const [numStr, denStr] = value.split('/');
  const num = Number(numStr);
  const den = denStr !== undefined ? Number(denStr) : 1;
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
  return num / den;
};

const canSkipBackgroundVideoTranscode = (videoPath, binariesDirectory, normalizedFps, trimStart, trimDuration) => {
  if (trimStart > 0.001 || path.extname(videoPath).toLowerCase() !== '.mp4') {
    return null;
  }
  try {
    const raw = execFileSync(resolveFfprobeBinary(binariesDirectory), [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,pix_fmt,width,height,r_frame_rate,avg_frame_rate:format=duration',
      '-of', 'json',
      videoPath,
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).toString();
    const parsed = JSON.parse(raw);
    const stream = Array.isArray(parsed?.streams) ? parsed.streams[0] : null;
    if (!stream) return null;
    if (stream.codec_name !== 'h264' || stream.pix_fmt !== 'yuv420p') return null;
    if (!Number.isInteger(stream.width) || !Number.isInteger(stream.height) || stream.width % 2 !== 0 || stream.height % 2 !== 0) {
      return null;
    }
    const rFps = parseFfmpegFraction(stream.r_frame_rate);
    const avgFps = parseFfmpegFraction(stream.avg_frame_rate);
    if (rFps === null || avgFps === null) return null;
    if (Math.abs(rFps - normalizedFps) > 0.05 || Math.abs(avgFps - normalizedFps) > 0.05) {
      return null;
    }
    const duration = Number(parsed?.format?.duration);
    if (trimDuration !== null && (!Number.isFinite(duration) || Math.abs(duration - trimDuration) > 0.5)) {
      return null;
    }
    return { duration: Number.isFinite(duration) ? duration : null };
  } catch (_error) {
    return null;
  }
};

const resolveLocalMediaPath = (value) => {
  if (!value) return null;
  if (/^file:/i.test(value)) {
    try {
      return fileURLToPath(value);
    } catch (_error) {
      return null;
    }
  }
  if (/^(https?:|data:)/i.test(value)) {
    return null;
  }
  const resolved = resolveAppFilePath(value);
  return path.isAbsolute(resolved) ? resolved : null;
};

const isRegularFile = (filePath) => {
  try {
    return Boolean(filePath) && fs.statSync(filePath).isFile();
  } catch (_error) {
    return false;
  }
};

const getRemotionCompositorRoots = () => {
  const appRoot = process.env.APP_ROOT || process.cwd();
  const roots = [
    path.join(appRoot, 'node_modules', '@remotion'),
    path.join(__dirname, '..', 'node_modules', '@remotion'),
    process.resourcesPath ? path.join(process.resourcesPath, 'app', 'node_modules', '@remotion') : null,
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', '@remotion') : null,
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar', 'node_modules', '@remotion') : null,
  ].filter(Boolean);

  return [...new Set(roots)];
};

const resolveFfmpegBinary = (binariesDirectory) => {
  const ffmpegName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const appRoot = process.env.APP_ROOT || process.cwd();
  const candidatePaths = [];

  if (binariesDirectory) {
    candidatePaths.push(path.join(binariesDirectory, ffmpegName));
  }

  const preferredCompositorNames = [
    `compositor-${process.platform}-${process.arch}`,
    `compositor-${process.platform}-${process.arch}-msvc`,
    `compositor-${process.platform}-${process.arch}-gnu`,
    `compositor-${process.platform}-${process.arch}-musl`,
  ];

  for (const compositorRoot of getRemotionCompositorRoots()) {
    for (const compositorName of preferredCompositorNames) {
      candidatePaths.push(path.join(compositorRoot, compositorName, ffmpegName));
    }

    try {
      for (const entry of fs.readdirSync(compositorRoot)) {
        if (entry.startsWith(`compositor-${process.platform}-${process.arch}`)) {
          candidatePaths.push(path.join(compositorRoot, entry, ffmpegName));
        }
      }
    } catch (_error) {
      // The optional platform-specific Remotion package may not be installed.
    }
  }

  // Also support a manually bundled binary next to the worker in development
  // builds and in unpacked Electron packages.
  candidatePaths.push(
    path.join(__dirname, ffmpegName),
    path.join(appRoot, ffmpegName),
    path.join(appRoot, 'electron', ffmpegName),
    process.resourcesPath ? path.join(process.resourcesPath, 'app', 'electron', ffmpegName) : null,
    process.resourcesPath ? path.join(process.resourcesPath, 'electron', ffmpegName) : null,
    path.join(process.cwd(), ffmpegName),
  );

  // Finally resolve a system-installed FFmpeg to an absolute path instead of
  // relying on execFileSync() to use the worker's current working directory.
  for (const directory of (process.env.PATH || '').split(path.delimiter)) {
    if (directory) {
      candidatePaths.push(path.join(directory, ffmpegName));
    }
  }

  const uniqueCandidates = [...new Set(
    candidatePaths
      .filter(Boolean)
      .map((candidate) => path.resolve(candidate)),
  )];
  const resolvedPath = uniqueCandidates.find(isRegularFile);

  if (resolvedPath) {
    return resolvedPath;
  }

  throw new Error(
    `FFmpeg executable not found. Searched: ${uniqueCandidates.join('; ')}`,
  );
};

const resolveFfprobeBinary = (binariesDirectory) => {
  const ffmpegBinary = resolveFfmpegBinary(binariesDirectory);
  const ffprobeName = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
  const siblingPath = path.join(path.dirname(ffmpegBinary), ffprobeName);
  if (isRegularFile(siblingPath)) {
    return siblingPath;
  }
  return ffprobeName;
};

const probeOutputMedia = (outputPath, binariesDirectory) => {
  if (!outputPath || !isRegularFile(outputPath)) {
    return null;
  }
  try {
    const raw = execFileSync(resolveFfprobeBinary(binariesDirectory), [
      '-v', 'error',
      '-show_entries', 'stream=index,codec_type,codec_name,pix_fmt:stream_tags=encoder,alpha_mode:format=duration',
      '-of', 'json',
      outputPath,
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).toString();
    const parsed = JSON.parse(raw);
    const streams = Array.isArray(parsed?.streams)
      ? parsed.streams.map((stream) => {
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
  } catch (_error) {
    return null;
  }
};

const muxAudioIntoVideo = ({
  binariesDirectory,
  silentVideoPath,
  audioSourcePath,
  outputPath,
  startTime,
  duration,
  audioCodec,
}) => {
  const ffmpegBinary = resolveFfmpegBinary(binariesDirectory);
  const baseArgs = [
    '-y',
    '-i', silentVideoPath,
    ...(startTime > 0 ? ['-ss', String(startTime)] : []),
    '-t', String(duration),
    '-i', audioSourcePath,
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-movflags', '+faststart',
    '-avoid_negative_ts', 'make_zero',
    '-t', String(duration),
  ];
  const usePcmTranscode = audioCodec === 'pcm-16' || audioCodec === 'pcm_s16le';

  if (usePcmTranscode) {
    execFileSync(ffmpegBinary, [
      ...baseArgs,
      '-c:v', 'copy',
      '-c:a', 'pcm_s16le',
      '-af', 'aresample=async=1:first_pts=0',
      outputPath,
    ], { stdio: 'pipe', windowsHide: true });
    return { audioMode: 'pcm-transcode' };
  }

  // Preserve the source audio stream whenever the selected container accepts it.
  try {
    execFileSync(ffmpegBinary, [
      ...baseArgs,
      '-c', 'copy',
      outputPath,
    ], { stdio: 'pipe', windowsHide: true });
    return { audioMode: 'copy' };
  } catch (_copyError) {
    // Some containers cannot carry the source audio codec. Retry with lossless
    // PCM instead of AAC so clipped exports do not gain encoder delay/padding
    // at the end of the selected range.
    execFileSync(ffmpegBinary, [
      ...baseArgs,
      '-c:v', 'copy',
      '-c:a', 'pcm_s16le',
      '-af', 'aresample=async=1:first_pts=0',
      outputPath,
    ], { stdio: 'pipe', windowsHide: true });
    return { audioMode: 'pcm-transcode-fallback' };
  }
};

const transcodeGifAvatarToMp4 = (gifPath, binariesDirectory) => {
  if (!gifPath || path.extname(gifPath).toLowerCase() !== '.gif' || !fs.existsSync(gifPath)) {
    return gifPath;
  }

  const stat = fs.statSync(gifPath);
  const hash = crypto.createHash('sha1').update(`${gifPath}:${stat.size}:${stat.mtimeMs}`).digest('hex');
  const outputPath = path.join(getAvatarGifTranscodeDir(), `${hash}.mp4`);
  if (fs.existsSync(outputPath)) {
    return outputPath;
  }

  try {
    execFileSync(resolveFfmpegBinary(binariesDirectory), [
      '-y',
      '-i', gifPath,
      '-movflags', '+faststart',
      '-pix_fmt', 'yuv420p',
      '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2',
      outputPath,
    ], { stdio: 'ignore', windowsHide: true });
    return outputPath;
  } catch (_error) {
    return gifPath;
  }
};

const normalizeBackgroundVideoForRender = (videoPath, binariesDirectory, fps, exportRange) => {
  if (!videoPath || !/\.(mp4|webm|mov|mkv)(\?|$)/i.test(videoPath) || !fs.existsSync(videoPath)) {
    return { path: videoPath, trimmedToExportRange: false, duration: null };
  }

  const stat = fs.statSync(videoPath);
  const normalizedFps = Math.max(1, Math.round(Number.isFinite(fps) ? fps : 30));
  const trimStart = exportRange && typeof exportRange.start === 'number' ? Math.max(0, exportRange.start) : 0;
  const trimDuration = exportRange && typeof exportRange.start === 'number' && typeof exportRange.end === 'number'
    ? Math.max(0.1, exportRange.end - exportRange.start + 1 / normalizedFps)
    : null;
  const hash = crypto.createHash('sha1').update(`${videoPath}:${stat.size}:${stat.mtimeMs}:${normalizedFps}:${trimStart}:${trimDuration ?? 'full'}`).digest('hex');
  const outputPath = path.join(getBackgroundVideoTranscodeDir(), `${hash}.mp4`);
  if (fs.existsSync(outputPath)) {
    return { path: outputPath, trimmedToExportRange: Boolean(trimDuration), duration: trimDuration };
  }

  const directMatch = canSkipBackgroundVideoTranscode(videoPath, binariesDirectory, normalizedFps, trimStart, trimDuration);
  if (directMatch) {
    return { path: videoPath, trimmedToExportRange: false, duration: directMatch.duration };
  }

  const tempOutputPath = `${outputPath}.tmp-${process.pid}-${Date.now()}.mp4`;
  try {
    const command = [
      '-y',
      ...(trimStart > 0 ? ['-ss', String(trimStart)] : []),
      '-i', videoPath,
      ...(trimDuration ? ['-t', String(trimDuration)] : []),
      '-an',
      '-movflags', '+faststart',
      '-pix_fmt', 'yuv420p',
      '-vf', `fps=${normalizedFps},setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p`,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '18',
      '-vsync', 'cfr',
      '-video_track_timescale', String(normalizedFps * 1000),
      tempOutputPath,
    ];
    execFileSync(resolveFfmpegBinary(binariesDirectory), command, { stdio: 'ignore', windowsHide: true });
    try {
      fs.renameSync(tempOutputPath, outputPath);
    } catch (renameError) {
      fs.rmSync(tempOutputPath, { force: true });
      if (!fs.existsSync(outputPath)) {
        throw renameError;
      }
    }
    return { path: outputPath, trimmedToExportRange: Boolean(trimDuration), duration: trimDuration };
  } catch (_error) {
    fs.rmSync(tempOutputPath, { force: true });
    return { path: videoPath, trimmedToExportRange: false, duration: null };
  }
};

const createLocalMediaServer = async () => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      });
      res.end();
      return;
    }

    if (url.pathname !== '/media') {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const requestedPath = url.searchParams.get('path');
    if (!requestedPath) {
      res.writeHead(400);
      res.end('Missing path');
      return;
    }

    const resolvedPath = resolveAppFilePath(requestedPath);
    const stream = fs.createReadStream(resolvedPath);
    stream.on('open', () => {
      res.writeHead(200, {
        'Content-Type': getContentType(resolvedPath),
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      });
    });
    stream.on('error', () => {
      res.writeHead(404);
      res.end('Not found');
    });
    stream.pipe(res);
  });

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not start local media server');
  }

  return {
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
    urlForPath: (filePath) => `http://127.0.0.1:${address.port}/media?path=${encodeURIComponent(filePath)}`,
  };
};

const toMediaUrl = (value, mediaServer) => {
  if (!value) {
    return '';
  }

  if (/^file:/i.test(value)) {
    try {
      return mediaServer.urlForPath(fileURLToPath(value));
    } catch (_error) {
      return value;
    }
  }

  if (/^(https?:|data:)/i.test(value)) {
    return value;
  }

  const resolved = resolveAppFilePath(value);
  if (path.isAbsolute(resolved)) {
    return mediaServer.urlForPath(resolved);
  }

  return resolved;
};

const estimateRemainingMs = (elapsedMs, progress) => {
  if (progress <= 0 || progress >= 1) {
    return null;
  }

  return Math.max(0, Math.round(elapsedMs * ((1 - progress) / progress)));
};

const sendMessage = (message) => {
  if (typeof process.send === 'function') {
    process.send(message);
  }
};

const resolvePackagedModuleEntry = (packageName, fallbackEntry = 'dist/index.js') => {
  const root = process.env.APP_ROOT || process.cwd();
  const packageJsonCandidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar', 'node_modules', packageName, 'package.json') : null,
    path.join(root, 'app.asar', 'node_modules', packageName, 'package.json'),
    path.join(root, 'node_modules', packageName, 'package.json'),
    process.resourcesPath ? path.join(process.resourcesPath, 'app', 'node_modules', packageName, 'package.json') : null,
  ].filter(Boolean);

  const packageJsonPath = packageJsonCandidates.find((candidate) => fs.existsSync(candidate));
  if (!packageJsonPath) {
    throw new Error(`Package ${packageName} not found. Tried: ${packageJsonCandidates.join(', ')}`);
  }

  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  const entry = typeof packageJson.main === 'string' && packageJson.main
    ? packageJson.main
    : fallbackEntry;
  const entryPath = path.join(path.dirname(packageJsonPath), entry);

  if (!fs.existsSync(entryPath)) {
    throw new Error(`Package entry for ${packageName} not found: ${entryPath}`);
  }

  return entryPath;
};

const requirePackagedModule = (packageName, fallbackEntry) => {
  const entryPath = resolvePackagedModuleEntry(packageName, fallbackEntry);
  return require(entryPath);
};

const prepareInputProps = (config, mediaServer, binariesDirectory) => {
  const remapMarkdownImagePaths = (text) => {
    if (typeof text !== 'string' || !text) {
      return text;
    }

    return text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match, alt, src) => {
      const mediaUrl = toMediaUrl((src || '').trim(), mediaServer);
      return `![${alt}](${mediaUrl})`;
    });
  };

  const speakers = Object.fromEntries(
    Object.entries(config.speakers || {}).map(([key, speaker]) => [
      key,
      {
        ...speaker,
        avatar: (() => {
          const localPath = resolveLocalMediaPath(speaker.avatar);
          const mediaPath = transcodeGifAvatarToMp4(localPath, binariesDirectory);
          if (mediaPath && path.isAbsolute(mediaPath)) {
            return mediaServer.urlForPath(mediaPath);
          }
          return toMediaUrl(speaker.avatar, mediaServer);
        })(),
      },
    ]),
  );

  const localBackgroundPath = resolveLocalMediaPath(config.background?.image);
  const normalizedBackground = config.exportParallelSegments
    ? normalizeBackgroundVideoForRender(localBackgroundPath, binariesDirectory, config.fps, config.exportRange)
    : { path: localBackgroundPath, trimmedToExportRange: false, duration: null };
  const normalizedBackgroundPath = normalizedBackground.path;
  const backgroundImage = normalizedBackgroundPath && path.isAbsolute(normalizedBackgroundPath)
    ? mediaServer.urlForPath(normalizedBackgroundPath)
    : toMediaUrl(config.background?.image, mediaServer);

  return {
    ...config,
    content: Array.isArray(config.content)
      ? config.content.map((item) => item?.type === 'text'
        ? { ...item, text: remapMarkdownImagePaths(item.text || '') }
        : item)
      : config.content,
    audioPath: toMediaUrl(config.audioPath, mediaServer),
    // The editor analyses the audio once and hands the result to the worker; the
    // render reads those numbers instead of decoding audio itself.
    audioVizGrid: config.audioVizGridPath ? mediaServer.urlForPath(config.audioVizGridPath) : undefined,
    audioVizGridPath: undefined,
    fontPresets: Object.fromEntries(
      Object.entries(config.fontPresets || {}).map(([key, preset]) => [
        key,
        {
          ...preset,
          filePath: toMediaUrl(preset?.filePath, mediaServer),
        },
      ]),
    ),
    background: {
      ...config.background,
      image: backgroundImage,
      duration: normalizedBackground.trimmedToExportRange
        ? normalizedBackground.duration
        : config.background?.duration,
      renderStartsAtZero: normalizedBackground.trimmedToExportRange,
      slides: Array.isArray(config.background?.slides)
        ? config.background.slides.map((slide) => ({
            ...slide,
            image: toMediaUrl(slide?.image, mediaServer),
          }))
        : [],
    },
    speakers,
  };
};

const ENCODING_PROGRESS_START = 0.1;
const ENCODING_PROGRESS_END = 0.95;

const DEFAULT_MAX_RENDER_CONCURRENCY = 8;

const getRenderConcurrency = (requestedConcurrency) => {
  const cpuCount = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
  const maxConcurrency = Math.max(1, cpuCount);
  if (typeof requestedConcurrency !== 'number' || !Number.isFinite(requestedConcurrency)) {
    return Math.min(maxConcurrency, DEFAULT_MAX_RENDER_CONCURRENCY);
  }
  return Math.max(1, Math.min(maxConcurrency, Math.round(requestedConcurrency)));
};

const patchMacCompositorBinaries = () => {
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
  let compositorVersion = 'unknown';
  try {
    compositorVersion = String(JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')).version || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_');
  } catch (_error) {
    // Fall back to source-dir + binary stat hash.
  }
  const hashInput = [sourceDir, compositorVersion];
  for (const binary of ['ffmpeg', 'ffprobe', 'remotion']) {
    const binaryPath = path.join(sourceDir, binary);
    try {
      const stat = fs.statSync(binaryPath);
      hashInput.push(`${binary}:${stat.size}:${stat.mtimeMs}`);
    } catch (_error) {
      hashInput.push(`${binary}:missing`);
    }
  }
  const hash = crypto.createHash('sha1').update(hashInput.join('|')).digest('hex').slice(0, 12);
  const cacheRoot = getRemotionCompositorCacheDir();
  const dirName = `${process.arch}-${compositorVersion}-${hash}`;
  const targetDir = path.join(cacheRoot, dirName);
  const marker = path.join(targetDir, '.patched-v2');

  if (!fs.existsSync(marker)) {
    const stagingDir = path.join(cacheRoot, `${dirName}.tmp-${process.pid}-${Date.now()}`);
    try {
      fs.rmSync(stagingDir, { recursive: true, force: true });
      fs.cpSync(sourceDir, stagingDir, { recursive: true });

      const dylibs = fs.readdirSync(stagingDir).filter((name) => name.endsWith('.dylib'));
      const patchTarget = (filePath) => {
        dylibs.forEach((libName) => {
          execFileSync('install_name_tool', ['-change', libName, `@loader_path/${libName}`, filePath]);
        });
      };

      dylibs.forEach((libName) => {
        const dylibPath = path.join(stagingDir, libName);
        execFileSync('install_name_tool', ['-id', `@loader_path/${libName}`, dylibPath]);
        patchTarget(dylibPath);
      });

      ['ffmpeg', 'ffprobe', 'remotion'].forEach((binary) => {
        const binaryPath = path.join(stagingDir, binary);
        patchTarget(binaryPath);
      });

      const signTarget = (filePath) => {
        execFileSync('codesign', ['--force', '--sign', '-', '--timestamp=none', filePath]);
      };

      dylibs.forEach((libName) => {
        signTarget(path.join(stagingDir, libName));
      });
      ['ffmpeg', 'ffprobe', 'remotion'].forEach((binary) => {
        signTarget(path.join(stagingDir, binary));
      });

      fs.writeFileSync(path.join(stagingDir, '.patched-v2'), 'ok');
      try {
        fs.renameSync(stagingDir, targetDir);
      } catch (renameError) {
        fs.rmSync(stagingDir, { recursive: true, force: true });
        if (!fs.existsSync(marker)) {
          throw renameError;
        }
      }
      pruneCacheSubdirs(cacheRoot, dirName, 2);
    } catch (error) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
      throw error;
    }
  }

  cachedPatchedBinariesDir = targetDir;
  return cachedPatchedBinariesDir;
};

const computeRemotionBundleFingerprint = (entryPoint) => {
  const appBaseDir = path.resolve(path.dirname(entryPoint), '..', '..');
  const hash = crypto.createHash('sha1');
  hash.update(`v1|${entryPoint}|${process.platform}|${process.arch}`);

  const hashFile = (filePath) => {
    try {
      const stat = fs.statSync(filePath);
      if (stat.isFile()) {
        hash.update(`|${path.relative(appBaseDir, filePath)}:${stat.size}:${stat.mtimeMs}`);
      }
    } catch (_error) {
      // Ignore optional paths.
    }
  };

  const hashTree = (dirPath) => {
    if (!fs.existsSync(dirPath)) return;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        hashTree(fullPath);
      } else if (entry.isFile()) {
        hashFile(fullPath);
      }
    }
  };

  hashFile(path.join(appBaseDir, 'package.json'));
  hashFile(path.join(appBaseDir, 'src', 'fontPresets.ts'));
  hashFile(path.join(appBaseDir, 'src', 'utils', 'avatarFallback.ts'));
  hashTree(path.join(appBaseDir, 'src', 'remotion'));
  hashTree(path.join(appBaseDir, 'src', 'components', 'chat'));

  return hash.digest('hex').slice(0, 16);
};

const getBundle = async (bundleFn) => {
  if (!cachedBundle) {
    const root = process.env.APP_ROOT || process.cwd();
    const candidates = [
      // asar unpacked paths (priority when asar: true)
      process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'src/remotion/Root.tsx') : null,
      path.join(root, 'app.asar.unpacked', 'src/remotion/Root.tsx'),
      // direct paths (dev mode or asar: false)
      path.join(root, 'src/remotion/Root.tsx'),
      process.resourcesPath ? path.join(process.resourcesPath, 'app', 'src/remotion/Root.tsx') : null,
    ].filter(Boolean);

    const entryPoint = candidates.find((candidate) => fs.existsSync(candidate));
    if (!entryPoint) {
      throw new Error(`Remotion entry not found. Tried: ${candidates.join(', ')}`);
    }

    const cacheRoot = getRemotionBundleCacheDir();
    const fingerprint = computeRemotionBundleFingerprint(entryPoint);
    const dirName = `bundle-${fingerprint}`;
    const targetDir = path.join(cacheRoot, dirName);
    const readyMarker = path.join(targetDir, '.bundle-ready');
    const indexHtml = path.join(targetDir, 'index.html');

    if (fs.existsSync(readyMarker) && fs.existsSync(indexHtml)) {
      cachedBundle = Promise.resolve(targetDir);
      return cachedBundle;
    }

    const stagingDir = path.join(cacheRoot, `${dirName}.tmp-${process.pid}-${Date.now()}`);
    cachedBundle = (async () => {
      try {
        const builtDir = await bundleFn({
          entryPoint,
          outDir: stagingDir,
          onProgress: () => undefined,
        });
        fs.writeFileSync(path.join(builtDir, '.bundle-ready'), 'ok');
        try {
          fs.renameSync(builtDir, targetDir);
        } catch (renameError) {
          fs.rmSync(builtDir, { recursive: true, force: true });
          if (!fs.existsSync(readyMarker) || !fs.existsSync(indexHtml)) {
            throw renameError;
          }
        }
        pruneCacheSubdirs(cacheRoot, dirName, 2);
        return targetDir;
      } catch (error) {
        fs.rmSync(stagingDir, { recursive: true, force: true });
        cachedBundle = null;
        throw error;
      }
    })();
  }

  return cachedBundle;
};

const runRender = async (config) => {
  const startedAt = Date.now();
  const { bundle } = requirePackagedModule('@remotion/bundler', 'dist/index.js');
  const { renderMedia, renderFrames, selectComposition, makeCancelSignal, openBrowser } = requirePackagedModule('@remotion/renderer', 'dist/index.js');
  const { cancelSignal, cancel } = makeCancelSignal();
  activeCancel = cancel;
  if (cancelRequested) {
    cancel();
  }
  const mediaServer = await createLocalMediaServer();
  const binariesDirectory = patchMacCompositorBinaries();
  const browserExecutable = getBundledBrowserExecutable();
  const resolveHardwareStrategy = () => {
    const mode = config.exportHardware || 'auto';

    if (mode === 'cpu') {
      return {
        hardwareAcceleration: 'disable',
        gl: 'swiftshader',
      };
    }

    if (mode === 'gpu') {
      if (process.platform === 'win32') {
        // Remotion 4.0.484+ supports NVIDIA NVENC on Windows.
        // Keep GPU preference but allow the software retry below.
        return { hardwareAcceleration: 'if-possible', gl: 'angle' };
      }
      if (process.platform === 'darwin') {
        return { hardwareAcceleration: 'if-possible', gl: 'angle' };
      }
      return { hardwareAcceleration: 'if-possible', gl: 'angle' };
    }

    // Auto mode: platform-aware defaults
    if (process.platform === 'darwin') {
      return { hardwareAcceleration: 'disable', gl: 'swiftshader' };
    }
    if (process.platform === 'win32') {
      return { hardwareAcceleration: 'if-possible', gl: 'angle' };
    }
    return { hardwareAcceleration: 'if-possible', gl: 'angle' };
  };

  const hardwareStrategy = resolveHardwareStrategy();
  const isBrowserGlError = (error, failedStage) => {
    const message = (error && error.message ? error.message : '').toLowerCase();
    if (failedStage === 'browser') {
      return true;
    }
    return (
      message.includes('gpu process') ||
      message.includes('angle') ||
      message.includes('swiftshader') ||
      message.includes('webgl') ||
      message.includes('egl') ||
      message.includes('vulkan') ||
      message.includes('opengl') ||
      message.includes('d3d11') ||
      message.includes('direct3d')
    );
  };
  const isVideoEncoderError = (error) => {
    const message = (error && error.message ? error.message : '').toLowerCase();
    return (
      message.includes('hardware acceleration') ||
      message.includes('hardware encoder') ||
      message.includes('nvenc') ||
      message.includes('nvcuda') ||
      message.includes('libcuda') ||
      message.includes('videotoolbox') ||
      message.includes('error while opening encoder') ||
      message.includes('failed to initialize encoder') ||
      message.includes('no capable devices found')
    );
  };
  const resolveNextFallbackStrategy = (strategy, error, failedStage, isAlphaExport) => {
    const canFallbackGl = strategy.gl !== 'swiftshader';
    const canFallbackEncoder = !isAlphaExport && strategy.hardwareAcceleration !== 'disable';
    const glFailed = canFallbackGl && isBrowserGlError(error, failedStage);
    const encoderFailed = canFallbackEncoder && isVideoEncoderError(error);

    if (glFailed && !encoderFailed) {
      return {
        strategy: { ...strategy, gl: 'swiftshader' },
        reason: 'Browser GPU/ANGLE unavailable, falling back to SwiftShader',
        progressLabel: 'Browser GPU unavailable, retrying with SwiftShader',
      };
    }
    if (encoderFailed && !glFailed) {
      return {
        strategy: { ...strategy, hardwareAcceleration: 'disable' },
        reason: 'Hardware video encoder unavailable, falling back to software encoder',
        progressLabel: 'Hardware encoder unavailable, retrying with software encoder',
      };
    }
    if (glFailed || encoderFailed) {
      return {
        strategy: { hardwareAcceleration: 'disable', gl: 'swiftshader' },
        reason: 'GPU and hardware encoder unavailable, falling back to CPU',
        progressLabel: 'GPU unavailable, retrying with CPU',
      };
    }
    return null;
  };

  try {
    const inputProps = prepareInputProps(config, mediaServer, binariesDirectory);
    const localAudioSourcePath = resolveLocalMediaPath(config.audioPath);
    const exportFormat = config.exportFormat === 'mov-alpha' || config.exportFormat === 'webm-alpha' ? config.exportFormat : 'mp4';
    const isMovAlpha = exportFormat === 'mov-alpha';
    const isWebmAlpha = exportFormat === 'webm-alpha';
    const isAlphaExport = isMovAlpha || isWebmAlpha;
    const shouldPostMuxLocalAudio = (exportFormat === 'mp4' || exportFormat === 'mov-alpha') && Boolean(localAudioSourcePath);
    const renderCodec = isMovAlpha ? 'prores' : isWebmAlpha ? 'vp8' : 'h264';
    const shouldTranscodeRenderedAudio = config.audioTranscodeCodec === 'pcm-16';
    const renderAudioCodec = shouldPostMuxLocalAudio
      ? null
      : config.audioPath
        ? (isWebmAlpha ? 'opus' : shouldTranscodeRenderedAudio ? 'pcm-16' : 'aac')
        : null;
    if (shouldPostMuxLocalAudio) {
      // Keep local audio out of Remotion's stitch step. FFmpeg post-muxing below
      // applies the export-range offset and preserves the source track when possible.
      inputProps.audioPath = '';
    }
    const renderPixelFormat = isMovAlpha ? 'yuva444p10le' : isWebmAlpha ? 'yuva420p' : 'yuv420p';
    const renderImageFormat = isAlphaExport ? 'png' : 'jpeg';
    const renderJpegQuality = isAlphaExport ? undefined : 92;

    inputProps.transparentBackground = isAlphaExport;
    if (isAlphaExport) {
      inputProps.background = {
        ...(inputProps.background || {}),
        image: '',
        blur: 0,
        brightness: 1,
        // A transparent export drops the background: only overlay assets survive.
        // Audio visualizations are kept on any layer, since they are generated content
        // rather than part of the replaced background.
        slides: Array.isArray(inputProps.background?.slides)
          ? inputProps.background.slides.filter((slide) => slide?.layer === 'overlay' || slide?.type === 'audio-viz')
          : [],
      };
    }
    const durationSeconds = Math.max(0.1, inputProps.exportRange.end - inputProps.exportRange.start);
    const expectedEncoderForStrategy = (strategy) => {
      if (renderCodec === 'h264') {
        if (strategy.hardwareAcceleration !== 'disable') {
          if (process.platform === 'darwin') return 'h264_videotoolbox';
          if (process.platform === 'win32' || process.platform === 'linux') return 'h264_nvenc';
        }
        return 'libx264';
      }
      if (renderCodec === 'prores') {
        return strategy.hardwareAcceleration !== 'disable' && process.platform === 'darwin' ? 'prores_videotoolbox' : 'prores_ks';
      }
      if (renderCodec === 'vp8') return 'libvpx';
      return null;
    };
    const isHardwareVideoEncoder = (encoder) => /(?:_nvenc|_videotoolbox|_qsv|_amf|_vaapi|_mediacodec)$/i.test(encoder);
    const diagnostics = {
      requestedHardware: config.exportHardware || 'auto',
      codec: renderCodec,
      exportFormat,
      dimensions: config.dimensions || null,
      fps: config.fps || null,
      durationSeconds,
      renderConcurrency: getRenderConcurrency(config.renderConcurrency),
      audioSource: config.audioPath ? (localAudioSourcePath ? 'local' : 'remote') : 'none',
      audioPipeline: shouldPostMuxLocalAudio
        ? 'ffmpeg-postmux'
        : shouldTranscodeRenderedAudio
          ? 'remotion-pcm-transcode'
          : config.audioPath
            ? 'remotion'
            : 'none',
      audioTranscodeCodec: shouldTranscodeRenderedAudio ? 'pcm_s16le' : null,
      audioMuxMode: null,
      attempts: [],
      fallbackUsed: false,
      fallbackReason: null,
      fallbackReasons: [],
      logMessages: [],
    };
    let activeAttempt = null;
    const collectRemotionLog = ({ previewString }) => {
      const message = typeof previewString === 'string' ? previewString : '';
      const encoderMatch = message.match(/Encoder:\s*([^,]+),\s*hardware accelerated:\s*(true|false)/i);
      if (encoderMatch && activeAttempt) {
        activeAttempt.actualEncoder = encoderMatch[1].trim();
        activeAttempt.hardwareAccelerated = encoderMatch[2].toLowerCase() === 'true';
        return;
      }
      if (/Hardware encoder ".+" not available|Hardware accelerated encoding disabled/i.test(message)) {
        const safeMessage = message.replace(/\s+/g, ' ').trim();
        if (safeMessage && diagnostics.logMessages.length < 8 && !diagnostics.logMessages.includes(safeMessage)) {
          diagnostics.logMessages.push(safeMessage);
        }
      }
    };

    let lastProgressSentAt = 0;
    let lastProgressValue = -1;
    let lastStage = '';

  const sendProgress = (progress, stage, force = false) => {
    const now = Date.now();
    const progressChanged = Math.abs(progress - lastProgressValue) >= 0.02;
    const stageChanged = stage !== lastStage;
    const intervalPassed = now - lastProgressSentAt >= 160;
    if (!force && !progressChanged && !stageChanged && !intervalPassed) {
      return;
    }

    lastProgressSentAt = now;
    lastProgressValue = progress;
    lastStage = stage;
    const elapsedMs = Date.now() - startedAt;
    sendMessage({
      type: 'progress',
      payload: {
        progress,
        elapsedMs,
        estimatedRemainingMs: estimateRemainingMs(elapsedMs, progress),
        stage,
      },
    });
  };

    sendProgress(0.02, 'Bundling Remotion composition', true);
    const bundleStartedAt = Date.now();
    const serveUrl = await getBundle(bundle);
    diagnostics.bundleMs = Date.now() - bundleStartedAt;

    const renderOnce = async (strategy) => {
      const effectiveHardwareAcceleration = isAlphaExport ? 'disable' : strategy.hardwareAcceleration;
      const attempt = {
        strategy: strategy.hardwareAcceleration,
        effectiveHardwareAcceleration,
        browserGl: strategy.gl,
        expectedEncoder: expectedEncoderForStrategy({ ...strategy, hardwareAcceleration: effectiveHardwareAcceleration }),
        actualEncoder: null,
        hardwareAccelerated: null,
        encoderSource: null,
        ffmpegVideoEncoders: [],
        quality: null,
        phaseMs: {},
        failedStage: null,
        error: null,
        success: false,
      };
      diagnostics.attempts.push(attempt);
      activeAttempt = attempt;

      let currentStage = 'browser';
      let browser = null;
      try {
        sendProgress(0.06, 'Launching browser');
        const browserStartedAt = Date.now();
        browser = await openBrowser('chrome', {
          browserExecutable,
          chromiumOptions: {
            disableWebSecurity: true,
            gl: strategy.gl,
          },
          logLevel: 'error',
        });
        attempt.phaseMs.browser = Date.now() - browserStartedAt;

        currentStage = 'composition';
        sendProgress(0.08, 'Resolving composition');
        const compositionStartedAt = Date.now();
        const composition = await selectComposition({
          serveUrl,
          id: 'PodchatRender',
          inputProps,
          puppeteerInstance: browser,
          logLevel: 'error',
          onLog: collectRemotionLog,
          binariesDirectory,
          browserExecutable,
          chromiumOptions: {
            disableWebSecurity: true,
            gl: strategy.gl,
          },
        });
        attempt.phaseMs.composition = Date.now() - compositionStartedAt;

        sendProgress(ENCODING_PROGRESS_START, isMovAlpha ? 'Encoding MOV alpha (FFmpeg)' : isWebmAlpha ? 'Encoding WebM alpha (FFmpeg)' : 'Encoding video (FFmpeg)');
        const qualityOptions = strategy.hardwareAcceleration === 'disable' && !isAlphaExport
          ? {
              x264Preset: config.x264Preset || 'veryfast',
              crf: config.crf || 20,
            }
          : !isAlphaExport
            ? {
                videoBitrate: `${Math.max(2, Math.round(
                  ({ fast: 6, balance: 10, high: 16 }[config.exportQuality] || 10)
                  * (composition.width * composition.height / (1920 * 1080))
                  * (composition.fps / 30),
                ))}M`,
              }
            : {};
        attempt.quality = { ...qualityOptions };

        currentStage = 'render';
        const renderStartedAt = Date.now();
        const frameOptions = {
          serveUrl, composition, puppeteerInstance: browser, inputProps, cancelSignal,
          logLevel: 'warn', onLog: collectRemotionLog,
          concurrency: getRenderConcurrency(config.renderConcurrency),
          imageFormat: renderImageFormat, jpegQuality: renderJpegQuality,
          binariesDirectory, browserExecutable,
          chromiumOptions: { disableWebSecurity: true, gl: strategy.gl },
        };
        const frames = !isAlphaExport && !inputProps.audioPath && typeof renderFrames === 'function'
          ? planFrames(config, composition, resolveLocalMediaPath) : null;
        if (frames) {
          const encoder = attempt.expectedEncoder;
          const total = composition.durationInFrames;
          attempt.captureMode = 'jpeg-ffconcat';
          attempt.frameReuse = { rendered: frames.length, reused: total - frames.length, total };
          const timings = await renderSparse({
            renderFrames, options: frameOptions, frames, binary: resolveFfmpegBinary(binariesDirectory),
            encoder, quality: qualityOptions, output: config.outputPath,
            onProgress: (written, captured) => {
              const ratio = (written / total + captured / frames.length) / 2;
              sendProgress(ENCODING_PROGRESS_START + ratio * (ENCODING_PROGRESS_END - ENCODING_PROGRESS_START), 'Encoding video (FFmpeg)');
            },
          });
          Object.assign(attempt.frameReuse, timings);
          attempt.ffmpegVideoEncoders.push(encoder);
          attempt.actualEncoder = encoder;
          attempt.hardwareAccelerated = isHardwareVideoEncoder(encoder);
          attempt.encoderSource = 'ffmpegArgs';
        } else await renderMedia({
          ...frameOptions,
          // Keep alpha exports on the original PNG sequence path. Dynamic MP4
          // negotiates shared memory with the browser and FFmpeg, with JPEG fallback.
          disableSharedMemoryCapture: isAlphaExport,
          disallowParallelEncoding: isAlphaExport,
          codec: renderCodec,
          proResProfile: isMovAlpha ? '4444' : undefined,
          audioCodec: renderAudioCodec,
          outputLocation: config.outputPath,
          overwrite: true,
          ffmpegOverride: ({ type, args }) => {
            if (Array.isArray(args)) {
              if (type === 'pre-stitcher') {
                if (args.includes('remotionshm')) attempt.captureMode = 'remotionshm';
                else if (args.includes('image2pipe')) attempt.captureMode = 'jpeg';
              } else if (isAlphaExport) {
                attempt.captureMode = 'png';
              }
              let videoEncoder = '';
              for (let index = args.lastIndexOf('-i') + 1; index < args.length - 1; index += 1) {
                if (!['-c:v', '-vcodec', '-codec:v'].includes(args[index])) continue;
                const encoder = args[index + 1];
                if (typeof encoder !== 'string' || encoder === 'copy') continue;
                videoEncoder = encoder;
                if (!attempt.ffmpegVideoEncoders.includes(encoder)) {
                  attempt.ffmpegVideoEncoders.push(encoder);
                }
                attempt.actualEncoder = encoder;
                attempt.hardwareAccelerated = isHardwareVideoEncoder(encoder);
                attempt.encoderSource = 'ffmpegArgs';
              }

              // NVENC/VideoToolbox may prepend encoder delay through B-frames.
              // The resulting first PTS can be 100 ms, even though the render
              // starts at frame 0. Disable B-frames for hardware H.264 so the
              // encoded stream and the final container both start at timestamp 0.
              if (type === 'pre-stitcher' && renderCodec === 'h264' && isHardwareVideoEncoder(videoEncoder)) {
                const nextArgs = [...args];
                const bFrameIndex = nextArgs.findIndex((arg) => arg === '-bf');
                if (bFrameIndex >= 0 && bFrameIndex + 1 < nextArgs.length) {
                  nextArgs[bFrameIndex + 1] = '0';
                } else {
                  nextArgs.splice(Math.max(0, nextArgs.length - 1), 0, '-bf', '0');
                }
                return nextArgs;
              }
            }
            return args;
          },
          ...qualityOptions,
          pixelFormat: renderPixelFormat,
          hardwareAcceleration: isAlphaExport ? 'disable' : strategy.hardwareAcceleration,
          onProgress: ({ progress, stitchStage, renderedFrames, encodedFrames }) => {
            const normalized = Math.max(0, Math.min(1, progress || 0));
            const totalFrames = Math.max(1, composition.durationInFrames || 1);
            const renderedRatio = Math.max(0, Math.min(1, (renderedFrames || 0) / totalFrames));
            const encodedRatio = Math.max(0, Math.min(1, (encodedFrames || 0) / totalFrames));

            let stage = isMovAlpha ? 'Encoding MOV alpha (FFmpeg)' : isWebmAlpha ? 'Encoding WebM alpha (FFmpeg)' : 'Encoding video (FFmpeg)';
            // Use normalized progress as baseline to avoid long stalls
            // when encodedFrames updates are sparse on some platforms.
            let weightedProgress = ENCODING_PROGRESS_START + Math.max(renderedRatio, normalized * 0.55) * (ENCODING_PROGRESS_END - ENCODING_PROGRESS_START) * 0.5;

            if (stitchStage === 'encoding') {
              stage = isMovAlpha ? 'Encoding MOV alpha (FFmpeg)' : isWebmAlpha ? 'Encoding WebM alpha (FFmpeg)' : 'Encoding video (FFmpeg)';
              weightedProgress = ENCODING_PROGRESS_START + Math.max(encodedRatio, normalized) * (ENCODING_PROGRESS_END - ENCODING_PROGRESS_START);
            } else if (stitchStage === 'muxing') {
              stage = 'Muxing audio/video';
              weightedProgress = 0.95 + normalized * 0.03;
            } else if (normalized >= 0.99) {
              stage = 'Finalizing video';
              weightedProgress = 0.98;
            }

            sendProgress(Math.max(ENCODING_PROGRESS_START, Math.min(0.99, weightedProgress)), stage);
          },
        });
        attempt.phaseMs.render = Date.now() - renderStartedAt;
        attempt.success = true;

        return composition;
      } catch (error) {
        attempt.failedStage = currentStage;
        attempt.error = error && error.message ? error.message : String(error);
        throw error;
      } finally {
        if (browser) {
          await browser.close({ silent: true }).catch(() => undefined);
        }
      }
    };

    let composition;
    let muxedAudioMode = null;
    if (cancelRequested) {
      throw new Error('Export cancelled');
    }
    let usedStrategy = { ...hardwareStrategy };
    const attemptedStrategies = new Set();
    while (true) {
      const strategyKey = `${usedStrategy.gl}:${isAlphaExport ? 'disable' : usedStrategy.hardwareAcceleration}`;
      attemptedStrategies.add(strategyKey);
      try {
        composition = await renderOnce(usedStrategy);
        break;
      } catch (error) {
        if (cancelRequested) {
          throw error;
        }
        const failedStage = activeAttempt?.failedStage || 'render';
        const fallback = resolveNextFallbackStrategy(usedStrategy, error, failedStage, isAlphaExport);
        if (!fallback) {
          throw error;
        }
        const nextKey = `${fallback.strategy.gl}:${isAlphaExport ? 'disable' : fallback.strategy.hardwareAcceleration}`;
        if (attemptedStrategies.has(nextKey)) {
          throw error;
        }
        console.warn(`${fallback.reason}:`, error && error.message ? error.message : error);
        diagnostics.fallbackUsed = true;
        diagnostics.fallbackReason = fallback.reason;
        diagnostics.fallbackReasons.push(fallback.reason);
        sendProgress(0.15, fallback.progressLabel);
        usedStrategy = fallback.strategy;
      }
    }

    const renderedDurationSeconds = composition
      ? Math.max(0.1, composition.durationInFrames / composition.fps)
      : durationSeconds;
    diagnostics.renderedDurationSeconds = renderedDurationSeconds;

    if (shouldPostMuxLocalAudio) {
      if (cancelRequested) {
        throw new Error('Export cancelled');
      }
      sendProgress(0.97, 'Muxing audio/video', true);
      const muxStartedAt = Date.now();

      const tempDir = fs.mkdtempSync(path.join(path.dirname(config.outputPath), '.pomchat-postmux-'));
      const silentVideoPath = path.join(tempDir, path.basename(config.outputPath));

      try {
        fs.renameSync(config.outputPath, silentVideoPath);
        const exportDuration = renderedDurationSeconds;
        const muxResult = muxAudioIntoVideo({
          binariesDirectory,
          silentVideoPath,
          audioSourcePath: localAudioSourcePath,
          outputPath: config.outputPath,
          startTime: Math.max(0, inputProps.exportRange.start || 0),
          duration: exportDuration,
          audioCodec: config.audioTranscodeCodec,
        });
        muxedAudioMode = muxResult.audioMode;
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
      diagnostics.audioMuxMode = muxedAudioMode;
      diagnostics.audioMuxMs = Date.now() - muxStartedAt;
    }

    if (cancelRequested) {
      throw new Error('Export cancelled');
    }

    diagnostics.outputMedia = probeOutputMedia(config.outputPath, binariesDirectory);
    const finalAttempt = diagnostics.attempts[diagnostics.attempts.length - 1] || null;
    diagnostics.final = finalAttempt;
    diagnostics.expectedEncoder = finalAttempt?.expectedEncoder || null;
    diagnostics.actualEncoder = finalAttempt?.actualEncoder || null;
    diagnostics.captureMode = finalAttempt?.captureMode || null;
    diagnostics.encoderSource = finalAttempt?.encoderSource || null;
    diagnostics.ffmpegVideoEncoders = finalAttempt?.ffmpegVideoEncoders || [];
    diagnostics.hardwareAccelerated = finalAttempt?.hardwareAccelerated ?? null;
    diagnostics.browserGl = finalAttempt?.browserGl || null;
    diagnostics.strategy = finalAttempt?.strategy || null;
    diagnostics.effectiveHardwareAcceleration = finalAttempt?.effectiveHardwareAcceleration || null;
    diagnostics.totalMs = Date.now() - startedAt;
    const encoderLabel = diagnostics.actualEncoder || diagnostics.expectedEncoder || 'unknown';
    const accelerationLabel = diagnostics.hardwareAccelerated === true
      ? 'hardware'
      : diagnostics.hardwareAccelerated === false
        ? 'software'
        : 'unconfirmed';

    const elapsedMs = Date.now() - startedAt;
    const realTimeFactor = elapsedMs / (renderedDurationSeconds * 1000);
    sendProgress(1, 'Done', true);
    sendMessage({
      type: 'result',
      payload: {
        success: true,
        outputPath: config.outputPath,
        elapsedMs,
        realTimeFactor,
        renderDiagnostics: diagnostics,
        message: `Exported ${composition.width}x${composition.height} @ ${composition.fps}fps in ${(elapsedMs / 1000).toFixed(2)}s (${realTimeFactor.toFixed(2)}x realtime), encoder ${encoderLabel} (${accelerationLabel}), GL ${diagnostics.browserGl || 'unknown'}${diagnostics.fallbackUsed ? `, fallback (${diagnostics.fallbackReason || 'software'})` : ''}${muxedAudioMode ? `, audio ${muxedAudioMode}` : ''}`,
      },
    });
  } finally {
    if (activeCancel === cancel) {
      activeCancel = null;
    }
    await mediaServer.close();
  }
};

process.on('message', (message) => {
  if (!message) {
    return;
  }

  if (message.type === 'cancel') {
    cancelRequested = true;
    activeCancel?.();
    return;
  }

  if (message.type !== 'render' || !message.payload) {
    return;
  }

  cancelRequested = false;
  runRender(message.payload).catch((error) => {
    const errorMessage = error && error.message ? error.message : 'Unknown export error';
    const stack = error && error.stack ? error.stack : '';
    console.error('Export error:', errorMessage, stack);
    
    sendMessage({
      type: 'error',
      payload: {
        message: cancelRequested ? 'Export cancelled' : errorMessage,
        cancelled: cancelRequested,
      },
    });
  });
});
