import assert from 'node:assert'
import { hsvAdjustPixels } from '../src/editor/image-ops/hsv-adjust'

// The neutral adjustment (0, 1, 1) reproduces the source.',
assert.deepStrictEqual(Array.from(hsvAdjustPixels(new Uint8ClampedArray([100, 150, 200, 255]), 0, 1, 1)!), [100, 150, 200, 255], 'neutral identity')
// A +120 degree hue shift turns red into green.',
assert.deepStrictEqual(Array.from(hsvAdjustPixels(new Uint8ClampedArray([255, 0, 0, 255]), 120, 1, 1)!), [0, 255, 0, 255], 'hue shift red->green')
// Half value on white gives mid grey.',
assert.deepStrictEqual(Array.from(hsvAdjustPixels(new Uint8ClampedArray([255, 255, 255, 255]), 0, 1, 0.5)!), [128, 128, 128, 255], 'half value')
// Alpha is preserved.',
assert.strictEqual(hsvAdjustPixels(new Uint8ClampedArray([100, 150, 200, 100]), 0, 1, 1)![3], 100, 'alpha preserved')
// Guards: empty, bad length.',
assert.strictEqual(hsvAdjustPixels(new Uint8ClampedArray(), 0, 1, 1), null, 'empty')
assert.strictEqual(hsvAdjustPixels(new Uint8ClampedArray([1, 2, 3]), 0, 1, 1), null, 'bad length')
console.log('hsv adjust: neutral identity, hue shift, value scale, alpha and guards verified.')
