import assert from 'node:assert'
import { absoluteDifference, mixPixels } from '../src/editor/image-ops/image-diff'

// Absolute difference: opposite primaries, identical buffers.',
assert.deepStrictEqual(Array.from(absoluteDifference(new Uint8ClampedArray([255, 0, 0, 255]), new Uint8ClampedArray([0, 255, 0, 255]))!), [255, 255, 0, 0], 'opposite channels differ')
const same = new Uint8ClampedArray([10, 20, 30, 255])
assert.deepStrictEqual(Array.from(absoluteDifference(same, new Uint8ClampedArray([10, 20, 30, 255]))!), [0, 0, 0, 0], 'identical buffers zero')
// Mix: endpoints, midpoint and clamping.',
const a = new Uint8ClampedArray([0, 0, 0, 255]), b = new Uint8ClampedArray([200, 100, 50, 255])
assert.deepStrictEqual(Array.from(mixPixels(a, b, 0)!), [0, 0, 0, 255], 't=0 is a')
assert.deepStrictEqual(Array.from(mixPixels(a, b, 1)!), [200, 100, 50, 255], 't=1 is b')
assert.deepStrictEqual(Array.from(mixPixels(a, b, 0.5)!), [100, 50, 25, 255], 'midpoint')
assert.deepStrictEqual(Array.from(mixPixels(a, b, 2)!), [200, 100, 50, 255], 't clamped high')
// Guards: length mismatch and non-multiple-of-4.',
assert.strictEqual(absoluteDifference(new Uint8ClampedArray([1, 2, 3]), new Uint8ClampedArray([1, 2])), null, 'length mismatch')
assert.strictEqual(mixPixels(new Uint8ClampedArray([1, 2, 3, 4]), new Uint8ClampedArray([1, 2]), 0.5), null, 'mismatch')
console.log('image diff: absolute difference, mix endpoints/midpoint/clamping and guards verified.')
