import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { openBrowser } from '@remotion/renderer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = mkdtempSync(path.join(tmpdir(), 'pomchat-waveform-test-'));
let browser;
let server;
try {
  const audioWaveformBundle = path.join(temporary, 'audioWaveform.cjs');
  await build({
    entryPoints: [path.join(root, 'electron/audioWaveform.ts')],
    outfile: audioWaveformBundle,
    bundle: true,
    platform: 'node',
    format: 'cjs',
  });
  const { parsePcm16WavSamples, decodeAudioWaveform } = createRequire(import.meta.url)(audioWaveformBundle);

  const pcm = Buffer.alloc(10);
  [-32768, -16384, 0, 16384, 32767].forEach((sample, index) => pcm.writeInt16LE(sample, index * 2));
  const format = Buffer.alloc(16);
  format.writeUInt16LE(1, 0);
  format.writeUInt16LE(1, 2);
  format.writeUInt32LE(1024, 4);
  format.writeUInt32LE(2048, 8);
  format.writeUInt16LE(2, 12);
  format.writeUInt16LE(16, 14);
  const fmtChunk = Buffer.concat([Buffer.from('fmt '), Buffer.from([16, 0, 0, 0]), format]);
  const listChunk = Buffer.concat([Buffer.from('LIST'), Buffer.from([1, 0, 0, 0]), Buffer.from([0x41, 0])]);
  const dataChunk = Buffer.concat([Buffer.from('data'), Buffer.from([0xff, 0xff, 0xff, 0xff]), pcm]);
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0xff, 0xff, 0xff, 0xff]), Buffer.from('WAVE'), fmtChunk, listChunk, dataChunk]);
  const samples = parsePcm16WavSamples(new Uint8Array(wav.buffer, wav.byteOffset, wav.byteLength));
  assert.equal(samples.length, 5);
  assert.deepEqual([...samples], [-1, -0.5, 0, 0.5, 32767 / 32768]);
  assert.throws(() => parsePcm16WavSamples(new Uint8Array([1, 2, 3])), /invalid WAV/i);
  console.log('PASS PCM WAV parser: sentinel chunk sizes, padded chunks and signed 16-bit samples');

  const audioFile = process.argv[2];
  if (audioFile) {
    const decoded = await decodeAudioWaveform(process.env.POMCHAT_FFMPEG_PATH || 'ffmpeg', audioFile);
    assert(decoded.samples.length > 0, 'FFmpeg must return waveform samples');
    assert(decoded.samples.some((sample) => Math.abs(sample) > 0.01), 'Waveform samples must preserve signal amplitude');
    assert(decoded.durationSeconds > 0, 'FFmpeg decode must return the exact duration');
    console.log(`PASS FFmpeg waveform decode: ${decoded.samples.length} samples (${decoded.durationSeconds.toFixed(3)}s)`);
  }

  const uiBundle = path.join(temporary, 'waveform-fallback.js');
  await build({
    entryPoints: [path.join(root, 'scripts/fixtures/waveform-fallback.tsx')],
    outfile: uiBundle,
    bundle: true,
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    nodePaths: [path.join(root, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"development"' },
  });

  server = createServer((request, response) => {
    if (request.url === '/test.js') {
      response.setHeader('Content-Type', 'text/javascript');
      response.end(readFileSync(uiBundle));
      return;
    }
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end('<!doctype html><meta charset="utf-8"><div id="root"></div><script src="/test.js"></script>');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  browser = await openBrowser('chrome', {
    browserExecutable: process.env.POMCHAT_CHROME_PATH,
    chromeMode: process.env.POMCHAT_CHROME_PATH ? 'chrome-for-testing' : 'headless-shell',
    chromiumOptions: { headless: true },
    logLevel: 'error',
  });
  const pageErrors = [];
  const page = await browser.newPage({
    context: { sourceMap: () => null, sourceMapUrl: () => null },
    logLevel: 'error',
    indent: false,
    pageIndex: 0,
    onLog: () => {},
  });
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  await page.goto({ url: `http://127.0.0.1:${server.address().port}`, timeout: 30000 });
  const fallbackResult = await page.evaluate(() => window.PomChatWaveformFallbackTest.run());
  assert.equal(fallbackResult.decodeFailures, 1, 'Test must simulate the Electron decoder failure');
  assert.equal(fallbackResult.fallbackCalls, 1, 'FFmpeg fallback must be requested once');
  assert.equal(fallbackResult.visible, true, 'Waveform must become visible after fallback');
  assert(fallbackResult.canvasCount > 0, 'Fallback must render waveform canvases');
  for (const estimate of [2910.11, 3090.11]) {
    const raw = await page.evaluate((duration) => window.PomChatWaveformFallbackTest.run(duration), estimate);
    assert.equal(raw.fallbackCalls, 1);
    assert.equal(raw.decodeFailures, 0);
    assert.equal(raw.visible, true);
    assert.equal(raw.waveDuration, 3000.11);
  }
  for (const tail of ['subtitle', 'export']) {
    const result = await page.evaluate((type) => window.PomChatWaveformFallbackTest.run(undefined, type), tail);
    assert.equal(result.fallbackCalls, 0);
    assert.equal(result.waveDuration, 60);
    assert.equal(result.trackWidth, result.viewport);
    assert(Math.abs(result.waveWidth - result.viewport * 60 / 75) <= 1, JSON.stringify(result));
    assert.equal(result.movedSlide, 69);
    assert.equal(result.movedEnd, 72);
    assert(Math.abs(result.zoomedScroll - result.viewport * 0.2) <= 1, JSON.stringify(result));
    assert(Math.abs(result.zoomedWaveWidth - result.viewport * 0.96) <= 1, JSON.stringify(result));
    console.log(`PASS 60s WAV with 75s ${tail} timeline: waveform scale, slide and range drag`);
  }
  // Some headless-shell builds lack AAC support. Run the playback check
  // with a codec-capable browser and the packaged FFmpeg.
  if (process.env.POMCHAT_FFMPEG_PATH && process.env.POMCHAT_CHROME_PATH) {
    const bundle = path.join(temporary, 'preview.cjs');
    await build({ entryPoints: [path.join(root, 'electron/audioPreview.ts')], outfile: bundle, bundle: true, platform: 'node' });
    const { createAudioPreview } = createRequire(import.meta.url)(bundle);
    const preview = createAudioPreview(temporary, () => process.env.POMCHAT_FFMPEG_PATH);
    const source = path.join(temporary, 'long.aac');
    writeFileSync(source, Buffer.from('fff14c40017ffc01182007'.repeat(140630), 'hex'));
    const file = await preview.readAudioFile(source);
    assert.equal(file.mimeType, 'audio/mp4');
    const data = file.bytes.toString('base64');
    const result = await page.evaluate(async (base64) => {
      const audio = new Audio();
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mp4' }));
      try {
        await new Promise((resolve, reject) => {
          audio.onerror = () => reject(new Error('Cannot open remuxed AAC'));
          audio.onloadedmetadata = () => { audio.currentTime = 2990; };
          audio.onseeked = () => resolve();
          audio.src = url;
        });
        return [audio.duration, audio.seekable.end(audio.seekable.length - 1), audio.currentTime];
      } finally {
        URL.revokeObjectURL(url);
      }
    }, data);
    assert(Math.abs(result[0] - 3000.11) < 0.05 && result[1] >= 2990 && Math.abs(result[2] - 2990) < 0.05);
    console.log('PASS long AAC duration, seekable end and seek to 2990s', result);
  }
  assert.deepEqual(pageErrors, []);
  console.log('PASS PlayerControls: Web Audio decode failure falls back to supplied PCM peaks');
} finally {
  if (browser) await browser.close({ silent: true });
  if (server) await new Promise((resolve) => server.close(resolve));
  rmSync(temporary, { recursive: true, force: true });
}
