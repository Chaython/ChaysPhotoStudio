import assert from 'node:assert'
import { adjustSaturationPixels } from '../src/editor/image-ops/saturation'

// Factor 1 is the identity; red stays red.',
assert.deepStrictEqual(Array.from(adjustSaturationPixels(new Uint8ClampedArray([255, 0, 0, 255]), 1)!), [255, 0, 0, 255], 'identity at 1')
// Factor 0 desaturates in HSV at preserved value: bright red becomes white.',
assert.deepStrictEqual(Array.from(adjustSaturationPixels(new Uint8ClampedArray([255, 0, 0, 255]), 0)!), [255, 255, 255, 255], 'red desaturates to white')
// An already-grey pixel is unchanged at factor 0; alpha preserved.',
assert.deepStrictEqual(Array.from(adjustSaturationPixels(new Uint8ClampedArray([128, 128, 128, 100]), 0)!), [128, 128, 128, 100], 'grey unchanged')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(adjustSaturationPixels(new Uint8ClampedArray(), 1), null, 'empty')
assert.strictEqual(adjustSaturationPixels(new Uint8ClampedArray([1, 2, 3]), 1), null, 'bad length')
console.log('saturation: identity, HSV desaturation, grey invariance, alpha and guards verified.')
