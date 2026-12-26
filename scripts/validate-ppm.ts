// Headless validation of the PPM (P6) codec round-trip: encodePpm in
// src/editor/formats/encoders.ts and decodePnm in src/editor/formats/decoders.ts.
import assert from 'node:assert/strict'
import { encodePpm } from '../src/editor/formats/encoders'
import { decodePnm } from '../src/editor/formats/decoders'

// An opaque image round-trips through P6 (PPM stores RGB; the decoder reports
// alpha 255), preserving width/height and every channel.
{
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
  const ppm = encodePpm(rgba, 2, 2, [0, 0, 0])
  assert.strictEqual(new TextDecoder().decode(ppm.slice(0, 3)), 'P6\n', 'the P6 magic')
  const img = decodePnm(ppm)
  assert.strictEqual(img.width, 2, 'width')
  assert.strictEqual(img.height, 2, 'height')
  assert.deepStrictEqual(Array.from(img.rgba), Array.from(rgba), 'opaque channels round-trip')
}

// Translucent pixels composite over the background color (alpha 128/255 red over
// white gives 255,127,127); PPM carries no alpha so the decoder reports 255.
{
  const rgba = new Uint8ClampedArray([255, 0, 0, 128, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255])
  const img = decodePnm(encodePpm(rgba, 2, 2, [255, 255, 255]))
  assert.deepStrictEqual(Array.from(img.rgba.slice(0, 4)), [255, 127, 127, 255], 'translucent red over white')
}

console.log('ppm: encodePpm P6 magic, opaque round-trip, and translucent alpha compositing over the background verified.')