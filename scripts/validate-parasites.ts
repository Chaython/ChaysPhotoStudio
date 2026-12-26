// Headless validation of the GIMP parasite helpers in
// src/editor/plugins/gimp-metadata.ts (parseGimpParasites, createGimpParasite,
// findGimpParasite). Pure; the module has no imports.
import assert from 'node:assert/strict'
import { parseGimpParasites, createGimpParasite, findGimpParasite, DEFAULT_METADATA_OPTIONS, GIMP_PARASITE_NAMES, parseExif, parsePngTextChunks, serializeExif, extractMetadataFromImage } from '../src/editor/plugins/gimp-metadata'

// Pack [name, flags, data] records into the wire layout the parser expects:
// u32 nameLen, name bytes, u32 flags, u32 dataLen, data bytes.
function buildParasites(entries: [string, number, number[]][]): ArrayBuffer {
  let total = 0
  for (const [n, , d] of entries) total += 4 + new TextEncoder().encode(n).length + 4 + 4 + d.length
  const buf = new ArrayBuffer(total)
  const view = new DataView(buf)
  const bytes = new Uint8Array(buf)
  let o = 0
  for (const [name, flags, data] of entries) {
    const nameBytes = new TextEncoder().encode(name)
    view.setUint32(o, nameBytes.length); o += 4
    bytes.set(nameBytes, o); o += nameBytes.length
    view.setUint32(o, flags); o += 4
    view.setUint32(o, data.length); o += 4
    bytes.set(data, o); o += data.length
  }
  return buf
}

// parseGimpParasites decodes every record in order.
{
  const ps = parseGimpParasites(buildParasites([['gimp-brush', 1, [1, 2, 3]], ['xmp', 0, [9]]]))
  assert.strictEqual(ps.length, 2, 'two parasites parsed')
  assert.deepStrictEqual(ps.map(p => p.name), ['gimp-brush', 'xmp'], 'names in order')
  assert.deepStrictEqual(ps.map(p => p.flags), [1, 0], 'flags per record')
  assert.deepStrictEqual(Array.from(ps[0].data), [1, 2, 3], 'first record data')
}

// A buffer too small to hold a full header yields no parasites.
assert.deepStrictEqual(parseGimpParasites(new ArrayBuffer(4)), [], 'empty buffer -> no parasites')

// createGimpParasite builds a record; flags default to 0.
{
  const p = createGimpParasite('test', new Uint8Array([7, 8]), 5)
  assert.strictEqual(p.name, 'test', 'name preserved')
  assert.strictEqual(p.flags, 5, 'explicit flags')
  assert.deepStrictEqual(Array.from(p.data), [7, 8], 'data preserved')
  assert.strictEqual(createGimpParasite('t', new Uint8Array()).flags, 0, 'flags default to 0')
}

// findGimpParasite matches by name and returns undefined when absent.
{
  const ps = parseGimpParasites(buildParasites([['gimp-brush', 1, [1]], ['xmp', 0, [9]]]))
  assert.strictEqual(findGimpParasite(ps, 'xmp')?.flags, 0, 'found by name')
  assert.strictEqual(findGimpParasite(ps, 'nope'), undefined, 'missing name -> undefined')
}

// Export defaults and the GIMP parasite-name table.
assert.strictEqual(DEFAULT_METADATA_OPTIONS.includeExif, true, 'exif on by default')
assert.strictEqual(DEFAULT_METADATA_OPTIONS.includeParasites, false, 'parasites off by default')
assert.strictEqual(GIMP_PARASITE_NAMES.LAYER_POSITION, 'gimp-layer-position', 'layer position parasite name')
assert.strictEqual(GIMP_PARASITE_NAMES.PARASITE_LIST, 'gimp-parasite-list', 'parasite list name')

// Binary guards: too-short buffers yield null, non-PNG yields no chunks.
assert.strictEqual(parseExif(new ArrayBuffer(4)), null, 'a too-short EXIF buffer is null')
assert.strictEqual(parseExif(new ArrayBuffer(0)), null, 'an empty EXIF buffer is null')

// parseExif navigation fixtures (fixed: raw-byte Exif\0\0 check, APP1 payload
// offset 4, IFD0 offsets relative to the TIFF header start). One IFD0 entry:
// orientation (tag 0x0112, SHORT) with its value at an absolute buffer offset
// (the parser's pre-existing simplified value reading).
function buildExif(opts: { be?: boolean; app1?: boolean; badMagic?: boolean }): ArrayBuffer {
  const le = !opts.be
  const body = new ArrayBuffer(34)
  const v = new DataView(body)
  new Uint8Array(body).set([0x45, 0x78, 0x69, 0x66, 0, 0], 0) // "Exif\0\0"
  v.setUint16(6, le ? 0x4949 : 0x4D4D, le) // endian mark
  v.setUint16(8, opts.badMagic ? 0x2b : 0x2a, le) // magic 42
  v.setUint32(10, 8, le) // IFD0 offset relative to the TIFF header
  v.setUint16(14, 1, le) // one entry
  v.setUint16(16, 0x0112, le) // orientation
  v.setUint16(18, 3, le) // SHORT
  v.setUint32(20, 1, le)
  v.setUint32(24, 28 + (opts.app1 ? 4 : 0), le) // absolute value offset
  v.setUint16(28, 1, le) // orientation = 1
  v.setUint32(30, 0, le) // no next IFD
  if (!opts.app1) return body
  const out = new ArrayBuffer(4 + 34)
  const ov = new DataView(out)
  ov.setUint16(0, 0xffe1, false) // APP1 marker
  ov.setUint16(2, 2 + 34, false) // segment length
  new Uint8Array(out).set(new Uint8Array(body), 4)
  return out
}
assert.deepStrictEqual(parseExif(buildExif({})), { orientation: 1 }, 'raw little-endian EXIF parses')
assert.deepStrictEqual(parseExif(buildExif({ app1: true })), { orientation: 1 }, 'JPEG APP1-wrapped EXIF parses')
assert.deepStrictEqual(parseExif(buildExif({ be: true })), { orientation: 1 }, 'big-endian EXIF parses')
assert.strictEqual(parseExif(buildExif({ badMagic: true })), null, 'a bad TIFF magic yields null')
assert.strictEqual(parseExif(new ArrayBuffer(8)), null, 'an eight-zero buffer yields null')
assert.deepStrictEqual(parsePngTextChunks(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).buffer), {}, 'a non-PNG buffer yields no text chunks')
assert.deepStrictEqual(parsePngTextChunks(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer), {}, 'a signature-only PNG yields no text chunks')
{
  // A minimal PNG carrying one tEXt chunk: keyword NUL text, CRC unchecked.
  const enc = new TextEncoder()
  const kw = enc.encode('Software')
  const tx = enc.encode('Test')
  const body = new Uint8Array(kw.length + 1 + tx.length)
  body.set(kw, 0)
  body[kw.length] = 0
  body.set(tx, kw.length + 1)
  const buf = new ArrayBuffer(8 + 12 + body.length + 4)
  const u8 = new Uint8Array(buf)
  u8.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  new DataView(buf).setUint32(8, body.length)
  u8.set([0x74, 0x45, 0x58, 0x74], 12) // 'tEXt'
  u8.set(body, 16)
  assert.deepStrictEqual(parsePngTextChunks(buf), { Software: 'Test' }, 'a tEXt chunk decodes keyword and text')
}

// serializeExif is a stub that emits an empty buffer.
assert.strictEqual(serializeExif({} as never).byteLength, 0, 'serializeExif emits an empty buffer')

// extractMetadataFromImage runs the pure parsers over a File or buffer.
{
  const garbage = new ArrayBuffer(16)
  const meta = await extractMetadataFromImage(garbage)
  assert.strictEqual(meta.exif, undefined, 'garbage carries no exif')
  assert.strictEqual(meta.xmp, undefined, 'garbage carries no xmp')
  assert.deepStrictEqual(meta.pngText, {}, 'garbage carries no png text')
}
{
  const off = await extractMetadataFromImage(new ArrayBuffer(16), { parseExif: false, parseXmp: false, parsePngText: false })
  assert.deepStrictEqual(off, {}, 'disabling every parser yields an empty record')
}
{
  // A PNG with a tEXt chunk flows through the File path.
  const body = new TextEncoder().encode('Software\u0000Test')
  const buf = new ArrayBuffer(8 + 12 + body.length)
  const u8 = new Uint8Array(buf)
  u8.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  new DataView(buf).setUint32(8, body.length)
  u8.set([0x74, 0x45, 0x58, 0x74], 12)
  u8.set(body, 16)
  const fileMeta = await extractMetadataFromImage(new File([buf], 'x.png'))
  assert.deepStrictEqual(fileMeta.pngText, { Software: 'Test' }, 'the tEXt chunk flows through the File path')
}

console.log('metadata: parseGimpParasites record decoding, createGimpParasite defaults, findGimpParasite name lookup, export defaults, parasite names, EXIF/PNG guards and extractMetadataFromImage File/buffer paths verified.')
