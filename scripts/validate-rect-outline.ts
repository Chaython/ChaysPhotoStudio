import assert from 'node:assert'
import { rectOutlinePixels } from '../src/editor/image-ops/rect-outline'

// A 3x3 rectangle outline: perimeter red, centre transparent.',
{
  const out = rectOutlinePixels(3, 3, 0, 0, 3, 3, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [255, 0, 0, 255], 'top-left corner')
  assert.deepStrictEqual(Array.from(out.slice(((1 * 3) + 1) * 4, ((1 * 3) + 1) * 4 + 4)), [0, 0, 0, 0], 'centre transparent')
  assert.deepStrictEqual(Array.from(out.slice(((2 * 3) + 2) * 4, ((2 * 3) + 2) * 4 + 4)), [255, 0, 0, 255], 'bottom-right corner')
}
// A mid-edge perimeter point is stamped.',
{
  const out = rectOutlinePixels(3, 3, 0, 0, 3, 3, [255, 0, 0])!
  assert.strictEqual(out[(0 * 3 + 1) * 4 + 3], 255, 'top mid-edge stamped')
}
// Guards: zero rect width, zero buffer width.',
assert.strictEqual(rectOutlinePixels(3, 3, 0, 0, 0, 3, [0, 0, 0]), null, 'zero rect width')
assert.strictEqual(rectOutlinePixels(0, 3, 0, 0, 3, 3, [0, 0, 0]), null, 'zero buffer width')
console.log('rect outline: perimeter corners, transparent centre, mid-edge stamp and guards verified.')
