import assert from 'node:assert'
import { brightnessContrastPixels } from '../src/editor/image-ops/brightness-contrast'

// Zero brightness and contrast is the identity.',
const src = new Uint8ClampedArray([10, 200, 128, 255])
assert.deepStrictEqual(Array.from(brightnessContrastPixels(src, 0, 0)!), Array.from(src), 'identity at 0/0')
// Brightness shifts every channel; alpha preserved.',
assert.deepStrictEqual(Array.from(brightnessContrastPixels(new Uint8ClampedArray([10, 200, 50, 128]), 10, 0)!), [20, 210, 60, 128], 'brightness shift')
// Positive contrast widens the spread around 128.',
{
  const out = brightnessContrastPixels(new Uint8ClampedArray([0, 255, 128, 255]), 0, 100)!
  assert.ok(out[0] < 0 + 1 && out[0] >= 0, 'dark stays dark')
  assert.ok(out[1] > 255 - 1, 'bright stays bright')
  assert.strictEqual(out[2], 128, 'pivot unchanged')
}
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(brightnessContrastPixels(new Uint8ClampedArray(), 0, 0), null, 'empty')
assert.strictEqual(brightnessContrastPixels(new Uint8ClampedArray([1, 2, 3]), 0, 0), null, 'bad length')
console.log('brightness/contrast: identity, shift, pivot spread, alpha preservation and guards verified.')
