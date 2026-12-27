// Headless validation of the pure scalar-field helpers in
// src/editor/image-ops/blur.ts: bilinearSample (edge-clamped bilinear of a
// scalar field), resampleMask (center-aligned bilinear mask resample),
// maskToFloat (Uint8 -> float 0..1), and sobel (Sobel gradients). All pure and
// deterministic. Complements validate-box-resample-mask.ts (seam-carve).
import assert from 'node:assert/strict'
import { bilinearSample, resampleMask, maskToFloat, sobel } from '../src/editor/image-ops/blur'

function near(a: number, b: number, eps = 1e-6): boolean { return Math.abs(a - b) < eps }

// bilinearSample: a 4x1 horizontal gradient [0,10,20,30]. Midpoints interpolate;
// the right edge clamps; out-of-range coordinates clamp to the border.
{
  const g = new Float32Array([0, 10, 20, 30])
  assert.ok(near(bilinearSample(g, 4, 1, 0.5, 0), 5), 'midpoint 0.5 of [0,10] is 5')
  assert.ok(near(bilinearSample(g, 4, 1, 1.5, 0), 15), 'midpoint 1.5 of [10,20] is 15')
  assert.ok(near(bilinearSample(g, 4, 1, 2.5, 0), 25), 'midpoint 2.5 of [20,30] is 25')
  assert.ok(near(bilinearSample(g, 4, 1, 3.5, 0), 30), 'the right edge clamps to the last sample')
  assert.ok(near(bilinearSample(g, 4, 1, -1, 0), 0), 'a negative x clamps to the first sample')
  assert.ok(near(bilinearSample(g, 4, 1, 10, 0), 30), 'an over-range x clamps to the last sample')
}

// resampleMask: identity (same dims), uniform upscale, and a clean downscale.
{
  const src = new Uint8ClampedArray([10, 20, 30, 40])
  const id = resampleMask(src, 2, 2, 2, 2)
  assert.ok([...id].every((v, i) => v === src[i]), 'an identity resample is unchanged')
  const up = resampleMask(new Uint8ClampedArray([128]), 1, 1, 4, 4)
  assert.ok([...up].every(v => v === 128), 'a 1x1 source upscales to a uniform 4x4')
  const down = resampleMask(new Uint8ClampedArray([0, 100, 200, 100]), 4, 1, 2, 1)
  assert.strictEqual(down[0], 50, 'downscale midpoint of [0,100] is 50')
  assert.strictEqual(down[1], 150, 'downscale midpoint of [100,200] is 150')
}

// maskToFloat: Uint8 0..255 maps to float 0..1.
{
  const f = maskToFloat(new Uint8ClampedArray([0, 128, 255]))
  assert.ok(near(f[0], 0) && near(f[2], 1), 'mask ends map to 0 and 1')
  assert.ok(near(f[1], 128 / 255, 1e-6), 'mask 128 maps to 128/255')
}

// sobel: a uniform field has zero gradients; a vertical edge yields gx at the
// centre with gy zero (Sobel kernel on a 3x3 left-column-0 / rest-100 field).
{
  const flat = new Float32Array(9).fill(50)
  const sf = sobel(flat, 3, 3)
  assert.ok([...sf.gx].every(v => v === 0) && [...sf.gy].every(v => v === 0), 'a uniform field has zero gradients')
  const edge = new Float32Array([0, 100, 100, 0, 100, 100, 0, 100, 100])
  const se = sobel(edge, 3, 3)
  assert.strictEqual(se.gx[1 * 3 + 1], 400, 'the vertical edge centre has gx 400')
  assert.strictEqual(se.gy[1 * 3 + 1], 0, 'the vertical edge centre has gy 0')
}

// bilinearSample interpolates on BOTH axes over a 2D field (earlier cases were a 4x1 strip).
{
  const f = new Float32Array([0, 10, 20, 30])
  assert.ok(near(bilinearSample(f, 2, 2, 0.5, 0.5), 15), 'the centre of a 2x2 field is its average')
  assert.ok(near(bilinearSample(f, 2, 2, 0, -1), 0), 'a negative y clamps to the first row')
  assert.ok(near(bilinearSample(f, 2, 2, 0, 10), 20), 'an over-range y clamps to the last row')
}

// sobel: a horizontal edge yields gy at the centre with gx zero (the transpose of the vertical-edge case).
{
  const edge = new Float32Array([0, 0, 0, 100, 100, 100, 100, 100, 100])
  const s = sobel(edge, 3, 3)
  assert.strictEqual(s.gy[1 * 3 + 1], 400, 'the horizontal edge centre has gy 400')
  assert.strictEqual(s.gx[1 * 3 + 1], 0, 'the horizontal edge centre has gx 0')
}

// sobel corner clamp: a left-column vertical edge sampled at the (0,0) corner
// exercises the xl/ym edge clamps (the earlier cases sampled the centre).
{
  const vedge = new Float32Array([0, 100, 100, 0, 100, 100, 0, 100, 100])
  const s = sobel(vedge, 3, 3)
  assert.strictEqual(s.gx[0], 400, 'the clamped corner keeps the full vertical-edge gx')
  assert.strictEqual(s.gy[0], 0, 'the clamped corner has zero gy')
}

// bilinearSample on a 1x1 field has no neighbours, so it returns the single sample.
assert.ok(near(bilinearSample(new Float32Array([42]), 1, 1, 0.5, 0.5), 42), 'a 1x1 field samples its only value')

console.log('blur fields: bilinearSample clamping/interp, resampleMask identity/upscale/downscale, maskToFloat, and sobel gradients verified.')
