import assert from 'node:assert'
import { plusFillPixels } from '../src/editor/image-ops/plus-fill'

// 9x9 buffer, plus centred (4,4) with armLength 2 and armHalfWidth 0:
// centre and vertical arm inside; off-arm and corner transparent; guards.
{
  const out = plusFillPixels(9, 9, 4, 4, 2, 0, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice((4 * 9 + 4) * 4, (4 * 9 + 4) * 4 + 4)), [255, 0, 0, 255], 'centre inside')
  assert.deepStrictEqual(Array.from(out.slice((2 * 9 + 4) * 4, (2 * 9 + 4) * 4 + 4)), [255, 0, 0, 255], 'vertical arm inside')
  assert.deepStrictEqual(Array.from(out.slice((5 * 9 + 5) * 4, (5 * 9 + 5) * 4 + 4)), [0, 0, 0, 0], 'off-arm transparent')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'corner outside')
  assert.strictEqual(plusFillPixels(0, 9, 4, 4, 2, 0, [255, 0, 0]), null, 'zero width')
  assert.strictEqual(plusFillPixels(9, 9, 4, 4, -1, 0, [255, 0, 0]), null, 'negative arm length')
  assert.strictEqual(plusFillPixels(9, 9, 4, 4, 2, -1, [255, 0, 0]), null, 'negative half-width')
}
console.log('plus fill: centre/arm inside, off-arm transparent and guards verified.')
