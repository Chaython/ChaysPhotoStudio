import assert from 'node:assert'
import { gammaPixels } from '../src/editor/image-ops/gamma'

// Gamma 1 is the identity; gamma 2 darkens midtones; gamma 0.5 brightens.',
assert.deepStrictEqual(Array.from(gammaPixels(new Uint8ClampedArray([100, 100, 100, 255]), 1)!), [100, 100, 100, 255], 'gamma 1 identity')
assert.deepStrictEqual(Array.from(gammaPixels(new Uint8ClampedArray([128, 128, 128, 255]), 2)!), [64, 64, 64, 255], 'gamma 2 darkens')
assert.deepStrictEqual(Array.from(gammaPixels(new Uint8ClampedArray([128, 128, 128, 255]), 0.5)!), [181, 181, 181, 255], 'gamma 0.5 brightens')
// Alpha preserved; non-positive gamma falls back to identity.',
assert.deepStrictEqual(Array.from(gammaPixels(new Uint8ClampedArray([50, 50, 50, 128]), -1)!), [50, 50, 50, 128], 'non-positive identity')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(gammaPixels(new Uint8ClampedArray(), 2), null, 'empty')
assert.strictEqual(gammaPixels(new Uint8ClampedArray([1, 2, 3]), 2), null, 'bad length')
console.log('gamma: identity, gamma-2 darken, gamma-0.5 brighten, fallback, alpha and guards verified.')
