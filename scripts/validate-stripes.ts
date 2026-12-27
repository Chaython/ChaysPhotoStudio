import assert from 'node:assert'
import { stripesPixels } from '../src/editor/image-ops/stripes'

// thickness 1 on a 2x2 gives diagonal stripes by (x+y) parity.',
{
  const out = stripesPixels(2, 2, 1, [0, 0, 0], [255, 255, 255])!
  assert.strictEqual(out[0], 0, '(0,0) a')
  assert.strictEqual(out[4], 255, '(1,0) b')
  assert.strictEqual(out[8], 255, '(0,1) b')
  assert.strictEqual(out[12], 0, '(1,1) a')
}
// A thickness covering the whole buffer yields a single a stripe.',
{
  const out = stripesPixels(3, 3, 10, [10, 20, 30], [200, 100, 50])!
  for (let i = 0; i < out.length; i += 4) {
    assert.deepStrictEqual(Array.from(out.slice(i, i + 3)), [10, 20, 30], 'single a stripe')
  }
}
// Guards: zero thickness, zero width.',
assert.strictEqual(stripesPixels(2, 2, 0, [0, 0, 0], [255, 255, 255]), null, 'zero thickness')
assert.strictEqual(stripesPixels(0, 2, 1, [0, 0, 0], [255, 255, 255]), null, 'zero width')
console.log('stripes: diagonal parity, single-stripe fill and dimension guards verified.')
