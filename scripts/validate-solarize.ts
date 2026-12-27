import assert from 'node:assert'
import { solarizePixels } from '../src/editor/image-ops/solarize'

// Bright pixels (lum >= threshold) invert; dark pixels stay.',
assert.deepStrictEqual(Array.from(solarizePixels(new Uint8ClampedArray([255, 255, 255, 255]), 128)!), [0, 0, 0, 255], 'white inverts to black')
assert.deepStrictEqual(Array.from(solarizePixels(new Uint8ClampedArray([0, 0, 0, 255]), 128)!), [0, 0, 0, 255], 'black unchanged')
// A below-threshold pixel is untouched; alpha preserved on both.',
assert.deepStrictEqual(Array.from(solarizePixels(new Uint8ClampedArray([10, 10, 10, 100]), 128)!), [10, 10, 10, 100], 'dark untouched, alpha kept')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(solarizePixels(new Uint8ClampedArray(), 128), null, 'empty')
assert.strictEqual(solarizePixels(new Uint8ClampedArray([1, 2, 3]), 128), null, 'bad length')
console.log('solarize: bright inversion, dark passthrough, alpha preservation and guards verified.')
