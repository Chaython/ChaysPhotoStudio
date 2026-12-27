import assert from 'node:assert'
import { arrowFillPixels } from '../src/editor/image-ops/arrow-fill'

// 9x9 buffer, arrow centred (4,4) length 4 headWidth 2: shaft and head
// interior filled; corner outside; zero-width and zero-length guards.
{
  const out = arrowFillPixels(9, 9, 4, 4, 4, 2, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice((4 * 9 + 3) * 4, (4 * 9 + 3) * 4 + 4)), [255, 0, 0, 255], 'shaft inside')
  assert.deepStrictEqual(Array.from(out.slice((4 * 9 + 5) * 4, (4 * 9 + 5) * 4 + 4)), [255, 0, 0, 255], 'head interior filled')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'corner outside')
  assert.strictEqual(arrowFillPixels(0, 9, 4, 4, 4, 2, [255, 0, 0]), null, 'zero width')
  assert.strictEqual(arrowFillPixels(9, 9, 4, 4, 0, 2, [255, 0, 0]), null, 'zero length')
}
console.log('arrow fill: shaft/head inside, corner outside and guards verified.')
