import assert from 'node:assert'
import { resizeBoxPixels } from '../src/editor/image-ops/resize-box'

// Identity dimensions reproduce the source.',
{
  const src = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepStrictEqual(Array.from(resizeBoxPixels(src, 2, 1, 2, 1)!), Array.from(src), 'identity')
}
// 2x2 -> 1x1 averages all four pixels: R 70, G 80, B 90, A 100.',
{
  const src = new Uint8ClampedArray([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160])
  assert.deepStrictEqual(Array.from(resizeBoxPixels(src, 2, 2, 1, 1)!), [70, 80, 90, 100], 'area average')
}
// 2x2 -> 4x4 upscale duplicates each source pixel into a 2x2 block.',
{
  const src = new Uint8ClampedArray([10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255, 40, 0, 0, 255])
  const out = resizeBoxPixels(src, 2, 2, 4, 4)!
  assert.strictEqual(out[0], 10, 'block tl')
  assert.strictEqual(out[(3 * 4 + 3) * 4], 40, 'block br')
}
// Guards: non-positive dims, short buffer.',
assert.strictEqual(resizeBoxPixels(new Uint8ClampedArray(16), 2, 2, 0, 2), null, 'zero width')
assert.strictEqual(resizeBoxPixels(new Uint8ClampedArray(4), 2, 2, 1, 1), null, 'short buffer')
console.log('resize box: identity, 2x2 area average, upscale duplication and guards verified.')
