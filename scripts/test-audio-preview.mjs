import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const temp = mkdtempSync(path.join(tmpdir(), 'pomchat-aac-'));
try {
  const bundle = path.join(temp, 'preview.cjs');
  await build({ entryPoints: ['electron/audioPreview.ts'], outfile: bundle, bundle: true, platform: 'node', format: 'cjs' });
  const { createAudioPreview } = createRequire(import.meta.url)(bundle);
  const root = path.resolve('node_modules/@remotion');
  const binary = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const ffmpeg = process.env.POMCHAT_FFMPEG_PATH || readdirSync(root)
    .filter((name) => name.startsWith('compositor-'))
    .map((name) => path.join(root, name, binary)).find((file) => existsSync(file));
  assert(ffmpeg, 'Missing Remotion FFmpeg');

  // Each mono AAC-LC silence frame contains 1024 samples at 48 kHz.
  const source = path.join(temp, '音频.ADTS');
  const frames = (count) => Buffer.from('fff14c40017ffc01182007'.repeat(count), 'hex');
  writeFileSync(source, frames(750));
  const cache = path.join(temp, 'cache');
  let starts = 0;
  const preview = createAudioPreview(cache, () => { starts++; return ffmpeg; });
  const [probe, peaks] = await Promise.all([preview.getDecodedAudioWaveform(source), preview.getDecodedAudioWaveform(source)]);
  assert.equal(starts, 1);
  assert.equal(probe, peaks);
  assert.equal(probe.durationSeconds, 16);
  assert.equal(peaks.samples.length, 16 * 1024);

  const [a, b] = await Promise.all([preview.readAudioFile(source), preview.readAudioFile(source)]);
  assert.equal(starts, 2);
  assert.equal(a.mimeType, 'audio/mp4');
  assert.equal(a.bytes.toString('ascii', 4, 8), 'ftyp');
  assert.deepEqual(a, b);
  const output = path.join(cache, readdirSync(cache)[0]);
  assert.equal((await preview.getDecodedAudioWaveform(output)).durationSeconds, 16);
  writeFileSync(output, '');
  assert.deepEqual(await preview.readAudioFile(source), a);
  assert.equal(readdirSync(cache).length, 1);
  writeFileSync(source, frames(375));
  assert.equal((await preview.getDecodedAudioWaveform(source)).durationSeconds, 8);
  assert.equal((await preview.readAudioFile(source)).mimeType, 'audio/mp4');
  assert.equal(readdirSync(cache).length, 2);

  let active = 0;
  let peak = 0;
  const limited = createAudioPreview(cache, () => ffmpeg, async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 20));
    active--;
    return probe;
  });
  await Promise.all(Array.from({ length: 6 }, (_, index) => {
    const file = path.join(temp, index + '.aac');
    writeFileSync(file, frames(1));
    return limited.getDecodedAudioWaveform(file);
  }));
  assert(peak <= 2);

  const blocked = createAudioPreview(source, () => ffmpeg);
  const fallback = await blocked.readAudioFile(source);
  assert.equal(fallback.mimeType, null);
  assert.deepEqual(fallback.bytes, readFileSync(source));
  console.log('PASS bundled FFmpeg remux, sample duration, shared jobs, cache refresh and read fallback');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
