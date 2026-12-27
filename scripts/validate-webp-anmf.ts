import assert from 'node:assert'
import { encodeAnimatedWebP, decodeAnimatedWebP } from '../src/editor/animation/webp-anmf'

// Two frames: odd-length VP8L payload (tests padding), blend/dispose flags,
// offsets and a non-zero loop count with a colored background.
const frames = [
  { payload: Uint8Array.from([1, 2, 3]), kind: 'VP8L' as const, durationMs: 100, blend: true, x: 0, y: 0 },
  { payload: Uint8Array.from([9, 8, 7, 6, 5]), kind: 'VP8' as const, durationMs: 250, dispose: true, x: 4, y: 8 },
]
const bytes = encodeAnimatedWebP(frames, { width: 16, height: 12, loopCount: 3, background: [10, 20, 30, 255] })
assert.ok(bytes, 'encode produced bytes')
assert.strictEqual(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]), 'RIFF')
assert.strictEqual(String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]), 'WEBP')
const dec = decodeAnimatedWebP(bytes)
assert.ok(dec, 'decode produced container')
assert.strictEqual(dec!.width, 16); assert.strictEqual(dec!.height, 12)
assert.strictEqual(dec!.loopCount, 3, 'loop count')
assert.deepStrictEqual(dec!.background, [10, 20, 30, 255], 'background')
assert.strictEqual(dec!.frames.length, 2, 'frame count')
assert.deepStrictEqual(Array.from(dec!.frames[0].payload), [1, 2, 3], 'frame 0 payload (odd-length padded)')
assert.deepStrictEqual(Array.from(dec!.frames[1].payload), [9, 8, 7, 6, 5], 'frame 1 payload')
assert.strictEqual(dec!.frames[0].kind, 'VP8L'); assert.strictEqual(dec!.frames[1].kind, 'VP8')
assert.strictEqual(dec!.frames[0].durationMs, 100, 'frame 0 hold time')
assert.strictEqual(dec!.frames[1].durationMs, 250, 'frame 1 hold time')
assert.strictEqual(dec!.frames[0].blend, true, 'frame 0 blend')
assert.strictEqual(dec!.frames[1].dispose, true, 'frame 1 dispose')
assert.strictEqual(dec!.frames[0].dispose, false, 'frame 0 no dispose')
assert.strictEqual(dec!.frames[1].x, 4); assert.strictEqual(dec!.frames[1].y, 8, 'frame 1 offsets')
// Guards: empty frames, zero dims, empty payload, negative duration, bad RIFF.
assert.strictEqual(encodeAnimatedWebP([], { width: 4, height: 4 }), null, 'empty frames')
assert.strictEqual(encodeAnimatedWebP(frames, { width: 0, height: 4 }), null, 'zero width')
assert.strictEqual(encodeAnimatedWebP([{ payload: new Uint8Array(0), kind: 'VP8L', durationMs: 0 }], { width: 4, height: 4 }), null, 'empty payload')
assert.strictEqual(encodeAnimatedWebP([{ payload: Uint8Array.from([1]), kind: 'VP8L', durationMs: -1 }], { width: 4, height: 4 }), null, 'negative duration')
assert.strictEqual(decodeAnimatedWebP(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), null, 'bad RIFF header')
console.log('webp anmf: RIFF/ANIM/ANMF assembly, padding, flags, offsets, loop/background and guards verified.')
