// Headless validation of the BMP codec round-trip: encodeBmp in
// src/editor/formats/encoders.ts and decodeBmp in src/editor/formats/decoders.ts.
import assert from 'node:assert/strict'
import { encodeBmp } from '../src/editor/formats/encoders'
import { decodeBmp } from '../src/editor/formats/decoders'

// keepAlpha with a translucent pixel writes 32-bit BGRA; the decoder reproduces
// the image exactly.
{
  const rgba = new Uint8ClampedArray([255, 0, 0, 128, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
  const bmp = encodeBmp(rgba, 2, 2)
  assert.ok(bmp[0] === 0x42 && bmp[1] === 0x4d, 'the BM magic')
  assert.strictEqual(new DataView(bmp.buffer).getUint16(28, true), 32, '32-bit with alpha')
  const img = decodeBmp(bmp)
  assert.deepStrictEqual(Array.from(img.rgba), Array.from(rgba), 'keepAlpha round-trips exactly')
}

// An opaque image with keepAlpha false writes 24-bit BGR (no alpha channel).
{
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255])
  const bmp = encodeBmp(rgba, 2, 2, { keepAlpha: false, bg: [255, 255, 255] })
  assert.strictEqual(new DataView(bmp.buffer).getUint16(28, true), 24, '24-bit without alpha')
  const img = decodeBmp(bmp)
  assert.deepStrictEqual(Array.from(img.rgba.slice(0, 4)), [255, 0, 0, 255], 'opaque red preserved')
}

console.log('bmp: encodeBmp 32-bit keepAlpha exact round-trip and 24-bit opaque output verified.')