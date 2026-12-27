import assert from 'node:assert'
import { medianPixels } from '../src/editor/image-ops/median'

// A uniform 3x3 neighbourhood is unchanged; alpha preserved.',
{
  const buf = new Uint8ClampedArray(36)
  for (let i = 0; i < 36; i += 4) { buf[i] = 100; buf[i + 1] = 150; buf[i + 2] = 200; buf[i + 3] = 255 }
  assert.deepStrictEqual(Array.from(medianPixels(buf, 3, 3)!), Array.from(buf), 'uniform unchanged')
}
// A single bright centre pixel in a dark field is removed by the median.',
{
  const buf = new Uint8ClampedArray(36)
  for (let i = 0; i < 36; i += 4) { buf[i + 3] = 255 }
  buf[(1 * 3 + 1) * 4] = 255 // bright centre R
  const out = medianPixels(buf, 3, 3)!
  assert.strictEqual(out[(1 * 3 + 1) * 4], 0, 'centre outlier removed')
}
// Guards: empty, bad length.',
assert.strictEqual(medianPixels(new Uint8ClampedArray(), 1, 1), null, 'empty')
assert.strictEqual(medianPixels(new Uint8ClampedArray([1, 2, 3]), 1, 1), null, 'bad length')
console.log('median: uniform passthrough, outlier removal, alpha and guards verified.')
