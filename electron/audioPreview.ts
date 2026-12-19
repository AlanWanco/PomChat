import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { decodeAudioWaveform, type DecodedAudioWaveform } from './audioWaveform';

const run = promisify(execFile);

async function fileKey(source: string) {
  const info = await stat(source);
  return createHash('sha256').update(JSON.stringify([source, info.size, info.mtimeMs, info.ctimeMs])).digest('hex');
}

// Share both queued and running work. Switching tracks must not spawn unbounded FFmpeg processes.
function limitedJobs<T>(limit: number) {
  const pending = new Map<string, Promise<T>>();
  const waiting: Array<() => void> = [];
  let active = 0;
  return (key: string, job: () => Promise<T>) => {
    const existing = pending.get(key);
    if (existing) return existing;
    const task = new Promise<void>((resolve) => {
      if (active < limit) {
        active++;
        resolve();
      } else {
        waiting.push(resolve);
      }
    }).then(job).finally(() => {
      pending.delete(key);
      const next = waiting.shift();
      if (next) next();
      else active--;
    });
    pending.set(key, task);
    return task;
  };
}

export function createAudioPreview(cacheDir: string, ffmpeg: () => string, decode = decodeAudioWaveform) {
  const decoded = new Map<string, DecodedAudioWaveform>();
  const decodeJob = limitedJobs<DecodedAudioWaveform>(2);
  const remuxJob = limitedJobs<Buffer>(2);

  async function getDecodedAudioWaveform(source: string) {
    const key = await fileKey(source);
    const hit = decoded.get(key);
    if (hit) return hit;
    return decodeJob(key, async () => {
      const result = await decode(ffmpeg(), source);
      if (await fileKey(source) !== key) throw new Error('Audio changed during decoding');
      decoded.set(key, result);
      if (decoded.size > 4) decoded.delete(decoded.keys().next().value!);
      return result;
    });
  }

  async function remux(source: string, key: string) {
    await mkdir(cacheDir, { recursive: true });
    const output = path.join(cacheDir, key + '.m4a');
    try {
      const info = await stat(output);
      if (info.isFile() && info.size > 0) return await readFile(output);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') await rm(output, { force: true });
    }
    const temp = output + '.' + randomUUID() + '.tmp';
    try {
      // Remotion ships the mp4 muxer but may omit the .m4a (ipod) alias.
      await run(ffmpeg(), [
        '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
        '-i', source, '-vn', '-map', '0:a:0', '-c:a', 'copy',
        '-movflags', '+faststart', '-f', 'mp4', temp,
      ], { windowsHide: true, timeout: 120_000 });
      if (await fileKey(source) !== key) throw new Error('Audio changed during remux');
      const buffer = await readFile(temp);
      if (!buffer.length) throw new Error('Empty audio preview');
      await rename(temp, output);
      return buffer;
    } finally {
      await rm(temp, { force: true }).catch((error) => console.warn('[Audio] Cleanup failed', error));
    }
  }

  async function readAudioFile(source: string) {
    if (/\.(aac|adts)$/i.test(source)) {
      try {
        const key = await fileKey(source);
        const bytes = await remuxJob(key, () => remux(source, key));
        return { bytes, mimeType: 'audio/mp4' };
      } catch (error) {
        console.warn('[Audio] Using original audio after preview failure', error);
      }
    }
    return { bytes: await readFile(source), mimeType: null };
  }

  return { readAudioFile, getDecodedAudioWaveform };
}
