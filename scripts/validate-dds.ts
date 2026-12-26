// Headless validation of decodeDds in src/editor/formats/legacy-raster.ts.
// The DX10 bgra8 path and the header/dimension/format guards are pure (the raw
// helper wraps the rgba array without a canvas).
import assert from 'node:assert/strict'
import { decodeDds } from '../src/editor/formats/legacy-raster'

// A DX10 bgra8 (DXGI 87) 2x2 image decodes each pixel to the right RGBA.
{
  const b = new Uint8Array(164)
  b.set([0x44, 0x44, 0x53, 0x20], 0) // 'DDS '
  const v = new DataView(b.buffer)
  v.setUint32(4, 124, true) // header size
  v.setUint32(12, 2, true) // height
  v.setUint32(16, 2, true) // width
  v.setUint32(76, 32, true) // pixel format size
  v.setUint32(80, 0, true) // pixel format flags
  b.set([0x44, 0x58, 0x31, 0x30], 84) // 'DX10'
  v.setUint32(128, 87, true) // DXGI_FORMAT_B8G8R8A8_UNORM = 87 -> bgra8
  // bgra8 stores B,G,R,A; pixel0 red, pixel1 green, pixel2 blue, pixel3 white
  b.set([0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 0, 0, 0, 255], 148)
  const img = decodeDds(b)
  assert.strictEqual(img.width, 2, 'width')
  assert.strictEqual(img.height, 2, 'height')
  assert.deepStrictEqual(Array.from(img.rgba), [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 255], 'bgra8 decodes to RGBA')
}

// Header guards.
assert.throws(() => decodeDds(new Uint8Array(8)), /Not a DDS file/, 'a short/bad-magic buffer throws')
{
  const b = new Uint8Array(128)
  b.set([0x44, 0x44, 0x53, 0x20], 0) // 'DDS ' magic, but header size 0
  assert.throws(() => decodeDds(b), /Invalid DDS header/, 'a wrong header size throws')
}

console.log('dds: decodeDds DX10 bgra8 (DXGI 87) decodes B,G,R,A to RGBA exactly, plus short-buffer and header-size guards.')