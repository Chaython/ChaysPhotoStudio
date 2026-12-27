import assert from 'node:assert'
import { grayscalePixels, thresholdMask } from '../src/editor/image-ops/threshold'

// Greyscale: white stays white, red darkens, alpha preserved.',
assert.deepStrictEqual(Array.from(grayscalePixels(new Uint8ClampedArray([255, 255, 255, 255]))!), [255, 255, 255, 255], 'white stays')
const gray = grayscalePixels(new Uint8ClampedArray([255, 0, 0, 128]))!
assert.strictEqual(gray[0], 54, 'red luminance ~54')
assert.strictEqual(gray[3], 128, 'alpha preserved')
// Threshold: white above, black below, mid-gray at the boundary.',
const mask = thresholdMask(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255]), 128)!
assert.deepStrictEqual(Array.from(mask), [255, 0, 255], 'white/mid above, black below')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(grayscalePixels(new Uint8ClampedArray()), null, 'empty')
assert.strictEqual(thresholdMask(new Uint8ClampedArray([1, 2, 3]), 128), null, 'bad length')
console.log('threshold: greyscale luminance/alpha, threshold boundary and guards verified.')
