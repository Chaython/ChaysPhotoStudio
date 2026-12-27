import assert from 'node:assert'
import { cropPixels } from '../src/editor/image-ops/crop'

// A 3x3 buffer with R = y*3+x; crop the bottom-right 2x2 at (1,1).',
{
  const buf = new Uint8ClampedArray(36)
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
    const i = (y * 3 + x) * 4
    buf[i] = y * 3 + x; buf[i + 3] = 255
  }
  const out = cropPixels(buf, 3, 3, 1, 1, 2, 2)!
  assert.strictEqual(out.length, 16, '2x2x4 output')
  assert.deepStrictEqual(Array.from(out.filter((_, i) => i % 4 === 0)), [4, 5, 7, 8], 'bottom-right region')
}
// A full-size crop reproduces the source.',
{
  const buf = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepStrictEqual(Array.from(cropPixels(buf, 2, 1, 0, 0, 2, 1)!), Array.from(buf), 'full crop')
}
// Guards: out-of-bounds, non-positive dims, short buffer.',
assert.strictEqual(cropPixels(new Uint8ClampedArray(36), 3, 3, 2, 2, 2, 2), null, 'out of bounds')
assert.strictEqual(cropPixels(new Uint8ClampedArray(36), 3, 3, 0, 0, 0, 2), null, 'zero width')
assert.strictEqual(cropPixels(new Uint8ClampedArray(4), 2, 2, 0, 0, 1, 1), null, 'short buffer')
console.log('pixel crop: sub-rectangle extraction, full crop, bounds/dim/length guards verified.')
