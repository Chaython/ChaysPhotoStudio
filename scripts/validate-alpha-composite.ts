import assert from 'node:assert'
import { compositeOver } from '../src/editor/image-ops/alpha-composite'

// Fully opaque source wins outright.
{
  const src = Uint8ClampedArray.from([10, 20, 30, 255])
  const dst = Uint8ClampedArray.from([99, 99, 99, 255])
  assert.deepStrictEqual(Array.from(compositeOver(src, dst)!), [10, 20, 30, 255], 'opaque src wins')
}
// Fully transparent source lets the destination through.
{
  const src = Uint8ClampedArray.from([10, 20, 30, 0])
  const dst = Uint8ClampedArray.from([99, 99, 99, 255])
  assert.deepStrictEqual(Array.from(compositeOver(src, dst)!), [99, 99, 99, 255], 'transparent src passes dst')
}
// Half-transparent red over opaque blue blends toward red, stays opaque.
{
  const src = Uint8ClampedArray.from([255, 0, 0, 128])
  const dst = Uint8ClampedArray.from([0, 0, 255, 255])
  const out = Array.from(compositeOver(src, dst)!)
  assert.strictEqual(out[3], 255, 'result opaque')
  assert.ok(Math.abs(out[0] - 128) <= 1, 'red blends toward source')
  assert.ok(Math.abs(out[2] - 127) <= 1, 'blue blends toward destination')
}
// Both transparent yields transparent; inputs are never mutated.
{
  const src = Uint8ClampedArray.from([5, 5, 5, 0])
  const dst = Uint8ClampedArray.from([6, 6, 6, 0])
  assert.deepStrictEqual(Array.from(compositeOver(src, dst)!), [0, 0, 0, 0], 'both transparent')
  assert.strictEqual(src[0], 5, 'src untouched')
}
// Guards: length mismatch and non-multiple-of-4 length return null.
assert.strictEqual(compositeOver(new Uint8ClampedArray(4), new Uint8ClampedArray(8)), null, 'length mismatch')
assert.strictEqual(compositeOver(new Uint8ClampedArray(5), new Uint8ClampedArray(5)), null, 'not multiple of 4')
console.log('alpha composite: source-over opacity rules, blending, transparency and guards verified.')
