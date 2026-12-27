import assert from 'node:assert'
import { swapChannelPixels } from '../src/editor/image-ops/channel-swap'

// Swapping R and B exchanges the first and third channels.',
{
  const out = swapChannelPixels(new Uint8ClampedArray([10, 20, 30, 40, 50, 60, 70, 80]), 0, 2)!
  assert.deepStrictEqual(Array.from(out), [30, 20, 10, 40, 70, 60, 50, 80], 'R/B swap')
}
// Swapping a channel with itself is the identity.',
assert.deepStrictEqual(Array.from(swapChannelPixels(new Uint8ClampedArray([10, 20, 30, 40]), 1, 1)!), [10, 20, 30, 40], 'self identity')
// Guards: bad indices, empty, bad length.',
assert.strictEqual(swapChannelPixels(new Uint8ClampedArray([10, 20, 30, 40]), 0, 4), null, 'bad index')
assert.strictEqual(swapChannelPixels(new Uint8ClampedArray(), 0, 1), null, 'empty')
assert.strictEqual(swapChannelPixels(new Uint8ClampedArray([10, 20, 30]), 0, 1), null, 'bad length')
console.log('channel swap: R/B exchange, self identity, index/empty/length guards verified.')
