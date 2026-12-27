import assert from 'node:assert'
import { whiteBalancePixels } from '../src/editor/image-ops/white-balance'

// An already-neutral (grey) image is unchanged.',
{
  const src = new Uint8ClampedArray([120, 120, 120, 255, 80, 80, 80, 255])
  assert.deepStrictEqual(Array.from(whiteBalancePixels(src)!), Array.from(src), 'neutral unchanged')
}
// A red-biased pixel (200,100,100) neutralises to grey (133,133,133).',
{
  const out = whiteBalancePixels(new Uint8ClampedArray([200, 100, 100, 255]))!
  assert.deepStrictEqual(Array.from(out), [133, 133, 133, 255], 'red bias neutralised')
}
// Alpha is preserved.',
{
  const out = whiteBalancePixels(new Uint8ClampedArray([200, 100, 100, 128]))!
  assert.strictEqual(out[3], 128, 'alpha preserved')
}
// Guards: empty, bad length.',
assert.strictEqual(whiteBalancePixels(new Uint8ClampedArray()), null, 'empty')
assert.strictEqual(whiteBalancePixels(new Uint8ClampedArray([1, 2, 3])), null, 'bad length')
console.log('white balance: neutral passthrough, red-bias neutralisation, alpha and guards verified.')
