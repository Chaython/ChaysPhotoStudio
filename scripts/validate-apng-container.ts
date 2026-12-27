import assert from 'node:assert'
import { encodeApngContainer, decodeApngContainer } from '../src/editor/animation/apng-container'

const palette = Uint8Array.from([0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 255, 0])
const f1 = Uint8Array.from([0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3])
const f2 = Uint8Array.from([3, 2, 1, 0, 3, 2, 1, 0, 3, 2, 1, 0])
const bytes = encodeApngContainer({ width: 4, height: 3, palette, frames: [
  { indices: f1, delayMs: 20 }, { indices: f2, delayMs: 50, disposeOp: 1, blendOp: 1 },
] }, { loopForever: true })
assert.ok(bytes, 'encode produced bytes')
assert.strictEqual(bytes[0], 137); assert.strictEqual(bytes[1], 80); assert.strictEqual(bytes[2], 78); assert.strictEqual(bytes[3], 71)
const dec = decodeApngContainer(bytes)
assert.ok(dec, 'decode produced container')
assert.strictEqual(dec!.width, 4); assert.strictEqual(dec!.height, 3)
assert.strictEqual(dec!.frames.length, 2)
assert.deepStrictEqual(Array.from(dec!.frames[0].indices), Array.from(f1))
assert.deepStrictEqual(Array.from(dec!.frames[1].indices), Array.from(f2))
assert.strictEqual(dec!.frames[0].delayMs, 20)
assert.strictEqual(dec!.frames[1].delayMs, 50)
assert.strictEqual(dec!.frames[1].disposeOp, 1)
assert.strictEqual(dec!.frames[1].blendOp, 1)
assert.strictEqual(dec!.frames[0].disposeOp, 0)
assert.strictEqual(dec!.frames[0].blendOp, 0)
// guards: empty frames, bad dimensions, index-count mismatch, bad signature
assert.strictEqual(encodeApngContainer({ width: 2, height: 2, palette, frames: [] }), null)
assert.strictEqual(encodeApngContainer({ width: 0, height: 2, palette, frames: [{ indices: f1, delayMs: 0 }] }), null)
assert.strictEqual(encodeApngContainer({ width: 4, height: 3, palette, frames: [{ indices: Uint8Array.from([0, 1]), delayMs: 0 }] }), null)
assert.strictEqual(decodeApngContainer(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8])), null)
console.log('apng container: APNG assembly and parse round trip, delay/dispose/blend and guards verified.')
