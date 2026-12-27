import assert from 'node:assert'
import { vibrancePixels } from '../src/editor/image-ops/vibrance'

// amount 0 reproduces the source.',
assert.deepStrictEqual(Array.from(vibrancePixels(new Uint8ClampedArray([128, 128, 128, 255]), 0)!), [128, 128, 128, 255], 'zero identity')
// A fully saturated pixel (s=1) is unchanged by any amount.',
assert.deepStrictEqual(Array.from(vibrancePixels(new Uint8ClampedArray([255, 0, 0, 255]), 0.5)!), [255, 0, 0, 255], 'saturated unchanged')
// A grey pixel (s=0) gains saturation: (128,128,128) -> (128,64,64).',
assert.deepStrictEqual(Array.from(vibrancePixels(new Uint8ClampedArray([128, 128, 128, 255]), 0.5)!), [128, 64, 64, 255], 'grey gains saturation')
// Alpha is preserved.',
assert.strictEqual(vibrancePixels(new Uint8ClampedArray([128, 128, 128, 100]), 0.5)![3], 100, 'alpha preserved')
// Guards: empty, bad length.',
assert.strictEqual(vibrancePixels(new Uint8ClampedArray(), 0.5), null, 'empty')
assert.strictEqual(vibrancePixels(new Uint8ClampedArray([1, 2, 3]), 0.5), null, 'bad length')
console.log('vibrance: zero identity, saturated unchanged, grey saturation gain, alpha and guards verified.')
