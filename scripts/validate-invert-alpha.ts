import assert from 'node:assert'
import { invertAlphaPixels } from '../src/editor/image-ops/invert-alpha'

// RGB must be preserved while alpha is inverted; empty and bad-length
// buffers return null.
{
  const src = new Uint8ClampedArray([10, 20, 30, 40, 50, 60, 70, 255])
  const out = invertAlphaPixels(src)!
  assert.deepStrictEqual(Array.from(out), [10, 20, 30, 215, 50, 60, 70, 0], 'alpha inverted RGB preserved')
  assert.strictEqual(invertAlphaPixels(new Uint8ClampedArray(0)), null, 'empty buffer')
  assert.strictEqual(invertAlphaPixels(new Uint8ClampedArray([1, 2, 3])), null, 'bad length')
}
console.log('invert alpha: RGB preserved, alpha inverted and guards verified.')
