import assert from 'node:assert'
import { pixelatePixels } from '../src/editor/image-ops/pixelate'

// blockSize 1 reproduces the source.',
{
  const src = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepStrictEqual(Array.from(pixelatePixels(src, 2, 1, 1)!), Array.from(src), 'blockSize 1 identity')
}
// 2x2 with blockSize 2 averages all four pixels to (125,125,125,255).',
{
  const src = new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255, 200, 200, 200, 255])
  const out = pixelatePixels(src, 2, 2, 2)!
  assert.deepStrictEqual(Array.from(out), [125, 125, 125, 255, 125, 125, 125, 255, 125, 125, 125, 255, 125, 125, 125, 255], 'block average')
}
// Guards: zero block size, bad length.',
assert.strictEqual(pixelatePixels(new Uint8ClampedArray(16), 2, 2, 0), null, 'zero block size')
assert.strictEqual(pixelatePixels(new Uint8ClampedArray([1, 2, 3]), 1, 1, 1), null, 'bad length')
console.log('pixelate: blockSize-1 identity, block averaging and guards verified.')
