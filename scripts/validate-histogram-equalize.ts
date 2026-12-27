import assert from 'node:assert'
import { luminanceHistogram, equalizePixels } from '../src/editor/image-ops/histogram-equalize'

// Histogram counts the luminance of each grayscale pixel.',
{
  const buf = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
  const hist = luminanceHistogram(buf)!
  assert.strictEqual(hist[0], 1, 'black bin')
  assert.strictEqual(hist[255], 1, 'white bin')
}
// A grayscale gradient (0/85/170/255) equalizes through the CDF LUT.',
{
  const buf = new Uint8ClampedArray([0, 0, 0, 255, 85, 85, 85, 255, 170, 170, 170, 255, 255, 255, 255, 255])
  const out = equalizePixels(buf)!
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [64, 64, 64, 255], 'lum 0 -> 64')
  assert.deepStrictEqual(Array.from(out.slice(12, 16)), [255, 255, 255, 255], 'lum 255 -> 255')
}
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(luminanceHistogram(new Uint8ClampedArray()), null, 'empty')
assert.strictEqual(equalizePixels(new Uint8ClampedArray([1, 2, 3])), null, 'bad length')
console.log('histogram equalize: luminance counts, CDF-LUT gradient mapping and guards verified.')
