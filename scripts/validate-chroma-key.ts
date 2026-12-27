import assert from 'node:assert'
import { chromaKeyPixels } from '../src/editor/image-ops/chroma-key'

// A pure green pixel is keyed out; a red pixel is untouched.',
{
  const src = new Uint8ClampedArray([0, 255, 0, 255, 255, 0, 0, 255])
  const out = chromaKeyPixels(src, [0, 255, 0], 10)!
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 255, 0, 0], 'green keyed out')
  assert.deepStrictEqual(Array.from(out.slice(4, 8)), [255, 0, 0, 255], 'red untouched')
}
// Tolerance boundary: dist == tol is keyed, dist > tol is not.',
{
  const at = chromaKeyPixels(new Uint8ClampedArray([10, 255, 0, 255]), [0, 255, 0], 10)!
  assert.strictEqual(at[3], 0, 'dist == tol keyed')
  const over = chromaKeyPixels(new Uint8ClampedArray([11, 255, 0, 255]), [0, 255, 0], 10)!
  assert.strictEqual(over[3], 255, 'dist > tol kept')
}
// Guards: empty, bad length.',
assert.strictEqual(chromaKeyPixels(new Uint8ClampedArray(), [0, 255, 0], 10), null, 'empty')
assert.strictEqual(chromaKeyPixels(new Uint8ClampedArray([1, 2, 3]), [0, 255, 0], 10), null, 'bad length')
console.log('chroma key: green keyed out, red untouched, tolerance boundary and guards verified.')
