// Headless validation of the pure animation helpers in
// src/editor/plugins/gimp-animation.ts (framesToTimeline, timelineToFrames,
// and the EASING math table). The canvas-dependent tween functions are
// skipped; these are pure. Mock AnimationFrames carry a dummy canvas.
import assert from 'node:assert/strict'
import { framesToTimeline, timelineToFrames, EASING, type AnimationFrame } from '../src/editor/plugins/gimp-animation'


const frame = (id: string, duration: number) => ({ id, name: id, canvas: undefined, duration, disposal: 'none', blend: 'normal', opacity: 1 }) as unknown as AnimationFrame


// framesToTimeline lays frames out sequentially; a zero duration falls back to
// 1000/fps. Times accumulate across frames.
{
  const tl = framesToTimeline([frame('a', 100), frame('b', 0), frame('c', 50)], 10)
  assert.deepStrictEqual(tl, [
    { frame: 0, time: 0, duration: 100 },
    { frame: 1, time: 100, duration: 100 },
    { frame: 2, time: 200, duration: 50 },
  ], 'timeline accumulates times, zero duration falls back to 1000/fps')
}

// timelineToFrames re-applies the timeline durations to the source frames.
{
  const src = [frame('a', 100), frame('b', 200), frame('c', 50)]
  const tl = framesToTimeline(src, 10)
  const back = timelineToFrames(tl, src)
  assert.deepStrictEqual(back.map(f => f.duration), [100, 200, 50], 'durations round-trip through the timeline')

  assert.deepStrictEqual(back.map(f => f.id), ['a', 'b', 'c'], 'frame identity preserved')
}

// EASING: each curve maps 0->0 and 1->1, and the midpoint matches the formula.
assert.strictEqual(EASING.linear(0.5), 0.5, 'linear midpoint')
assert.strictEqual(EASING.easeInQuad(0.5), 0.25, 'easeInQuad midpoint')
assert.strictEqual(EASING.easeOutQuad(0.5), 0.75, 'easeOutQuad midpoint')
assert.strictEqual(EASING.easeInOutQuad(0.5), 0.5, 'easeInOutQuad midpoint')
assert.strictEqual(EASING.easeInCubic(0.5), 0.125, 'easeInCubic midpoint')
assert.strictEqual(EASING.easeOutCubic(0.5), 0.875, 'easeOutCubic midpoint')
assert.strictEqual(EASING.easeInOutCubic(0.5), 0.5, 'easeInOutCubic midpoint')
assert.strictEqual(EASING.easeInQuad(0), 0, 'easeInQuad at 0')
assert.strictEqual(EASING.easeInQuad(1), 1, 'easeInQuad at 1')

console.log('animation: framesToTimeline sequential layout (zero-duration fallback), timelineToFrames round-trip, and EASING curve midpoints/endpoints verified.')