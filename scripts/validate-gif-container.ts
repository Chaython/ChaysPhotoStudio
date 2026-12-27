import assert from 'node:assert'
import { encodeGifContainer, decodeGifContainer } from '../src/editor/animation/gif-container'

const palette = Uint8Array.from([0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 255, 0])
const f1 = Uint8Array.from([0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3])
const f2 = Uint8Array.from([3, 2, 1, 0, 3, 2, 1, 0, 3, 2, 1, 0])
const bytes = encodeGifContainer({ width: 4, height: 3, palette, frames: [
  { indices: f1, delayMs: 20 }, { indices: f2, delayMs: 50, transparentIndex: 1 },
] }, { loopForever: true })
assert.ok(bytes, 'encode produced bytes')
assert.strictEqual(bytes[0], 0x47); assert.strictEqual(bytes[1], 0x49); assert.strictEqual(bytes[2], 0x46)
assert.strictEqual(bytes[bytes.length - 1], 0x3b)
const dec = decodeGifContainer(bytes)
assert.ok(dec, 'decode produced container')
assert.strictEqual(dec!.width, 4); assert.strictEqual(dec!.height, 3)
assert.strictEqual(dec!.frames.length, 2)
assert.deepStrictEqual(Array.from(dec!.frames[0].indices), Array.from(f1))
assert.deepStrictEqual(Array.from(dec!.frames[1].indices), Array.from(f2))
assert.strictEqual(dec!.frames[0].delayMs, 20)
assert.strictEqual(dec!.frames[1].delayMs, 50)
assert.strictEqual(dec!.frames[1].transparentIndex, 1)
assert.strictEqual(dec!.frames[0].transparentIndex, null)
// guards: empty frames, bad dimensions, index-count mismatch, bad palette
assert.strictEqual(encodeGifContainer({ width: 2, height: 2, palette, frames: [] }), null)
assert.strictEqual(encodeGifContainer({ width: 0, height: 2, palette, frames: [{ indices: f1, delayMs: 0 }] }), null)
assert.strictEqual(encodeGifContainer({ width: 4, height: 3, palette: Uint8Array.from([0, 0, 0]), frames: [{ indices: f1, delayMs: 0 }] }), null)
assert.strictEqual(encodeGifContainer({ width: 4, height: 3, palette, frames: [{ indices: Uint8Array.from([0, 1]), delayMs: 0 }] }), null)
assert.strictEqual(decodeGifContainer(Uint8Array.from([1, 2, 3])), null)
console.log('gif container: GIF89a assembly and parse round trip, delay/transparent and guards verified.')
