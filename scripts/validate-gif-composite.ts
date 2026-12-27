import assert from 'node:assert'
import { compositeGifFrames } from '../src/editor/animation/gif-composite'
import type { GifContainer } from '../src/editor/animation/gif-container'

// 2x1 container: palette red/green/blue.
const container: GifContainer = {
  width: 2, height: 1,
  palette: Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255]),
  frames: [
    { indices: Uint8Array.from([0, 1]), delayMs: 100 },
    { indices: Uint8Array.from([2, 1]), delayMs: 100, transparentIndex: 1 },
  ],
}
// No disposal: frame 2's transparent pixel keeps frame 1's green.
{
  const out = compositeGifFrames(container)!
  assert.strictEqual(out.length, 2, 'two composited frames')
  assert.deepStrictEqual(Array.from(out[0]), [255, 0, 0, 255, 0, 255, 0, 255], 'frame 1 red+green')
  assert.deepStrictEqual(Array.from(out[1]), [0, 0, 255, 255, 0, 255, 0, 255], 'frame 2 blue, transparent keeps green')
}
// Background disposal clears to the background between frames.
{
  const out = compositeGifFrames(container, { disposal: 'background', background: [10, 20, 30, 255] })!
  assert.deepStrictEqual(Array.from(out[1]), [0, 0, 255, 255, 10, 20, 30, 255], 'transparent pixel shows background')
}
// Previous disposal restores the pre-frame canvas after each frame.
{
  const out = compositeGifFrames(container, { disposal: 'previous' })!
  assert.deepStrictEqual(Array.from(out[1]), [0, 0, 255, 255, 0, 0, 0, 0], 'previous restores to pre-frame state under transparency')
}
// Guards: empty frames, bad palette size, index count mismatch, out-of-range index.
assert.strictEqual(compositeGifFrames({ ...container, frames: [] }), null, 'empty frames')
assert.strictEqual(compositeGifFrames({ ...container, palette: Uint8Array.from([1, 2]) }), null, 'palette not RGB triples')
assert.strictEqual(compositeGifFrames({ ...container, frames: [{ indices: Uint8Array.from([0]), delayMs: 0 }] }), null, 'index count mismatch')
assert.strictEqual(compositeGifFrames({ ...container, frames: [{ indices: Uint8Array.from([9, 0]), delayMs: 0 }] }), null, 'out-of-range index')
console.log('gif composite: palette mapping, transparency, none/background/previous disposal and guards verified.')
