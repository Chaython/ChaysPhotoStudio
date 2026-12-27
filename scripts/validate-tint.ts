import assert from 'node:assert'
import { tintPixels } from '../src/editor/image-ops/tint'

// Strength 0 is the identity; strength 1 is the tint; 0.5 is the midpoint.',
const src = new Uint8ClampedArray([100, 100, 100, 255])
assert.deepStrictEqual(Array.from(tintPixels(src, [200, 0, 0], 0)!), [100, 100, 100, 255], 'strength 0 identity')
assert.deepStrictEqual(Array.from(tintPixels(src, [200, 0, 0], 1)!), [200, 0, 0, 255], 'strength 1 tint')
assert.deepStrictEqual(Array.from(tintPixels(src, [200, 0, 0], 0.5)!), [150, 50, 50, 255], 'strength 0.5 midpoint')
// Alpha preserved; strength clamped outside 0..1.',
assert.deepStrictEqual(Array.from(tintPixels(new Uint8ClampedArray([0, 0, 0, 128]), [255, 255, 255], 2)!), [255, 255, 255, 128], 'clamped high, alpha kept')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(tintPixels(new Uint8ClampedArray(), [0, 0, 0], 0.5), null, 'empty')
assert.strictEqual(tintPixels(new Uint8ClampedArray([1, 2, 3]), [0, 0, 0], 0.5), null, 'bad length')
console.log('tint: strength identity/tint/midpoint, clamping, alpha preservation and guards verified.')
