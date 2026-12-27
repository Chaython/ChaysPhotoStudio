import assert from 'node:assert'
import { autoContrastPixels } from '../src/editor/image-ops/auto-contrast'

// A narrow R range (50..150) stretches to 0..255; flat G/B channels stay.',
{
  const buf = new Uint8ClampedArray([50, 0, 255, 255, 100, 0, 255, 255, 150, 0, 255, 255])
  const out = autoContrastPixels(buf)!
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 255, 255], 'R min -> 0')
  assert.deepStrictEqual(Array.from(out.slice(4, 8)), [128, 0, 255, 255], 'R mid -> 128')
  assert.deepStrictEqual(Array.from(out.slice(8, 12)), [255, 0, 255, 255], 'R max -> 255')
}
// A flat channel (min == max) is unchanged; alpha preserved.',
assert.deepStrictEqual(Array.from(autoContrastPixels(new Uint8ClampedArray([77, 77, 77, 100]))!), [77, 77, 77, 100], 'flat unchanged')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(autoContrastPixels(new Uint8ClampedArray()), null, 'empty')
assert.strictEqual(autoContrastPixels(new Uint8ClampedArray([1, 2, 3])), null, 'bad length')
console.log('auto contrast: R stretch to full range, flat-channel passthrough, alpha and guards verified.')
