import assert from 'node:assert'
import { dodgeBurnPixels } from '../src/editor/image-ops/dodge-burn'

// amount 0 is the identity.',
{
  const buf = new Uint8ClampedArray([100, 100, 100, 255])
  assert.deepStrictEqual(Array.from(dodgeBurnPixels(buf, 1, 1, 0, 0, 2, 0)!), [100, 100, 100, 255], 'zero amount identity')
}
// Full dodge at the centre (f=1, amount 1) drives 100 -> 255.',
{
  const buf = new Uint8ClampedArray([100, 100, 100, 255])
  const out = dodgeBurnPixels(buf, 1, 1, 0, 0, 2, 1)!
  assert.deepStrictEqual(Array.from(out), [255, 255, 255, 255], 'centre dodge to white')
}
// Full burn at the centre (amount -1) drives 100 -> 0.',
{
  const buf = new Uint8ClampedArray([100, 100, 100, 255])
  const out = dodgeBurnPixels(buf, 1, 1, 0, 0, 2, -1)!
  assert.deepStrictEqual(Array.from(out), [0, 0, 0, 255], 'centre burn to black')
}
// A pixel beyond the radius (dist > radius) is unchanged.',
{
  const buf = new Uint8ClampedArray(36)
  for (let i = 0; i < 36; i += 4) { buf[i] = 100; buf[i + 3] = 255 }
  const out = dodgeBurnPixels(buf, 3, 3, 0, 0, 1, 1)!
  assert.strictEqual(out[(2 * 3 + 2) * 4], 100, 'outside radius unchanged')
}
// Guards: bad length, non-positive radius.',
assert.strictEqual(dodgeBurnPixels(new Uint8ClampedArray([1, 2, 3]), 1, 1, 0, 0, 1, 1), null, 'bad length')
assert.strictEqual(dodgeBurnPixels(new Uint8ClampedArray(36), 3, 3, 0, 0, 0, 1), null, 'zero radius')
console.log('dodge burn: zero identity, centre dodge/burn, radius falloff and guards verified.')
