import assert from 'node:assert'
import { polygonFillPixels } from '../src/editor/image-ops/polygon-fill'

// 21x21 buffer, triangle (2,2)-(18,2)-(2,18): interior filled,
// exterior/corner transparent, and vertex-list guards.
{
  const points = [2, 2, 18, 2, 2, 18]
  const out = polygonFillPixels(21, 21, points, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice((5 * 21 + 5) * 4, (5 * 21 + 5) * 4 + 4)), [255, 0, 0, 255], 'interior filled')
  assert.deepStrictEqual(Array.from(out.slice((19 * 21 + 19) * 4, (19 * 21 + 19) * 4 + 4)), [0, 0, 0, 0], 'exterior transparent')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'corner outside')
  assert.strictEqual(polygonFillPixels(21, 21, [2, 2, 18], [255, 0, 0]), null, 'odd coordinate count')
  assert.strictEqual(polygonFillPixels(21, 21, [2, 2, 18, 2], [255, 0, 0]), null, 'too few vertices')
  assert.strictEqual(polygonFillPixels(0, 21, points, [255, 0, 0]), null, 'zero width')
}
console.log('polygon fill: interior filled, exterior transparent and guards verified.')
