import assert from 'node:assert/strict';
import { planFrames } from '../electron/static-frames.cjs';

const config = {
  exportRange: { start: 10 },
  speakers: { A: {}, N: { type: 'annotation' } },
  chatLayout: { animationDuration: 0.2 },
};
const plan = overrides => planFrames({ ...config, ...overrides }, { fps: 30, durationInFrames: 120 }, path => path);
const bubble = { start: 12, end: 13, text: 'hello', speaker: 'A' };
assert.deepEqual(plan({ content: [{ ...bubble, visible: false }] }), [0]);
assert.deepEqual(plan({ content: [{ ...bubble, start: 8 }] }), [0]);
const clear = plan({ content: [{ ...bubble, clearBubblesBefore: true }] });
assert.ok(clear.includes(39), 'clear half a second before entrance');
assert.deepEqual(clear.filter(i => i >= 40), [54, 55, 56, 57, 58, 59, 60]);
const note = plan({ content: [{ ...bubble, speaker: 'N' }] });
assert.deepEqual(note.slice(-8), [90, 91, 92, 93, 94, 95, 96, 97]);
const slide = { start: 11, end: 12, animationStyle: 'none' };
for (const media of [{ type: 'audio-viz' }, { image: 'movie.mp4' }, { image: 'animation.gif' }]) {
  const frames = plan({ background: { slides: [{ ...slide, ...media }] } });
  assert.deepEqual(frames, [0, ...Array.from({ length: 33 }, (_, i) => 29 + i)]);
}
assert.equal(plan({ background: { image: 'movie.mp4' } }), null);
assert.equal(plan({ content: [{ ...bubble, text: '![animation](clip.gif)' }] }), null);
assert.equal(plan({ background: { slides: [{ type: 'audio-viz', start: 0, end: 15 }] } }), null);
console.log('PASS static holds, segment offsets, clear, annotation fade, dynamic slides and fallback');
