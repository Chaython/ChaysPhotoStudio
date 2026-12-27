import assert from 'node:assert'
import { bitReducePixels } from '../src/editor/image-ops/bit-reduce'

// 1-bit reduction thresholds RGB and preserves alpha; invalid buffers/bit
// depths return null.
{
  const src = new Uint8ClampedArray([100, 150, 200, 255])
  const out = bitReducePixels(src, 1)!
  assert.deepStrictEqual(Array.from(out), [0, 255, 255, 255], '1-bit reduction and alpha preserved')
  assert.strictEqual(bitReducePixels(new Uint8ClampedArray(0), 1), null, 'empty buffer')
  assert.strictEqual(bitReducePixels(new Uint8ClampedArray([1, 2, 3]), 1), null, 'bad length')
  assert.strictEqual(bitReducePixels(src, 0), null, 'too few bits')
  assert.strictEqual(bitReducePixels(src, 9), null, 'too many bits')
}
console.log('bit reduction: 1-bit threshold, alpha preservation and guards verified.')
