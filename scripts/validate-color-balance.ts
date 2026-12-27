import assert from 'node:assert'
import { colorBalancePixels } from '../src/editor/image-ops/color-balance'

// Zero offsets are the identity.',
const zero = { shadows: [0, 0, 0], midtones: [0, 0, 0], highlights: [0, 0, 0] } as const
assert.deepStrictEqual(Array.from(colorBalancePixels(new Uint8ClampedArray([10, 20, 30, 255]), zero)!), [10, 20, 30, 255], 'identity')
// Each luminance band picks its own offset; alpha preserved.',
{
  const buf = new Uint8ClampedArray([0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255])
  const out = colorBalancePixels(buf, { shadows: [10, 0, 0], midtones: [0, 10, 0], highlights: [0, 0, -10] })!
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [10, 0, 0, 255], 'shadow offset')
  assert.deepStrictEqual(Array.from(out.slice(4, 8)), [128, 138, 128, 255], 'midtone offset')
  assert.deepStrictEqual(Array.from(out.slice(8, 12)), [255, 255, 245, 255], 'highlight offset')
}
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(colorBalancePixels(new Uint8ClampedArray(), zero), null, 'empty')
assert.strictEqual(colorBalancePixels(new Uint8ClampedArray([1, 2, 3]), zero), null, 'bad length')
console.log('color balance: identity, per-band offsets, alpha preservation and guards verified.')
