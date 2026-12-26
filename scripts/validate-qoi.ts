// Headless validation of the QOI codec round-trip: encodeQoi in
// src/editor/formats/encoders.ts and decodeQoi in src/editor/formats/decoders.ts.
import assert from 'node:assert/strict'
import { encodeQoi } from '../src/editor/formats/encoders'
import { decodeQoi } from '../src/editor/formats/decoders'

// QOI is lossless for RGBA; the decoder reproduces every channel exactly.
{
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 12, 34, 56, 200])
  const qoi = encodeQoi(rgba, 2, 2)
  assert.strictEqual(String.fromCharCode(qoi[0], qoi[1], qoi[2], qoi[3]), 'qoif', 'the qoif magic')
  const view = new DataView(qoi.buffer, qoi.byteOffset, qoi.byteLength)
  assert.strictEqual(view.getUint32(4), 2, 'width header')
  assert.strictEqual(view.getUint32(8), 2, 'height header')
  const img = decodeQoi(qoi)
  assert.strictEqual(img.width, 2, 'decoded width')
  assert.strictEqual(img.height, 2, 'decoded height')
  assert.deepStrictEqual(Array.from(img.rgba), Array.from(rgba), 'QOI round-trips exactly')
}

// A single pixel round-trips too.
{
  const rgba = new Uint8ClampedArray([9, 8, 7, 6])
  const img = decodeQoi(encodeQoi(rgba, 1, 1))
  assert.strictEqual(img.width, 1, 'single pixel width')
  assert.deepStrictEqual(Array.from(img.rgba), Array.from(rgba), 'single pixel round-trips')
}

// A truncated or wrong-magic buffer is rejected.
assert.throws(() => decodeQoi(new Uint8Array(4)), /Truncated QOI file/, 'a truncated buffer throws')
assert.throws(() => decodeQoi(new TextEncoder().encode('XXXX0000000000000200')), /Not a QOI file/, 'a bad magic throws')

console.log('qoi: encodeQoi/decodeQoi round-trip exact (RGBA preserved), qoif magic + width/height headers, single-pixel, and truncation/bad-magic rejection verified.')