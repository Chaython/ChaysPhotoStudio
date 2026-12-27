import assert from 'node:assert'
import { rotateHuePixels } from '../src/editor/image-ops/hue-rotate'

// Zero rotation is the identity; red stays red.',
assert.deepStrictEqual(Array.from(rotateHuePixels(new Uint8ClampedArray([255, 0, 0, 255]), 0)!), [255, 0, 0, 255], 'identity at 0')
// +120 turns red into green; +240 into blue; alpha preserved.',
assert.deepStrictEqual(Array.from(rotateHuePixels(new Uint8ClampedArray([255, 0, 0, 255]), 120)!), [0, 255, 0, 255], 'red+120 green')
assert.deepStrictEqual(Array.from(rotateHuePixels(new Uint8ClampedArray([255, 0, 0, 128]), 240)!), [0, 0, 255, 128], 'red+240 blue, alpha kept')
// Grey (zero saturation) is unaffected by hue rotation.',
assert.deepStrictEqual(Array.from(rotateHuePixels(new Uint8ClampedArray([128, 128, 128, 255]), 120)!), [128, 128, 128, 255], 'grey unchanged')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(rotateHuePixels(new Uint8ClampedArray(), 90), null, 'empty')
assert.strictEqual(rotateHuePixels(new Uint8ClampedArray([1, 2, 3]), 90), null, 'bad length')
console.log('hue rotate: identity, +120/+240 primaries, grey invariance, alpha and guards verified.')
