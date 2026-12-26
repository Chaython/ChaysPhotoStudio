// Headless validation of decodeIco in src/editor/formats/decoders.ts: the
// directory guards, the PNG-entry decoder guard and a minimal 32bpp icon DIB
// decode, all pure byte parsing.
import assert from 'node:assert/strict'
import { decodeIco } from '../src/editor/formats/decoders'

await assert.rejects(() => decodeIco(Uint8Array.from([0, 0, 1, 0, 1, 0]).slice(0, 4)), /Truncated ICO file/, 'a short file is refused')
await assert.rejects(() => decodeIco(Uint8Array.from([0, 0, 0, 0, 0, 0])), /Not an ICO\/CUR file/, 'a wrong type is refused')
await assert.rejects(() => decodeIco(Uint8Array.from([0, 0, 1, 0, 0, 0])), /ICO contains no images/, 'an empty directory is refused')

function directory(offset: number): Uint8Array {
  const bytes = new Uint8Array(22)
  const view = new DataView(bytes.buffer)
  view.setUint16(0, 0, true)
  view.setUint16(2, 1, true)
  view.setUint16(4, 1, true)
  bytes[6] = 2
  bytes[7] = 2
  view.setUint16(12, 32, true)
  view.setUint32(18, offset, true)
  return bytes
}

await assert.rejects(() => decodeIco(directory(9999)), /Corrupt ICO entry offsets/, 'an out-of-range entry offset is refused')

{
  // A PNG signature at the entry offset needs the runtime image decoder.
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
  const file = new Uint8Array(22 + png.length)
  file.set(directory(22), 0)
  file.set(png, 22)
  await assert.rejects(() => decodeIco(file), /Could not decode the PNG image inside this ICO/, 'the PNG entry needs a runtime decoder')
}

{
  // A minimal 32bpp icon DIB: header, two bottom-up BGRA rows and an AND mask.
  const dib = new Uint8Array(40 + 16 + 8)
  const view = new DataView(dib.buffer)
  view.setUint32(0, 40, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, 4, true)
  view.setUint16(12, 1, true)
  view.setUint16(14, 32, true)
  for (let i = 0; i < 16; i++) dib[40 + i] = i % 4 === 2 ? 255 : 0
  const file = new Uint8Array(22 + dib.length)
  file.set(directory(22), 0)
  file.set(dib, 22)
  const raw = await decodeIco(file)
  assert.strictEqual(raw.width, 2, 'the icon width')
  assert.strictEqual(raw.height, 2, 'the icon height')
  assert.strictEqual(raw.rgba.length, 16, 'four RGBA pixels')
  assert.strictEqual(raw.rgba[0], 255, 'the red channel')
  assert.strictEqual(raw.rgba[1], 0, 'the green channel')
  assert.strictEqual(raw.rgba[3], 255, 'an all-zero AND mask is opaque')
}

console.log('ico: decodeIco directory guards, the PNG decoder guard and a minimal 32bpp icon DIB decode verified.')