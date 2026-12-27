// Headless validation of the GIMP asset-import guards:
// parseGbr's documented safety limits (header size, dimensions, pixel
// format, truncation) and detectPatternFormat's format discrimination.
// Both fire before any canvas work, so no DOM is required.
import assert from 'node:assert/strict'
import { parseGbr } from '../src/editor/plugins/gimp-assets'
import { detectPatternFormat } from '../src/editor/plugins/gimp-patterns'

interface GbrOpts { headerSize?: number; version?: number; width?: number; height?: number; depth?: number; magic?: string; byteLength?: number }
const gbr = (opts: GbrOpts = {}): ArrayBuffer => {
  const len = opts.byteLength ?? 64
  const buf = new ArrayBuffer(len)
  const v = new DataView(buf)
  v.setUint32(0, opts.headerSize ?? 29, false)
  v.setUint32(4, opts.version ?? 2, false)
  v.setUint32(8, opts.width ?? 1, false)
  v.setUint32(12, opts.height ?? 1, false)
  v.setUint32(16, opts.depth ?? 1, false)
  if (len >= 24) {
    const magic = opts.magic ?? 'GIMP'
    const view = new Uint8Array(buf)
    for (let i = 0; i < 4; i++) view[20 + i] = magic.charCodeAt(i)
  }
  v.setUint32(24, 10, false)
  return buf
}

// Header truncation is the first check.
assert.throws(() => parseGbr(new ArrayBuffer(20)), /Truncated GIMP brush header/, 'a 20-byte buffer is truncated')

// Magic and version gate the parse.
assert.throws(() => parseGbr(gbr({ magic: 'XXXX' })), /Unsupported GIMP brush header\/version/, 'a non-GIMP magic is rejected')
assert.throws(() => parseGbr(gbr({ version: 4 })), /Unsupported GIMP brush header\/version/, 'version 4 is rejected')

// Header size must sit within [29, min(byteLength, 4096)].
assert.throws(() => parseGbr(gbr({ headerSize: 10 })), /Invalid GIMP brush header size/, 'a header smaller than 29 bytes is rejected')
assert.throws(() => parseGbr(gbr({ headerSize: 100000, byteLength: 40 })), /Invalid GIMP brush header size/, 'a header larger than the file is rejected')

// Dimensions gate the pixel decode.
assert.throws(() => parseGbr(gbr({ width: 0 })), /GIMP brush dimensions exceed safety limits/, 'a zero width is rejected')
assert.throws(() => parseGbr(gbr({ width: 8193 })), /GIMP brush dimensions exceed safety limits/, 'width above 8192 is rejected')
assert.throws(() => parseGbr(gbr({ width: 4097, height: 4096 })), /GIMP brush dimensions exceed safety limits/, 'over 16.7 megapixels is rejected')

// Pixel formats: v2 accepts 1 (gray) and 4 (RGBA); v3 only 18 (gray half).
assert.throws(() => parseGbr(gbr({ version: 2, depth: 2 })), /Unsupported GIMP brush pixel format 2/, 'v2 depth 2 is rejected')
assert.throws(() => parseGbr(gbr({ version: 3, depth: 4 })), /Unsupported GIMP brush pixel format 4/, 'v3 depth 4 is rejected')
assert.throws(() => parseGbr(gbr({ version: 3, depth: 18, byteLength: 30 })), /Truncated GIMP brush pixels/, 'a half-float brush shorter than its pixels is rejected')
assert.throws(() => parseGbr(gbr({ width: 2, height: 2, byteLength: 32 })), /Truncated GIMP brush pixels/, 'two-by-two gray pixels need four bytes')

// Pattern format detection: GIMP version 1 + GPAT magic, Photoshop 8BIM,
// Photoshop version 1/2, and unknown for anything else.
{
  const gimpBuf = new ArrayBuffer(24)
  new DataView(gimpBuf).setUint32(4, 1, false)
  const gview = new Uint8Array(gimpBuf)
  for (let i = 0; i < 4; i++) gview[20 + i] = 'GPAT'.charCodeAt(i)
  assert.equal(detectPatternFormat(gimpBuf), 'gimp', 'version 1 with GPAT magic is a GIMP pattern')
}
{
  const psBuf = new ArrayBuffer(8)
  const pview = new Uint8Array(psBuf)
  for (let i = 0; i < 4; i++) pview[i] = '8BIM'.charCodeAt(i)
  assert.equal(detectPatternFormat(psBuf), 'photoshop', 'an 8BIM signature is Photoshop')
}
{
  const v1 = new ArrayBuffer(6)
  new DataView(v1).setUint16(0, 1, false)
  assert.equal(detectPatternFormat(v1), 'photoshop', 'version 1 without a signature is Photoshop')
}
{
  const v2 = new ArrayBuffer(6)
  new DataView(v2).setUint16(0, 2, false)
  assert.equal(detectPatternFormat(v2), 'photoshop', 'version 2 without a signature is Photoshop')
}
assert.equal(detectPatternFormat(new ArrayBuffer(4)), 'unknown', 'a four-byte buffer is unknown')
{
  const odd = new ArrayBuffer(24)
  new DataView(odd).setUint32(4, 2, false)
  const oview = new Uint8Array(odd)
  for (let i = 0; i < 4; i++) oview[20 + i] = 'XXXX'.charCodeAt(i)
  assert.equal(detectPatternFormat(odd), 'unknown', 'a wrong version and magic is unknown')
}

console.log('gimp-asset-guards: GBR header/dimension/format/truncation limits and pattern format detection verified.')