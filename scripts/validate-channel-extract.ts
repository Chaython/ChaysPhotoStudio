import assert from 'node:assert'
import { extractChannelPixels } from '../src/editor/image-ops/channel-extract'

// Each channel extracts to a greyscale of its own value; alpha preserved.',
{
  const src = new Uint8ClampedArray([10, 20, 30, 255])
  assert.deepStrictEqual(Array.from(extractChannelPixels(src, 0)!), [10, 10, 10, 255], 'R extract')
  assert.deepStrictEqual(Array.from(extractChannelPixels(src, 1)!), [20, 20, 20, 255], 'G extract')
  assert.deepStrictEqual(Array.from(extractChannelPixels(src, 2)!), [30, 30, 30, 255], 'B extract')
}
// Guards: invalid channel, empty, bad length.',
assert.strictEqual(extractChannelPixels(new Uint8ClampedArray([10, 20, 30, 255]), 3), null, 'invalid channel')
assert.strictEqual(extractChannelPixels(new Uint8ClampedArray(), 0), null, 'empty')
assert.strictEqual(extractChannelPixels(new Uint8ClampedArray([1, 2, 3]), 0), null, 'bad length')
console.log('channel extract: R/G/B greyscale extraction, alpha and guards verified.')
