import assert from 'node:assert'
import { invertPixels, sepiaPixels } from '../src/editor/image-ops/invert-sepia'

// Invert: red becomes cyan, black becomes white, alpha preserved.',
assert.deepStrictEqual(Array.from(invertPixels(new Uint8ClampedArray([255, 0, 0, 255]))!), [0, 255, 255, 255], 'red inverts to cyan')
assert.deepStrictEqual(Array.from(invertPixels(new Uint8ClampedArray([0, 0, 0, 128]))!), [255, 255, 255, 128], 'black inverts, alpha kept')
// Sepia: black stays black, red tones warm.',
assert.deepStrictEqual(Array.from(sepiaPixels(new Uint8ClampedArray([0, 0, 0, 255]))!), [0, 0, 0, 255], 'black stays')
assert.deepStrictEqual(Array.from(sepiaPixels(new Uint8ClampedArray([255, 0, 0, 255]))!), [100, 89, 69, 255], 'red sepia tones')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(invertPixels(new Uint8ClampedArray()), null, 'empty')
assert.strictEqual(sepiaPixels(new Uint8ClampedArray([1, 2, 3])), null, 'bad length')
console.log('invert/sepia: channel negation, sepia matrix, alpha preservation and guards verified.')
