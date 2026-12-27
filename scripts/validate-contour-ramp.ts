// Headless validation of sampleContour in src/editor/engine/contour-ramp.ts —
// layer-effect contour ramps (parity line 184). Pure interpolation; no canvas.
import assert from 'node:assert/strict'
import { sampleContour } from '../src/editor/engine/contour-ramp'

// --- empty ramp yields 0 ---
{
  assert.strictEqual(sampleContour([], 0.5), 0, 'empty contour is 0')
}

// --- single point is its value for any t ---
{
  assert.strictEqual(sampleContour([{ pos: 0.5, value: 42 }], 0), 42, 'single-point low clamp')
  assert.strictEqual(sampleContour([{ pos: 0.5, value: 42 }], 1), 42, 'single-point high clamp')
}

// --- linear ramp interpolates ---
{
  const ramp = [{ pos: 0, value: 0 }, { pos: 1, value: 100 }]
  assert.strictEqual(sampleContour(ramp, 0), 0, 'start of linear ramp')
  assert.strictEqual(sampleContour(ramp, 0.5), 50, 'midpoint of linear ramp')
  assert.strictEqual(sampleContour(ramp, 1), 100, 'end of linear ramp')
}

// --- t clamps to the endpoints ---
{
  const ramp = [{ pos: 0, value: 0 }, { pos: 1, value: 100 }]
  assert.strictEqual(sampleContour(ramp, -1), 0, 't below 0 clamps to the first value')
  assert.strictEqual(sampleContour(ramp, 2), 100, 't above 1 clamps to the last value')
}

// --- unsorted input is sorted defensively ---
{
  const ramp = [{ pos: 1, value: 100 }, { pos: 0, value: 0 }]
  assert.strictEqual(sampleContour(ramp, 0.5), 50, 'unsorted ramp still interpolates')
}

// --- multi-segment tent ---
{
  const ramp = [{ pos: 0, value: 0 }, { pos: 0.5, value: 100 }, { pos: 1, value: 0 }]
  assert.strictEqual(sampleContour(ramp, 0.25), 50, 'rising half of the tent')
  assert.strictEqual(sampleContour(ramp, 0.75), 50, 'falling half of the tent')
}

console.log('contour ramp: empty, single-point, linear, clamping, unsorted and multi-segment verified.')
