import assert from 'node:assert'
import { compositePixels } from '../src/editor/image-ops/composite'

// Opaque source reproduces the source ('normal').',
{
  const dst = new Uint8ClampedArray([0, 255, 0, 255])
  const src = new Uint8ClampedArray([255, 0, 0, 255])
  assert.deepStrictEqual(Array.from(compositePixels(dst, src, 'normal')!), [255, 0, 0, 255], 'opaque source')
}
// Transparent source keeps dst.',
{
  const dst = new Uint8ClampedArray([10, 20, 30, 255])
  const src = new Uint8ClampedArray([255, 0, 0, 0])
  assert.deepStrictEqual(Array.from(compositePixels(dst, src, 'normal')!), [10, 20, 30, 255], 'transparent source')
}
// 50% source over opaque dst (normal): R=128, G=127, B=0.',
{
  const dst = new Uint8ClampedArray([0, 255, 0, 255])
  const src = new Uint8ClampedArray([255, 0, 0, 128])
  assert.deepStrictEqual(Array.from(compositePixels(dst, src, 'normal')!), [128, 127, 0, 255], 'half source')
}
// Multiply: grey source over white dst gives grey.',
{
  const dst = new Uint8ClampedArray([255, 255, 255, 255])
  const src = new Uint8ClampedArray([128, 128, 128, 255])
  assert.deepStrictEqual(Array.from(compositePixels(dst, src, 'multiply')!), [128, 128, 128, 255], 'multiply')
}
// Guards: length mismatch, bad length.',
assert.strictEqual(compositePixels(new Uint8ClampedArray(4), new Uint8ClampedArray(8), 'normal'), null, 'mismatch')
assert.strictEqual(compositePixels(new Uint8ClampedArray([1, 2, 3]), new Uint8ClampedArray([1, 2, 3]), 'normal'), null, 'bad length')
console.log('composite: opaque/transparent source, half-alpha mix, multiply and guards verified.')
