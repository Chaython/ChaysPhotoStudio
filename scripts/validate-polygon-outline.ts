import assert from 'node:assert'
import { polygonOutlinePixels } from '../src/editor/image-ops/polygon-outline'

// 21x21 buffer, triangle (2,2)-(18,2)-(2,18): horizontal and vertical
// edges drawn; interior and corner transparent; vertex-list guards.
{
  const points = [2, 2, 18, 2, 2, 18]
  const out = polygonOutlinePixels(21, 21, points, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice((2 * 21 + 10) * 4, (2 * 21 + 10) * 4 + 4)), [255, 0, 0, 255], 'horizontal edge drawn')
  assert.deepStrictEqual(Array.from(out.slice((10 * 21 + 2) * 4, (10 * 21 + 2) * 4 + 4)), [255, 0, 0, 255], 'vertical edge drawn')
  assert.deepStrictEqual(Array.from(out.slice((5 * 21 + 5) * 4, (5 * 21 + 5) * 4 + 4)), [0, 0, 0, 0], 'interior transparent')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'corner outside')
  assert.strictEqual(polygonOutlinePixels(0, 21, points, [255, 0, 0]), null, 'zero width')
  assert.strictEqual(polygonOutlinePixels(21, 21, [2, 2, 18], [255, 0, 0]), null, 'odd coordinate count')
  assert.strictEqual(polygonOutlinePixels(21, 21, [2, 2, 18, 2], [255, 0, 0]), null, 'too few vertices')
}
console.log('polygon outline: edges drawn, interior transparent and guards verified.')
