import assert from 'node:assert'
import { roundedRectPixels } from '../src/editor/image-ops/rounded-rect'

// 5x5 r=2: the centre is filled, the corner is transparent.',
{
  const out = roundedRectPixels(5, 5, 2, [10, 20, 30])!
  assert.deepStrictEqual(Array.from(out.slice(((2 * 5) + 2) * 4, ((2 * 5) + 2) * 4 + 4)), [10, 20, 30, 255], 'centre filled')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'corner transparent')
}
// A mid-edge pixel is filled (distance to the inner rect is <= r).',
{
  const out = roundedRectPixels(5, 5, 2, [10, 20, 30])!
  assert.deepStrictEqual(Array.from(out.slice((0 * 5 + 0) * 4 + 0, (0 * 5 + 0) * 4 + 4)), [0, 0, 0, 0], 'corner still out')
  assert.strictEqual(out[(2 * 5 + 0) * 4 + 3], 255, 'left mid-edge filled')
}
// Guards: zero radius, zero dims.',
assert.strictEqual(roundedRectPixels(5, 5, 0, [0, 0, 0]), null, 'zero radius')
assert.strictEqual(roundedRectPixels(0, 5, 2, [0, 0, 0]), null, 'zero width')
console.log('rounded rect: centre/mid-edge filled, corner transparent and guards verified.')
