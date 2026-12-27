import assert from 'node:assert'
import { channelMixerPixels } from '../src/editor/image-ops/channel-mixer'

// Identity weights reproduce the source; alpha preserved.',
{
  const id = { red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1] } as const
  assert.deepStrictEqual(Array.from(channelMixerPixels(new Uint8ClampedArray([10, 20, 30, 128]), id)!), [10, 20, 30, 128], 'identity')
}
// Red output sourced from the green channel swaps red and green.',
{
  const swap = { red: [0, 1, 0], green: [1, 0, 0], blue: [0, 0, 1] } as const
  assert.deepStrictEqual(Array.from(channelMixerPixels(new Uint8ClampedArray([10, 20, 30, 255]), swap)!), [20, 10, 30, 255], 'R/G swap')
}
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(channelMixerPixels(new Uint8ClampedArray(), { red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1] }), null, 'empty')
assert.strictEqual(channelMixerPixels(new Uint8ClampedArray([1, 2, 3]), { red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1] }), null, 'bad length')
console.log('channel mixer: identity, R/G swap, alpha preservation and guards verified.')
