import assert from 'node:assert'
import { resizePixelsNearest } from '../src/editor/image-ops/resize-nearest'

// Identity dimensions reproduce the source.',
{
  const src = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepStrictEqual(Array.from(resizePixelsNearest(src, 2, 1, 2, 1)!), Array.from(src), 'identity')
}
// 2x2 -> 4x4 nearest upscale: each source pixel becomes a 2x2 block.',
{
  const src = new Uint8ClampedArray([10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255, 40, 0, 0, 255])
  const out = resizePixelsNearest(src, 2, 2, 4, 4)!
  assert.strictEqual(out.length, 64, '4x4x4 output')
  // top-left 2x2 block all from src(0,0)=10
  assert.strictEqual(out[0], 10, 'block tl')
  assert.strictEqual(out[(1 * 4 + 1) * 4], 10, 'block tl inner')
  // bottom-right 2x2 block from src(1,1)=40
  assert.strictEqual(out[(3 * 4 + 3) * 4], 40, 'block br')
}
// Guards: non-positive dims, short buffer.',
assert.strictEqual(resizePixelsNearest(new Uint8ClampedArray(16), 2, 2, 0, 2), null, 'zero width')
assert.strictEqual(resizePixelsNearest(new Uint8ClampedArray(4), 2, 2, 1, 1), null, 'short buffer')
console.log('resize nearest: identity, block upscale, dimension and length guards verified.')
