import assert from 'node:assert'
import { pastePixels } from '../src/editor/image-ops/paste'

// A 1x1 red source pastes into a 2x2 transparent dst at (1,1).',
{
  const dst = new Uint8ClampedArray(16)
  const src = new Uint8ClampedArray([255, 0, 0, 255])
  const out = pastePixels(dst, 2, 2, src, 1, 1, 1, 1)!
  assert.deepStrictEqual(Array.from(out.slice(12, 16)), [255, 0, 0, 255], 'source lands at (1,1)')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'other pixels untouched')
}
// Clipping: a 2x2 source pasted at (1,1) into a 2x2 dst keeps only its top-left.',
{
  const dst = new Uint8ClampedArray(16)
  const src = new Uint8ClampedArray([10, 10, 10, 255, 20, 20, 20, 255, 30, 30, 30, 255, 40, 40, 40, 255])
  const out = pastePixels(dst, 2, 2, src, 2, 2, 1, 1)!
  assert.deepStrictEqual(Array.from(out.slice(12, 16)), [10, 10, 10, 255], 'clipped to top-left')
}
// Inputs are never mutated.',
{
  const dst = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8])
  const src = new Uint8ClampedArray([9, 9, 9, 255])
  pastePixels(dst, 2, 1, src, 1, 1, 0, 0)
  assert.deepStrictEqual(Array.from(dst), [1, 2, 3, 4, 5, 6, 7, 8], 'dst unchanged')
}
// Guards: non-positive dims and short buffers.',
assert.strictEqual(pastePixels(new Uint8ClampedArray(16), 0, 2, new Uint8ClampedArray(4), 1, 1, 0, 0), null, 'zero width')
assert.strictEqual(pastePixels(new Uint8ClampedArray(4), 2, 2, new Uint8ClampedArray(4), 1, 1, 0, 0), null, 'short dst')
console.log('paste: offset placement, bounds clipping, immutability and guards verified.')
