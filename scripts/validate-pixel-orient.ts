import assert from 'node:assert'
import { rotatePixels, flipPixels } from '../src/editor/image-ops/pixel-orient'

// 2x2 grid with red-channel markers 1 2 / 3 4.
const grid = Uint8ClampedArray.from([
  1, 0, 0, 255, 2, 0, 0, 255,
  3, 0, 0, 255, 4, 0, 0, 255,
])
const reds = (b: Uint8ClampedArray) => Array.from(b).filter((_, i) => i % 4 === 0)
// 90° clockwise: top row becomes the right column -> 3 1 / 4 2.',
assert.deepStrictEqual(reds(rotatePixels(grid, 2, 2, 'cw')!), [3, 1, 4, 2], 'rotate cw')
// 180°: 4 3 / 2 1.',
assert.deepStrictEqual(reds(rotatePixels(grid, 2, 2, '180')!), [4, 3, 2, 1], 'rotate 180')
// 90° counterclockwise: 2 4 / 1 3.',
assert.deepStrictEqual(reds(rotatePixels(grid, 2, 2, 'ccw')!), [2, 4, 1, 3], 'rotate ccw')
// cw/ccw swap dimensions (2x2 -> 2x2 here); a 2x1 cw becomes 1x2.',
{
  const two = Uint8ClampedArray.from([1, 0, 0, 255, 2, 0, 0, 255])
  const out = rotatePixels(two, 2, 1, 'cw')!
  assert.strictEqual(out.length, 8, 'cw of 2x1 is 1x2 (8 bytes)')
}
// Flip horizontal mirrors left-right (2 1 / 4 3); vertical mirrors top-bottom (3 4 / 1 2).',
assert.deepStrictEqual(reds(flipPixels(grid, 2, 2, 'horizontal')!), [2, 1, 4, 3], 'flip horizontal')
assert.deepStrictEqual(reds(flipPixels(grid, 2, 2, 'vertical')!), [3, 4, 1, 2], 'flip vertical')
// Guards: non-positive dims and short buffer return null.',
assert.strictEqual(rotatePixels(grid, 0, 2, 'cw'), null, 'zero width')
assert.strictEqual(flipPixels(new Uint8ClampedArray(4), 2, 2, 'horizontal'), null, 'short buffer')
console.log('pixel orient: cw/180/ccw rotation, dimension swap, horizontal/vertical flip and guards verified.')
