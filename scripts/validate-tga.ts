// Headless validation of the TGA codec round-trip: encodeTga in
// src/editor/formats/encoders.ts and decodeTga in src/editor/formats/decoders.ts.
import assert from 'node:assert/strict'
import { encodeTga } from '../src/editor/formats/encoders'
import { decodeTga } from '../src/editor/formats/decoders'

// keepAlpha with a translucent pixel writes 32-bit BGR(A); the decoder flips
// bottom-up back to top-down and reproduces the image exactly.
{
  const rgba = new Uint8ClampedArray([255, 0, 0, 128, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
  const tga = encodeTga(rgba, 2, 2, { rle: false })
  assert.strictEqual(tga[2], 2, 'uncompressed true-color image type')
  assert.strictEqual(tga[16], 32, '32-bit with alpha')
  const img = decodeTga(tga)
  assert.deepStrictEqual(Array.from(img.rgba), Array.from(rgba), 'keepAlpha round-trips exactly')
}

// An opaque image with keepAlpha false writes 24-bit BGR (no alpha channel).
{
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255])
  const tga = encodeTga(rgba, 2, 2, { rle: false, keepAlpha: false, bg: [255, 255, 255] })
  assert.strictEqual(tga[16], 24, '24-bit without alpha')
  const img = decodeTga(tga)
  assert.deepStrictEqual(Array.from(img.rgba.slice(0, 4)), [255, 0, 0, 255], 'opaque red preserved')
}

console.log('tga: encodeTga 32-bit keepAlpha exact round-trip and 24-bit opaque output verified.')