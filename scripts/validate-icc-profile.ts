// Headless validation of parseIccProfileBytes: the generalized ICC accessor
// that works for matrix-TRC profiles AND CLUT-only profiles (the CMYK parity
// gap — real CMYK print profiles carry no rXYZ matrix, so the matrix-only
// parser returned null for them). Fixtures: a generated sRGB v2 profile
// (matrix + TRC, no CLUT) and a synthetic CMYK profile carrying an A2B0 mft2
// CLUT (device->PCS) and a B2A0 mft1 CLUT (PCS->device, 8-bit — the encoding
// real SWOP-family profiles use). Shapes mirror real profiles verified against
// Little-CMS Type_LUT16_Read / Type_LUT8_Read (GRACoL2006 / USWebCoatedSWOP /
// RSWOP / lcms-test1 — every tag's byte total closes on its declared size).
import assert from 'node:assert/strict'
import { parseIccProfileBytes, parseMatrixRgbIcc, iccProfileClutFromBytes, proofRgbIcc, type Mat3 } from '../src/editor/engine/color-proof'
import { generateSrgbIccV2 } from '../src/editor/formats/srgb-icc'

const ascii = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) }
const u32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v >>> 0, false)
const aligned = (v: number) => (v + 3) & ~3

const corners2 = Array.from({ length: 8 }, (_, i) => [Math.floor(i / 4), Math.floor(i / 2) % 2, i % 2])
// 16-bit mft2 fixture (Type_LUT16_Read): 52-byte header, identity curves, u16 CLUT.
const buildMft2 = (pts = 2): Uint8Array => {
  const inCh = 3, outCh = 3, inE = 2, outE = 2
  const inCurves = inCh * inE * 2
  const clutBytes = outCh * Math.pow(pts, inCh) * 2
  const outCurves = outCh * outE * 2
  const d = new Uint8Array(52 + inCurves + clutBytes + outCurves)
  const dv = new DataView(d.buffer)
  ascii(d, 0, 'mft2')
  d[8] = inCh; d[9] = outCh; d[10] = pts; d[11] = 0
  for (let i = 0; i < 9; i++) dv.setInt32(12 + i * 4, i % 4 === 0 ? 65536 : 0, false)
  dv.setUint16(48, inE, false); dv.setUint16(50, outE, false)
  const ramp = (j: number, n: number) => (n > 1 ? Math.round((j / (n - 1)) * 65535) : 0)
  let pos = 52
  for (let ch = 0; ch < inCh; ch++) for (let j = 0; j < inE; j++) dv.setUint16(pos + (ch * inE + j) * 2, ramp(j, inE), false)
  pos += inCurves
  for (let i = 0; i < Math.pow(pts, inCh); i++) for (let c = 0; c < outCh; c++) dv.setUint16(pos + (i * outCh + c) * 2, Math.round(corners2[i][c] * 65535), false)
  pos += clutBytes
  for (let ch = 0; ch < outCh; ch++) for (let j = 0; j < outE; j++) dv.setUint16(pos + (ch * outE + j) * 2, ramp(j, outE), false)
  return d
}
// 8-bit mft1 fixture (Type_LUT8_Read): 48-byte header, fixed 256-entry u8 identity
// curves, u8 CLUT samples. B2A direction: 3 in / 4 out (CMYK device).
const buildMft1 = (pts = 2): Uint8Array => {
  const inCh = 3, outCh = 4
  const inCurves = inCh * 256
  const clutCount = outCh * Math.pow(pts, inCh)
  const outCurves = outCh * 256
  const d = new Uint8Array(48 + inCurves + clutCount + outCurves)
  const dv = new DataView(d.buffer)
  ascii(d, 0, 'mft1')
  d[8] = inCh; d[9] = outCh; d[10] = pts; d[11] = 0
  for (let i = 0; i < 9; i++) dv.setInt32(12 + i * 4, i % 4 === 0 ? 65536 : 0, false)
  let pos = 48
  for (let ch = 0; ch < inCh; ch++) for (let j = 0; j < 256; j++) d[pos + ch * 256 + j] = j
  pos += inCurves
  for (let i = 0; i < Math.pow(pts, inCh); i++) for (let c = 0; c < outCh; c++) d[pos + i * outCh + c] = Math.round((c < 3 ? corners2[i][c] : 1) * 255)
  pos += clutCount
  for (let ch = 0; ch < outCh; ch++) for (let j = 0; j < 256; j++) d[pos + ch * 256 + j] = j
  return d
}
const descTag = (name: string): Uint8Array => {
  const d = new Uint8Array(aligned(12 + name.length + 1))
  ascii(d, 0, 'desc')
  u32(d, 8, name.length + 1)
  ascii(d, 12, name)
  return d
}
const buildProfile = (deviceClass: string, tags: [string, Uint8Array][], illuminant = 'XYZ '): Uint8Array => {
  const header = aligned(128 + 4 + 12 * tags.length)
  let pos = header
  const offs = tags.map(([, data]) => { const o = pos; pos += aligned(data.length); return o })
  const out = new Uint8Array(pos)
  ascii(out, 16, deviceClass); ascii(out, 20, illuminant); ascii(out, 36, 'acsp')
  const dv = new DataView(out.buffer)
  dv.setUint32(128, tags.length, false)
  tags.forEach(([name], i) => { ascii(out, 132 + i * 12, name); dv.setUint32(136 + i * 12, offs[i], false); dv.setUint32(140 + i * 12, tags[i][1].length, false) })
  tags.forEach(([, data], i) => out.set(data, offs[i]))
  return out
}

// ---- generated sRGB v2: matrix + TRC, no CLUT ----
const srgb = generateSrgbIccV2()
const pRgb = parseIccProfileBytes(srgb, 'Test sRGB')
assert.notEqual(pRgb, null, 'generated sRGB parses')
assert.equal(pRgb!.deviceClass, 'RGB ', 'sRGB device class')
assert.notEqual(pRgb!.matrix, null, 'sRGB carries a matrix')
assert.notEqual(pRgb!.trc, null, 'sRGB carries r/g/b TRC')
assert.equal(pRgb!.clut, null, 'sRGB has no CLUT')
assert.equal(pRgb!.invClut, null, 'sRGB has no B2A CLUT')
assert.ok(pRgb!.name.length > 0, 'sRGB profile name parsed')
// regression guard: matrix-only parser and the generalized parser agree
const legacy = parseMatrixRgbIcc(srgb, 'Test sRGB')
assert.ok(legacy && pRgb!.matrix!.every((v, i) => Math.abs(v - legacy.matrix[i]) < 1e-9), 'matrix matches parseMatrixRgbIcc')

// ---- synthetic CMYK profile: A2B0 mft2 + B2A0 mft1 CLUTs, no matrix ----
const cmyk = buildProfile('CMYK', [['desc', descTag('Test CMYK')], ['A2B0', buildMft2()], ['B2A0', buildMft1()]], 'Lab ')
const pCmyk = parseIccProfileBytes(cmyk, 'fallback.icc')
assert.notEqual(pCmyk, null, 'CMYK CLUT-only profile parses')
assert.equal(pCmyk!.deviceClass, 'CMYK', 'CMYK device class')
assert.equal(pCmyk!.pcsIlluminant, 'Lab ', 'Lab PCS illuminant read from header offset 20')
assert.equal(pRgb!.pcsIlluminant, 'XYZ ', 'XYZ PCS illuminant for generated sRGB')
assert.equal(pCmyk!.matrix, null, 'CMYK profile has no matrix (the gap this closes)')
assert.equal(pCmyk!.trc, null, 'CMYK profile has no TRC tags')
assert.notEqual(pCmyk!.clut, null, 'CMYK profile CLUT parses')
assert.deepEqual(pCmyk!.clut!.grid, [2, 2, 2], 'CLUT grid')
assert.equal(pCmyk!.clut!.outCh, 3, 'A2B CLUT is 3-channel (PCS)')
assert.notEqual(pCmyk!.invClut, null, 'CMYK profile inverse CLUT (mft1 B2A0) parses')
assert.deepEqual(pCmyk!.invClut!.grid, [2, 2, 2], 'inverse CLUT grid')
assert.equal(pCmyk!.invClut!.outCh, 4, 'inverse CLUT is 4-channel (CMYK)')
assert.ok(Math.abs(pCmyk!.invClut!.data[0]) < 1e-9 && Math.abs(pCmyk!.invClut!.data[3] - 1) < 1e-9, 'inverse CLUT identity sample')
assert.equal(pCmyk!.name, 'Test CMYK', 'desc tag name wins over filename fallback')
// matrix-only parser must still reject it (documents the gap being closed)
assert.equal(parseMatrixRgbIcc(cmyk, 'x'), null, 'matrix-only parser rejects CMYK profile')
// direction behavior: default aToB returns the A2B mft2 tag; bToA the B2A mft1
assert.equal(iccProfileClutFromBytes(cmyk)!.outCh, 3, 'aToB default returns A2B (3 out)')
assert.equal(iccProfileClutFromBytes(cmyk, 'bToA')!.outCh, 4, 'bToA returns B2A (4 out)')
assert.equal(iccProfileClutFromBytes(cmyk, 'bToA')!.data.length, 4 * 8, 'bToA CLUT length = outCh*pts^inCh')

// ---- byte-offset cross-checks on the CMYK fixture (both directions) ----
{
  const view = new DataView(cmyk.buffer, cmyk.byteOffset, cmyk.byteLength)
  assert.equal(String.fromCharCode(cmyk[16], cmyk[17], cmyk[18], cmyk[19]), 'CMYK', 'device class at 16')
  assert.equal(String.fromCharCode(cmyk[36], cmyk[37], cmyk[38], cmyk[39]), 'acsp', 'acsp at 36')
  const count = view.getUint32(128, false)
  const tagAt = (name: string) => {
    for (let i = 0; i < count; i++) {
      const p = 132 + i * 12
      if (String.fromCharCode(cmyk[p], cmyk[p + 1], cmyk[p + 2], cmyk[p + 3]) === name) return { off: view.getUint32(p + 4, false), size: view.getUint32(p + 8, false) }
    }
    return null
  }
  const a2b0 = tagAt('A2B0')!
  assert.equal(String.fromCharCode(cmyk[a2b0.off], cmyk[a2b0.off + 1], cmyk[a2b0.off + 2], cmyk[a2b0.off + 3]), 'mft2', 'A2B0 data signature')
  assert.equal(cmyk[a2b0.off + 8], 3, 'A2B inCh at off+8')
  assert.equal(cmyk[a2b0.off + 10], 2, 'A2B CLUTpoints at off+10')
  const b2a0 = tagAt('B2A0')!
  assert.equal(String.fromCharCode(cmyk[b2a0.off], cmyk[b2a0.off + 1], cmyk[b2a0.off + 2], cmyk[b2a0.off + 3]), 'mft1', 'B2A0 data signature')
  assert.equal(cmyk[b2a0.off + 8], 3, 'B2A inCh at off+8')
  assert.equal(cmyk[b2a0.off + 9], 4, 'B2A outCh at off+9')
  assert.equal(cmyk[b2a0.off + 10], 2, 'B2A CLUTpoints at off+10')
  assert.equal(view.getInt32(b2a0.off + 12, false) / 65536, 1, 'B2A matrix[0] = 1.0 at off+12')
  // mft1 curves are fixed 256-entry u8 ramps right after the 48-byte header
  assert.equal(cmyk[b2a0.off + 48 + 200], 200, 'mft1 input curve identity at off+48')
  const clutStart = b2a0.off + 48 + 3 * 256
  assert.equal(cmyk[clutStart + 0 * 4 + 0], 0, 'mft1 CLUT sample (0,0,0)->C')
  assert.equal(cmyk[clutStart + 0 * 4 + 3], 255, 'mft1 CLUT sample (0,0,0)->K')
  const inv = pCmyk!.invClut!
  assert.ok(Math.abs(inv.data[4 * 4 + 1] - cmyk[clutStart + 4 * 4 + 1] / 255) < 1e-9, 'mft1 CLUT sample matches raw read')
}

// ---- invalid profiles ----
assert.equal(parseIccProfileBytes(new Uint8Array(200)), null, 'no acsp -> null')
assert.equal(parseIccProfileBytes(buildProfile('XYZ ', [['desc', descTag('x')]])), null, 'unknown device class -> null')

// ---- wiring regression: proofRgbIcc still resolves through the parsed matrix ----
const D50: Mat3 = pRgb!.matrix!
const proof = proofRgbIcc([0.5, 0.5, 0.5], D50, D50, false, pRgb!.trc, 'relative')
assert.ok(proof.rgb.every(v => v >= 0 && v <= 1), 'proof via parsed profile stays in range')

console.log('ICC profile accessor: RGB matrix+TRC, CMYK A2B mft2 + B2A mft1 CLUTs (parity gap closed), direction selection, byte-offset cross-checks, invalid rejection, proofRgbIcc wiring passed')