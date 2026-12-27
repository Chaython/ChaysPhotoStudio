// Headless validation of the pure interpolation helpers in
// src/editor/image-ops/interp.ts: the monotone cubic (Fritsch-Carlson) curve LUT
// behind Photoshop-style Curves, the smoothstep ramps, and the seeded PRNG.
import assert from 'node:assert/strict'
import { buildCurveLUT, smoothstep01, smoothRamp, mulberry32 } from '../src/editor/image-ops/interp'

// Identity curve: two collinear points produce the straight line y = x.
{
  const lut = buildCurveLUT([{ x: 0, y: 0 }, { x: 255, y: 255 }])
  assert.ok(lut, 'identity curve builds a LUT')
  assert.strictEqual(lut![0], 0, 'identity LUT starts at 0')
  assert.strictEqual(lut![128], 128, 'identity LUT is linear through the midpoint')
  assert.strictEqual(lut![255], 255, 'identity LUT ends at 255')
}

// Degenerate input yields null (callers fall back to no adjustment).
assert.strictEqual(buildCurveLUT(null), null, 'null points yield null')
assert.strictEqual(buildCurveLUT([{ x: 0, y: 0 }]), null, 'a single point yields null')

// A monotone S-curve produces a monotone non-decreasing LUT (no overshoot).
{
  const lut = buildCurveLUT([{ x: 0, y: 0 }, { x: 85, y: 60 }, { x: 170, y: 200 }, { x: 255, y: 255 }])
  assert.ok(lut, 'S-curve builds a LUT')
  for (let i = 1; i < 256; i++) {
    assert.ok(lut![i] >= lut![i - 1], `monotone curve LUT is non-decreasing at ${i}`)
  }
}

// A flat section stays flat (Fritsch-Carlson zeroes the tangents around it).
{
  const lut = buildCurveLUT([{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 150, y: 100 }, { x: 255, y: 255 }])
  assert.ok(lut, 'flat-section curve builds a LUT')
  assert.strictEqual(lut![100], 100, 'flat section starts at the knot value')
  assert.strictEqual(lut![125], 100, 'flat section stays flat between knots')
  assert.strictEqual(lut![150], 100, 'flat section ends at the knot value')
}

// Endpoints clamp: values outside the first/last knot x take the endpoint y.
{
  const lut = buildCurveLUT([{ x: 0, y: 20 }, { x: 255, y: 20 }])
  assert.ok(lut, 'flat curve builds a LUT')
  assert.strictEqual(lut![0], 20, 'flat curve holds its level across the range')
  assert.strictEqual(lut![255], 20, 'flat curve holds its level at the end')
}

// smoothstep01 anchors.
assert.strictEqual(smoothstep01(0), 0, 'smoothstep01(0) = 0')
assert.strictEqual(smoothstep01(1), 1, 'smoothstep01(1) = 1')
assert.strictEqual(smoothstep01(0.5), 0.5, 'smoothstep01(0.5) = 0.5')

// smoothRamp clamps outside [a,b] and is 0.5 at the midpoint; b===a is a step.
assert.strictEqual(smoothRamp(5, 10, 20), 0, 'smoothRamp below a is 0')
assert.strictEqual(smoothRamp(25, 10, 20), 1, 'smoothRamp above b is 1')
assert.strictEqual(smoothRamp(15, 10, 20), 0.5, 'smoothRamp midpoint is 0.5')
assert.strictEqual(smoothRamp(5, 10, 10), 0, 'degenerate ramp below is 0')
assert.strictEqual(smoothRamp(15, 10, 10), 1, 'degenerate ramp at/above is 1')

// mulberry32 is deterministic for a given seed and stays in [0,1).
{
  const a = mulberry32(42)
  const b = mulberry32(42)
  const seqA = [a(), a(), a()]
  const seqB = [b(), b(), b()]
  assert.deepEqual(seqA, seqB, 'same seed reproduces the same sequence')
  for (const v of seqA) assert.ok(v >= 0 && v < 1, 'mulberry32 output is in [0,1)')
  const c = mulberry32(43)
  assert.notDeepEqual([c(), c(), c()], seqA, 'different seeds diverge')
}

// Duplicate x knots (within 0.5) collapse to the later point's y.
{
  const lut = buildCurveLUT([{ x: 0, y: 0 }, { x: 100, y: 200 }, { x: 100.3, y: 50 }, { x: 255, y: 255 }])
  assert.ok(lut, 'duplicate-x curve builds a LUT')
  assert.strictEqual(lut![100], 50, 'the later duplicate knot wins')
}

// Knot coordinates outside [0,255] are clamped before interpolation.
{
  const low = buildCurveLUT([{ x: -50, y: 10 }, { x: 255, y: 255 }])
  assert.ok(low, 'low-clamped curve builds a LUT')
  assert.strictEqual(low![0], 10, 'an x below 0 clamps to the first knot')
  const high = buildCurveLUT([{ x: 0, y: 0 }, { x: 300, y: 200 }])
  assert.ok(high, 'high-clamped curve builds a LUT')
  assert.strictEqual(high![255], 200, 'an x above 255 clamps to the last knot')
}

console.log('Interp: curve LUT identity/monotone/flat/clamp, smoothstep ramps, and seeded PRNG determinism all verified.')
