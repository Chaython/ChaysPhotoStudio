import assert from 'node:assert'
import { luminanceMaskPixels } from '../src/editor/image-ops/luminance-mask'

// White source -> fully opaque white mask; black -> fully transparent.',
{
  const out = luminanceMaskPixels(new Uint8ClampedArray([255, 255, 255, 0, 0, 0, 0, 0]))!
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [255, 255, 255, 255], 'white opaque')
  assert.deepStrictEqual(Array.from(out.slice(4, 8)), [255, 255, 255, 0], 'black transparent')
}
// Mid-grey -> alpha equals its luminance.',
{
  const out = luminanceMaskPixels(new Uint8ClampedArray([100, 100, 100, 0]))!
  assert.strictEqual(out[3], 100, 'grey luminance alpha')
}
// Guards: empty, bad length.',
assert.strictEqual(luminanceMaskPixels(new Uint8ClampedArray()), null, 'empty')
assert.strictEqual(luminanceMaskPixels(new Uint8ClampedArray([1, 2, 3])), null, 'bad length')
console.log('luminance mask: white/black/grey alpha, white RGB and guards verified.')
