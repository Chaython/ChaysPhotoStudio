import assert from 'node:assert'
import { quantizePixels } from '../src/editor/image-ops/color-quantize'

// white x3, black x2, gray x1 -> top-2 palette is [white, black].
{
  const px = Uint8ClampedArray.from([
    255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
    0, 0, 0, 255, 0, 0, 0, 255,
    128, 128, 128, 255,
  ])
  const q = quantizePixels(px, 2)!
  assert.strictEqual(q.colorCount, 2, 'two palette entries')
  assert.deepStrictEqual(Array.from(q.palette), [255, 255, 255, 0, 0, 0], 'white then black by count')
  assert.deepStrictEqual(Array.from(q.indices), [0, 0, 0, 1, 1, 0], 'gray nearest white')
}
// maxColors 1 collapses to a single entry; more than unique uses all unique.
{
  const px = Uint8ClampedArray.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255])
  assert.strictEqual(quantizePixels(px, 1)!.colorCount, 1, 'single entry')
  assert.strictEqual(quantizePixels(px, 10)!.colorCount, 3, 'capped at unique count')
}
// Guards: empty buffer, no opaque pixels, maxColors < 1.
assert.strictEqual(quantizePixels(new Uint8ClampedArray(0), 4), null, 'empty buffer')
assert.strictEqual(quantizePixels(Uint8ClampedArray.from([1, 2, 3, 0]), 4), null, 'no opaque pixels')
assert.strictEqual(quantizePixels(Uint8ClampedArray.from([1, 2, 3, 255]), 0), null, 'maxColors < 1')
console.log('color quantize: popularity palette, nearest mapping, count caps and guards verified.')
