const fs = require('node:fs');
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const { createInterface } = require('node:readline');

// Unknown formats and remote sources are not assumed to be still. APNG has an
// acTL chunk before the first IDAT. Inspect headers only, never the full image.
function isStillImage(file) {
  if (!file || !/\.(jpe?g|png)$/i.test(file)) return false;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const header = Buffer.allocUnsafe(8);
    if (fs.readSync(fd, header, 0, 8, 0) !== 8) return false;
    if (header.readUIntBE(0, 3) === 0xffd8ff) return true;
    if (header.toString('hex') !== '89504e470d0a1a0a') return false;
    let offset = 8;
    while (fs.readSync(fd, header, 0, 8, offset) === 8) {
      const type = header.toString('ascii', 4);
      if (type === 'IDAT') return true;
      if (type === 'acTL') return false;
      offset += header.readUInt32BE(0) + 12;
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function planFrames(config, { fps, durationInFrames: count }, resolvePath) {
  const { background, chatLayout, exportRange, speakers } = config;
  const stills = new Map();
  const dynamic = source => {
    if (!source) return false;
    if (!stills.has(source)) stills.set(source, isStillImage(resolvePath(source)));
    return !stills.get(source);
  };
  if (dynamic(background?.image)) return null;

  // Each marked frame starts a new run. Compare in composition time, including
  // the segment offset, so fractional starts and inclusive ends round identically.
  const marks = new Uint8Array(count);
  marks[0] = 1;
  function first(time, strict = false) {
    let i = Math.max(0, Math.min(count, Math.floor((time - exportRange.start) * fps)));
    while (i < count) {
      const t = exportRange.start + i / fps;
      if (strict ? t > time : t >= time) break;
      i++;
    }
    return i;
  }
  function motion(start, end) {
    marks.fill(1, first(start), first(end) + 1);
  }
  for (const item of config.content || []) {
    const speaker = speakers[item.speaker];
    if (!speaker || item.visible === false) continue;
    if (dynamic(speaker.avatar)) return null;
    // Only accept simple links understood by the worker's URL remapper.
    if (item.text?.includes('![')) {
      const rest = item.text.replace(/!\[[^\]]*\]\(([^()]+)\)/g, (link, src) => dynamic(src.trim()) ? link : '');
      if (rest.includes('![')) return null;
    }
    const annotation = speaker.type === 'annotation';
    const style = (annotation && speaker.style?.animationStyle) || chatLayout?.animationStyle || 'rise';
    const duration = style === 'none' ? 0 : Math.max(0, chatLayout?.animationDuration ?? 0.2);
    const appearance = Math.max(0, item.start - duration);
    motion(appearance, item.start);
    if (item.clearBubblesBefore) {
      // Match getActiveBubbleItems, including its floating point tolerance.
      const clear = first(appearance - 0.5 - 1e-9);
      marks[clear] = 1;
      if (clear > 0) marks[clear - 1] = 1;
    }
    if (annotation) {
      motion(item.end, item.end + duration);
      marks[first(item.end + duration, true)] = 1;
    }
  }
  for (const slide of background?.slides || []) {
    if (slide.visible === false) continue;
    const duration = slide.animationStyle === 'none' ? 0 : Math.max(0, slide.animationDuration ?? 0.24);
    const start = Math.max(0, slide.start - duration - (duration ? 0 : 1 / fps));
    const end = slide.end + duration;
    if (slide.type === 'audio-viz' || (slide.type !== 'text' && dynamic(slide.image))) {
      marks.fill(1, first(start), first(end, true));
    } else {
      motion(start, start + duration);
      if (duration) motion(slide.end, end);
    }
    marks[first(end, true)] = 1;
  }
  // Mostly dynamic exports are cheaper to stream directly through renderMedia
  // than to stage nearly the whole movie as individual JPEG files.
  const frames = [];
  for (let i = 0; i < count; i++) {
    if (marks[i]) frames.push(i);
    if (frames.length > count * 0.8) return null;
  }
  return frames;
}

// Mark BOTH ends of every hold. With only the start FFmpeg's CFR conversion
// can show the next picture one frame early. Round absolute times, not deltas,
// so e.g. 30fps never accumulates microsecond errors across a long export.
function frameManifest(frames, total, fps) {
  const lines = ['ffconcat version 1.0'];
  let previousUs = 0;
  function append(source, frame) {
    const us = Math.round(frame * 1e6 / fps);
    if (frame) lines.push(`duration ${((us - previousUs) / 1e6).toFixed(6)}`);
    lines.push(`file ${source}.jpg`, `option framerate ${fps}`);
    previousUs = us;
  }
  for (let i = 0; i < frames.length; i++) {
    const first = frames[i];
    const last = (frames[i + 1] ?? total) - 1;
    append(first, first);
    if (last > first) append(first, last);
  }
  return lines.join('\n') + '\n';
}

async function renderSparse({ renderFrames, options, frames, binary, encoder, quality, output, onProgress }) {
  const { fps, durationInFrames } = options.composition;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pomchat-frames-'));
  try {
    const started = Date.now();
    await renderFrames({
      ...options, frames, muted: true, outputDir: null,
      onFrameBuffer: (buffer, frame) => fs.promises.writeFile(path.join(dir, `${frame}.jpg`), buffer),
      onFrameUpdate: captured => onProgress(0, captured),
    });
    const capturedAt = Date.now();
    const manifest = path.join(dir, 'frames.ffconcat');
    fs.writeFileSync(manifest, frameManifest(frames, durationInFrames, fps));
    await new Promise((resolve, reject) => {
      const child = spawn(binary, [
        '-hide_banner', '-loglevel', 'error', '-y', '-progress', 'pipe:1',
        '-f', 'concat', '-safe', '0', '-i', manifest,
        '-r', String(fps), '-fps_mode', 'cfr', '-frames:v', String(durationInFrames),
        '-c:v', encoder, '-pix_fmt', 'yuv420p', '-video_track_timescale', '90000',
        ...(quality.videoBitrate ? ['-b:v', quality.videoBitrate, '-bf', '0']
          : ['-preset', quality.x264Preset, '-crf', String(quality.crf)]),
        output,
      ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let stderr = '';
      child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4096); });
      let written = 0;
      createInterface({ input: child.stdout }).on('line', line => {
        if (!line.startsWith('frame=')) return;
        written = Number(line.slice(6));
        onProgress(written, frames.length);
      });
      child.once('error', reject);
      child.once('close', code => {
        if (code !== 0) reject(new Error(`${encoder} exited with ${code}: ${stderr}`));
        else if (written !== durationInFrames) reject(new Error(`Expected ${durationInFrames} frames, encoded ${written}`));
        else resolve();
      });
      options.cancelSignal(() => child.kill());
    });
    return { captureMs: capturedAt - started, encodeMs: Date.now() - capturedAt };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { planFrames, renderSparse };
