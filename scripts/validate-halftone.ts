import assert from 'node:assert'
import { halftonePixels } from '../src/editor/image-ops/halftone'

// An all-black 4x4 cell (cellSize 4) draws a radius-2 dot: centre black, corner white.',
{
  const src = new Uint8ClampedArray(64)
  for (let i = 0; i < 64; i += 4) { src[i + 3] = 255 }
  const out = halftonePixels(src, 4, 4, 4)!
  assert.deepStrictEqual(Array.from(out.slice(((2 * 4) + 2) * 4, ((2 * 4) + 2) * 4 + 4)), [0, 0, 0, 255], 'dot centre black')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [255, 255, 255, 255], 'corner white')
}
// An all-white cell draws no dot (stays white).',
{
  const src = new Uint8ClampedArray(64)
  for (let i = 0; i < 64; i += 4) { src[i] = 255; src[i + 1] = 255; src[i + 2] = 255; src[i + 3] = 255 }
  const out = halftonePixels(src, 4, 4, 4)!
  assert.deepStrictEqual(Array.from(out.slice(((2 * 4) + 2) * 4, ((2 * 4) + 2) * 4 + 4)), [255, 255, 255, 255], 'white cell no dot')
}
// Guards: zero cell size, short buffer.',
assert.strictEqual(halftonePixels(new Uint8ClampedArray(64), 4, 4, 0), null, 'zero cell size')
assert.strictEqual(halftonePixels(new Uint8ClampedArray(4), 4, 4, 2), null, 'short buffer')
console.log('halftone: black-cell dot, white-cell blank, corner/centre and guards verified.')
