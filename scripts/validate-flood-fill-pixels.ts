import assert from 'node:assert'
import { floodFillPixels } from '../src/editor/image-ops/flood-fill'

// A uniform red 3x2 fills entirely from the centre.',
{
  const buf = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255])
  const { pixels, filled } = floodFillPixels(buf, 2, 2, 0, 0, [0, 0, 255, 255], 32)!
  assert.strictEqual(filled, 4, 'all four filled')
  assert.deepStrictEqual(Array.from(pixels), [0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255], 'all blue')
}
// A red row over a green row: only the red region fills.',
{
  const buf = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255])
  const { pixels, filled } = floodFillPixels(buf, 2, 2, 0, 0, [0, 0, 255, 255], 32)!
  assert.strictEqual(filled, 2, 'only the red region')
  assert.deepStrictEqual(Array.from(pixels.slice(8, 12)), [0, 255, 0, 255], 'green untouched')
}
// Guards: out-of-range seed and short buffer.',
assert.strictEqual(floodFillPixels(new Uint8ClampedArray(16), 2, 2, 5, 0, [0, 0, 0, 255]), null, 'out of range')
assert.strictEqual(floodFillPixels(new Uint8ClampedArray(4), 2, 2, 0, 0, [0, 0, 0, 255]), null, 'short buffer')
console.log('flood fill pixels: uniform region, region boundary, out-of-range and short-buffer guards verified.')
