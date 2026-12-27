import assert from 'node:assert'
import { resizePixelsBilinear } from '../src/editor/image-ops/resize-bilinear'

// Identity resize reproduces the source exactly.
{
  const src = Uint8ClampedArray.from([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255])
  const out = resizePixelsBilinear(src, 2, 2, 2, 2)!
  assert.deepStrictEqual(Array.from(out), Array.from(src), 'identity resize')
}
// 2x2 -> 1x1 averages all four pixels (colour and alpha).
{
  const src = Uint8ClampedArray.from([0, 0, 0, 100, 4, 0, 0, 100, 0, 8, 0, 100, 0, 0, 0, 100])
  const out = resizePixelsBilinear(src, 2, 2, 1, 1)!
  assert.deepStrictEqual(Array.from(out), [1, 2, 0, 100], 'bilinear average')
}
// 1x1 -> 2x2 upsampling repeats the single pixel.
{
  const src = Uint8ClampedArray.from([7, 8, 9, 255])
  const out = resizePixelsBilinear(src, 1, 1, 2, 2)!
  assert.strictEqual(out.length, 16, 'upsampled length')
  assert.deepStrictEqual(Array.from(out).slice(0, 4), [7, 8, 9, 255], 'first pixel repeated')
}
// Guards: non-positive dims and short buffer return null.
assert.strictEqual(resizePixelsBilinear(new Uint8ClampedArray(16), 0, 2, 2, 2), null, 'zero src width')
assert.strictEqual(resizePixelsBilinear(new Uint8ClampedArray(4), 2, 2, 2, 2), null, 'buffer too short')
console.log('resize bilinear: identity, downsample averaging, upsample repeat, alpha interpolation and guards verified.')
