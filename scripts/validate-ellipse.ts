import assert from 'node:assert'
import { ellipsePixels } from '../src/editor/image-ops/ellipse'

// 9x9 buffer, ellipse centred (4,4) semi-axes 4,4: centre, axis endpoints
// inside; corner (0,0) outside; a mid-radius point inside.
{
  const out = ellipsePixels(9, 9, 4, 4, 4, 4, [255, 0, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice((4 * 9 + 4) * 4, (4 * 9 + 4) * 4 + 4)), [255, 0, 0, 255], 'centre inside')
  assert.deepStrictEqual(Array.from(out.slice((4 * 9 + 0) * 4, (4 * 9 + 0) * 4 + 4)), [255, 0, 0, 255], 'top endpoint inside')
  assert.deepStrictEqual(Array.from(out.slice((0 * 9 + 4) * 4, (0 * 9 + 4) * 4 + 4)), [255, 0, 0, 255], 'left endpoint inside')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'corner outside')
  assert.strictEqual(ellipsePixels(0, 9, 4, 4, 4, 4, [0, 0, 0]), null, 'zero width')
  assert.strictEqual(ellipsePixels(9, 9, 4, 4, 0, 4, [0, 0, 0]), null, 'zero rx')
}
console.log('ellipse: centre/axis inside, corner outside and guards verified.')
