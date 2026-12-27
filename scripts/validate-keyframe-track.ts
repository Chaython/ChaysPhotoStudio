// Headless validation of keyframe-track sampling in
// src/editor/engine/keyframe-track.ts — parity line 210 follow-through.
import assert from "node:assert/strict"
import { sampleKeyframeTrack } from "../src/editor/engine/keyframe-track"

// --- linear track with endpoint clamping ---
{
  const track = [{ time: 0, value: 0 }, { time: 10, value: 100 }]
  assert.strictEqual(sampleKeyframeTrack(track, 0), 0)
  assert.strictEqual(sampleKeyframeTrack(track, 5), 50)
  assert.strictEqual(sampleKeyframeTrack(track, 10), 100)
  assert.strictEqual(sampleKeyframeTrack(track, -5), 0, "clamp low")
  assert.strictEqual(sampleKeyframeTrack(track, 15), 100, "clamp high")
}

// --- easing applied to the local parameter ---
{
  const track = [{ time: 0, value: 0 }, { time: 1, value: 100 }]
  const easeInQuad = (t: number) => t * t
  assert.strictEqual(sampleKeyframeTrack(track, 0.5, easeInQuad), 25)
  assert.strictEqual(sampleKeyframeTrack(track, 0.5), 50, "linear default")
}

// --- multi-keyframe ---
{
  const track = [{ time: 0, value: 0 }, { time: 5, value: 50 }, { time: 10, value: 0 }]
  assert.strictEqual(sampleKeyframeTrack(track, 2.5), 25)
  assert.strictEqual(sampleKeyframeTrack(track, 7.5), 25)
  assert.strictEqual(sampleKeyframeTrack(track, 5), 50)
}

// --- unsorted input is normalised ---
{
  const track = [{ time: 10, value: 100 }, { time: 0, value: 0 }]
  assert.strictEqual(sampleKeyframeTrack(track, 5), 50)
}

// --- guards ---
{
  assert.strictEqual(sampleKeyframeTrack([{ time: 5, value: 42 }], 0), 42, "single keyframe")
  assert.strictEqual(sampleKeyframeTrack([], 1), null, "empty track")
  assert.strictEqual(sampleKeyframeTrack([{ time: 0, value: 0 }], NaN), null, "NaN time")
}

console.log("keyframe track: linear/easing/multi sampling, clamping and guards verified.")
