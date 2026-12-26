// Headless validation of the frame thumbnail guard in
// src/editor/animation/frames.ts and the empty-frames rejection of the APNG
// encoder in src/editor/animation/apng-encoder.ts.
import assert from 'node:assert/strict'
import { frameThumb } from '../src/editor/animation/frames'
import { encodeApng } from '../src/editor/animation/apng-encoder'

// A missing frame returns null before the cache or the engine composite.
const emptyDoc = { id: 'd1', frames: [] } as never
const stubEngine = {} as never
assert.strictEqual(frameThumb(emptyDoc, stubEngine, 0), null, 'an empty frame list yields no thumbnail')
assert.strictEqual(frameThumb(emptyDoc, stubEngine, 5), null, 'an out-of-range index yields no thumbnail')

// A frame without a composite also yields null (the cache is never populated).
{
  const doc = { id: 'd2', width: 100, height: 100, layers: [], frames: [{ id: 'f1', layers: [] }] } as never
  const engine = { getFrameComposite: () => undefined } as never
  assert.strictEqual(frameThumb(doc, engine, 0), null, 'a frame without a composite yields no thumbnail')
}

// The APNG encoder refuses an empty frame list before any encoding.
await assert.rejects(encodeApng([]), /No frames to encode/)

console.log('animation-frames-apng: frame thumbnail guards and the APNG empty-frames rejection verified.')