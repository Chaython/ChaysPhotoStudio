import assert from 'node:assert'
import { linearGradientPixels } from '../src/editor/image-ops/gradient'

// A 2x1 black-to-white gradient spans the endpoints.',
assert.deepStrictEqual(Array.from(linearGradientPixels(2, 1, [0, 0, 0], [255, 255, 255])!), [0, 0, 0, 255, 255, 255, 255, 255], 'black to white')
// A single column uses t=0 (the from colour); rows are identical.',
assert.deepStrictEqual(Array.from(linearGradientPixels(1, 2, [10, 20, 30], [200, 100, 50])!), [10, 20, 30, 255, 10, 20, 30, 255], 'single column t=0')
// Identical endpoints give a uniform fill.',
assert.deepStrictEqual(Array.from(linearGradientPixels(3, 1, [7, 8, 9], [7, 8, 9])!), [7, 8, 9, 255, 7, 8, 9, 255, 7, 8, 9, 255], 'uniform fill')
// Guards: non-positive dimensions.',
assert.strictEqual(linearGradientPixels(0, 2, [0, 0, 0], [1, 1, 1]), null, 'zero width')
assert.strictEqual(linearGradientPixels(2, 0, [0, 0, 0], [1, 1, 1]), null, 'zero height')
console.log('gradient: endpoint span, single-column t=0, uniform fill and dimension guards verified.')
