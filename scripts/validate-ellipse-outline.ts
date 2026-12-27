import assert from 'node:assert'
import { ellipseOutlinePixels } from '../src/editor/image-ops/ellipse-outline'

// 9x9 buffer, ellipse centred (4,4) with semi-axes 4,4 and thickness 0.25:
// centre transparent, axis endpoint outlined, corner transparent, guards.
{
  const out = ellipseOutlinePixels(9, 9, 4, 4, 4, 4, 0.25, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice((4 * 9 + 4) * 4, (4 * 9 + 4) * 4 + 4)), [0, 0, 0, 0], 'centre outside')
  assert.deepStrictEqual(Array.from(out.slice((4 * 9 + 8) * 4, (4 * 9 + 8) * 4 + 4)), [255, 0, 0, 255], 'axis endpoint outlined')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'corner outside')
  assert.strictEqual(ellipseOutlinePixels(0, 9, 4, 4, 4, 4, 0.25, [255, 0, 0]), null, 'zero width')
  assert.strictEqual(ellipseOutlinePixels(9, 9, 4, 4, 0, 4, 0.25, [255, 0, 0]), null, 'zero rx')
}
console.log('ellipse outline: centre transparent, axis endpoint outlined and guards verified.')
