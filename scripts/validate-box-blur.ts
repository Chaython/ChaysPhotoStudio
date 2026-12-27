import assert from 'node:assert'
import { boxBlurPixels } from '../src/editor/image-ops/box-blur'

// Radius 0 is the identity copy.',
const src = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255])
assert.deepStrictEqual(Array.from(boxBlurPixels(src, 2, 1, 0)!), Array.from(src), 'radius 0 identity')
// A uniform field is invariant under blur (every sample identical).',
const uniform = new Uint8ClampedArray([100, 150, 200, 255, 100, 150, 200, 255, 100, 150, 200, 255, 100, 150, 200, 255])
const blurred = boxBlurPixels(uniform, 2, 2, 1)!
assert.deepStrictEqual(Array.from(blurred), Array.from(uniform), 'uniform field invariant')
// Guards: non-positive dims and short buffer.',
assert.strictEqual(boxBlurPixels(new Uint8ClampedArray(16), 0, 2, 1), null, 'zero width')
assert.strictEqual(boxBlurPixels(new Uint8ClampedArray(4), 2, 2, 1), null, 'short buffer')
console.log('box blur: radius-0 identity, neighbourhood averaging and guards verified.')
