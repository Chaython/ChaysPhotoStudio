// Headless validation of decodeIff in src/editor/formats/legacy-raster.ts
// (ANIM/ILBM/PBM). The raw() helper is canvas-free, so the decode is pure.
import assert from 'node:assert/strict'
import { decodeIff } from '../src/editor/formats/legacy-raster'

const be32 = (b: Uint8Array, o: number, v: number) => { b[o] = (v >>> 24) & 255; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255 }
const be16 = (b: Uint8Array, o: number, v: number) => { b[o] = (v >> 8) & 255; b[o + 1] = v & 255 }

// Build a minimal 2x1 ILBM: planes=1, masking=0, transparent=0, CMAP red/green.
// body is the raw plane bytes (or ByteRun1 when compressed). Returns the buffer.
function ilbm(compression: number, body: Uint8Array, totalPad = 0): Uint8Array {
  const bmhdLen = 20, cmapLen = 6
  const size = 12 + (8 + bmhdLen) + (8 + cmapLen) + (8 + body.length) + totalPad
  const b = new Uint8Array(size)
  b.set([0x46, 0x4f, 0x52, 0x4d], 0) // FORM
  be32(b, 4, size - 8)
  b.set([0x49, 0x4c, 0x42, 0x4d], 8) // ILBM
  let p = 12
  b.set([0x42, 0x4d, 0x48, 0x44], p); be32(b, p + 4, bmhdLen)
  be16(b, p + 8, 2); be16(b, p + 10, 1) // w=2, h=1
  b[p + 16] = 1; b[p + 17] = 0; b[p + 18] = compression // planes, masking, compression
  be16(b, p + 20, 0) // transparent
  p += 8 + bmhdLen
  b.set([0x43, 0x4d, 0x41, 0x50], p); be32(b, p + 4, cmapLen)
  b.set([255, 0, 0, 0, 255, 0], p + 8) // palette: red, green
  p += 8 + cmapLen
  b.set([0x42, 0x4f, 0x44, 0x59], p); be32(b, p + 4, body.length)
  b.set(body, p + 8)
  return b
}

// Uncompressed ILBM: plane byte 0x40 -> pixel0 idx0 (red), pixel1 idx1 (green).
{
  const img = decodeIff(ilbm(0, new Uint8Array([0x40])))
  assert.strictEqual(img.width, 2, 'width')
  assert.strictEqual(img.height, 1, 'height')
  assert.deepStrictEqual(Array.from(img.rgba), [255, 0, 0, 255, 0, 255, 0, 255], 'ILBM decodes via CMAP')
}

// ByteRun1 literal (compression=1): n=1 copies the next 2 bytes verbatim.
{
  const img = decodeIff(ilbm(1, new Uint8Array([1, 0x40, 0x00])))
  assert.deepStrictEqual(Array.from(img.rgba), [255, 0, 0, 255, 0, 255, 0, 255], 'ByteRun1 literal decodes')
}

// ByteRun1 repeat (compression=1): n=255 repeats the next byte twice.
{
  const img = decodeIff(ilbm(1, new Uint8Array([255, 0x40])))
  assert.deepStrictEqual(Array.from(img.rgba), [255, 0, 0, 255, 0, 255, 0, 255], 'ByteRun1 repeat decodes')
}

// ANIM: a FORM/ILBM nested inside a FORM/ANIM is found as the key frame.
{
  const inner = ilbm(0, new Uint8Array([0x40]))
  const total = 12 + inner.length
  const b = new Uint8Array(total)
  b.set([0x46, 0x4f, 0x52, 0x4d], 0); be32(b, 4, total - 8)
  b.set([0x41, 0x4e, 0x49, 0x4d], 8) // ANIM
  b.set(inner, 12)
  const img = decodeIff(b)
  assert.deepStrictEqual(Array.from(img.rgba), [255, 0, 0, 255, 0, 255, 0, 255], 'ANIM finds the ILBM key frame')
}

// Guards.
assert.throws(() => decodeIff(new Uint8Array(8)), /Not an IFF FORM/, 'a short/bad-magic buffer throws')
{
  const b = new Uint8Array(12)
  b.set([0x46, 0x4f, 0x52, 0x4d], 0) // FORM
  b.set([0x58, 0x58, 0x58, 0x58], 8) // unknown form type
  assert.throws(() => decodeIff(b), /Unsupported IFF FORM/, 'an unknown FORM type throws')
}

console.log('iff: decodeIff ILBM via CMAP, ByteRun1 literal/repeat, ANIM key-frame search, and FORM/dimension guards verified.')