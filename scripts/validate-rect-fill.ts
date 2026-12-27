import assert from 'node:assert'
import { rectFillPixels } from '../src/editor/image-ops/rect-fill'

// A 2x2 region at (1,1) in a 4x4 buffer is filled; outside stays transparent.',
{
  const out = rectFillPixels(4, 4, 1, 1, 2, 2, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice(((1 * 4) + 1) * 4, ((1 * 4) + 1) * 4 + 4)), [255, 0, 0, 255], 'region pixel')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'outside transparent')
}
// The whole region is filled.',
{
  const out = rectFillPixels(4, 4, 1, 1, 2, 2, [255, 0, 0])!
  assert.strictEqual(out[((2 * 4) + 2) * 4 + 3], 255, 'region bottom-right filled')
}
// Guards: zero region width, zero buffer width.',
assert.strictEqual(rectFillPixels(4, 4, 0, 0, 0, 2, [0, 0, 0]), null, 'zero region width')
assert.strictEqual(rectFillPixels(0, 4, 0, 0, 2, 2, [0, 0, 0]), null, 'zero buffer width')
console.log('rect fill: region filled, outside transparent and guards verified.')
