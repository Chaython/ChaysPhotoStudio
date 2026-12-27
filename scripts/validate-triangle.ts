import assert from 'node:assert'
import { trianglePixels } from '../src/editor/image-ops/triangle'

// 21x21 buffer; triangle (2,2)-(18,2)-(2,18): (5,5) is inside,
// (19,19) and (0,0) are outside; degenerate and zero-width guards.
{
  const out = trianglePixels(21, 21, 2, 2, 18, 2, 2, 18, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice((5 * 21 + 5) * 4, (5 * 21 + 5) * 4 + 4)), [255, 0, 0, 255], 'interior filled')
  assert.deepStrictEqual(Array.from(out.slice((19 * 21 + 19) * 4, (19 * 21 + 19) * 4 + 4)), [0, 0, 0, 0], 'exterior transparent')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'corner outside')
  assert.strictEqual(trianglePixels(0, 21, 2, 2, 18, 2, 2, 18, [255, 0, 0]), null, 'zero width')
  assert.strictEqual(trianglePixels(21, 21, 0, 0, 1, 1, 2, 2, [255, 0, 0]), null, 'degenerate triangle')
}
console.log('triangle fill: interior filled, exterior transparent and guards verified.')
