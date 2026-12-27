import assert from 'node:assert'
import { dotGridPixels } from '../src/editor/image-ops/dot-grid'

// 4x4 spacing 4 radius 1: one dot at centre (2,2); a far pixel stays transparent.',
{
  const out = dotGridPixels(4, 4, 4, 1, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice(((2 * 4) + 2) * 4, ((2 * 4) + 2) * 4 + 4)), [255, 0, 0, 255], 'dot centre')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'background transparent')
}
// A dot neighbour within radius is also stamped.',
{
  const out = dotGridPixels(4, 4, 4, 1, [255, 0, 0])!
  assert.strictEqual(out[(2 * 4 + 1) * 4 + 3], 255, 'left neighbour stamped')
}
// Guards: zero spacing, zero radius, zero width.',
assert.strictEqual(dotGridPixels(4, 4, 0, 1, [0, 0, 0]), null, 'zero spacing')
assert.strictEqual(dotGridPixels(4, 4, 4, 0, [0, 0, 0]), null, 'zero radius')
assert.strictEqual(dotGridPixels(0, 4, 4, 1, [0, 0, 0]), null, 'zero width')
console.log('dot grid: centre dot, neighbour stamp, transparent background and guards verified.')
