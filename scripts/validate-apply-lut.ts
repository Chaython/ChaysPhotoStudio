// Headless validation of applyLUT / listLuts / getLut (src/editor/image-ops/lut.ts)
// — the registered-LUT application path (strength-blended trilinear lookup) and
// the registry accessors. A custom all-white LUT makes the blend arithmetic
// exact. Uses FloatPixelImage (DOM-free). Complements validate-lut-formats.ts.
import assert from 'node:assert/strict'
import { applyLUT, getLut, listLuts } from '../src/editor/image-ops/lut'
import { registerCustomLut } from '../src/editor/image-ops/lut-core'
import type { FloatPixelImage } from '../src/editor/image-ops/pixel-data'

function fimg(px: number[]): FloatPixelImage {
  return { width: 1, height: 1, data: new Float32Array(px), precision: 'float32', dynamicRange: 'sdr' }
}
function rgb(img: FloatPixelImage): number[] {
  return [img.data[0], img.data[1], img.data[2]]
}
function near(a: number[], b: number[]): boolean {
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-6)
}

// Register a size-2 all-white LUT (every node is 1.0) so sampling always yields
// white and the strength blend is exact arithmetic.
const white = registerCustomLut(new Float32Array(24).fill(1), 2, 'ApplyWhite', 'test')
assert.strictEqual(getLut(white.id)?.id, white.id, 'getLut resolves a registered custom LUT')
assert.strictEqual(getLut('definitely-not-a-lut'), undefined, 'getLut returns undefined for an unknown id')

// strength 100 maps every pixel to the LUT output (white).
{
  const img = fimg([100, 100, 100, 255])
  applyLUT(img, white.id, 100)
  assert.ok(near(rgb(img), [255, 255, 255]), 'strength 100 applies the LUT fully')
}

// strength 0 is a no-op (early return before any blending).
{
  const img = fimg([100, 100, 100, 255])
  applyLUT(img, white.id, 0)
  assert.ok(near(rgb(img), [100, 100, 100]), 'strength 0 leaves the image unchanged')
}

// strength 50 blends halfway: 100 + (255 - 100) * 0.5 = 177.5.
{
  const img = fimg([100, 100, 100, 255])
  applyLUT(img, white.id, 50)
  assert.ok(near(rgb(img), [177.5, 177.5, 177.5]), 'strength 50 blends halfway to the LUT output')
}

// An unknown LUT id is a no-op (getLut undefined -> early return).
{
  const img = fimg([100, 100, 100, 255])
  applyLUT(img, 'definitely-not-a-lut', 100)
  assert.ok(near(rgb(img), [100, 100, 100]), 'an unknown LUT id leaves the image unchanged')
}

// listLuts bakes built-ins on demand and includes the registered custom LUT.
{
  const luts = listLuts()
  assert.ok(luts.length > 0, 'listLuts returns entries')
  assert.ok(luts.some(l => l.builtin), 'built-ins are present and baked on demand')
  assert.ok(luts.some(l => l.id === white.id), 'the registered custom LUT is listed')
}

// strength is clamped to 0..100 before blending: above 100 applies fully,
// below 0 is a no-op (the earlier cases only used 0/50/100).
{
  const img = fimg([100, 100, 100, 255])
  applyLUT(img, white.id, 150)
  assert.ok(near(rgb(img), [255, 255, 255]), 'a strength above 100 clamps to a full apply')
  const img2 = fimg([100, 100, 100, 255])
  applyLUT(img2, white.id, -50)
  assert.ok(near(rgb(img2), [100, 100, 100]), 'a strength below 0 clamps to a no-op')
}

console.log('applyLUT: strength 0/50/100 blending, unknown-id no-op, and listLuts/getLut registry accessors verified.')
