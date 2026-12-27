// Headless validation of parseIccProfileBytes: the generalized ICC accessor
// that works for matrix-TRC profiles AND CLUT-only profiles (the CMYK parity
// gap — real CMYK print profiles carry no rXYZ matrix, so the matrix-only
// parser returned null for them). Fixtures: a generated sRGB v2 profile
// (matrix + TRC, no CLUT) and a synthetic CMYK profile with an A2B0 mft2 CLUT
// (no matrix). The CLUT-only shape mirrors real profiles verified against
// Little-CMS Type_LUT16_Read (GRACoL2006 / USWebCoatedSWOP / RSWOP).
import assert from 'node:assert/strict'
import { parseIccProfileBytes, parseMatrixRgbIcc, proofRgbIcc, type Mat3 } from '../src/editor/engine/color-proof'
import { generateSrgbIccV2 } from '../src/editor/formats/srgb-icc'

const ascii = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) }
const u32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v >>> 0, false)
const aligned = (v: number) => (v + 3) & ~3

const corners2 = Array.from({ length: 8 }, (_, i) => [Math.floor(i / 4), Math.floor(i / 2) % 2, i % 2])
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
const descTag = (name: string): Uint8Array => {
  const d = new Uint8Array(aligned(12 + name.length + 1))
  ascii(d, 0, 'desc')
  u32(d, 8, name.length + 1)
  ascii(d, 12, name)
  return d
}
const buildProfile = (deviceClass: string, tags: [string, Uint8Array][]): Uint8Array => {
  const header = aligned(128 + 4 + 12 * tags.length)
  let pos = header
  const offs = tags.map(([, data]) => { const o = pos; pos += aligned(data.length); return o })
  const out = new Uint8Array(pos)
  ascii(out, 16, deviceClass); ascii(out, 36, 'acsp')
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
assert.ok(pRgb!.name.length > 0, 'sRGB profile name parsed')
// regression guard: matrix-only parser and the generalized parser agree
const legacy = parseMatrixRgbIcc(srgb, 'Test sRGB')
assert.ok(legacy && pRgb!.matrix!.every((v, i) => Math.abs(v - legacy.matrix[i]) < 1e-9), 'matrix matches parseMatrixRgbIcc')

// ---- synthetic CMYK profile: A2B0 CLUT only, no matrix (the parity gap) ----
const cmyk = buildProfile('CMYK', [['desc', descTag('Test CMYK')], ['A2B0', buildMft2()]])
const pCmyk = parseIccProfileBytes(cmyk, 'fallback.icc')
assert.notEqual(pCmyk, null, 'CMYK CLUT-only profile parses')
assert.equal(pCmyk!.deviceClass, 'CMYK', 'CMYK device class')
assert.equal(pCmyk!.matrix, null, 'CMYK profile has no matrix (the gap this closes)')
assert.equal(pCmyk!.trc, null, 'CMYK profile has no TRC tags')
assert.notEqual(pCmyk!.clut, null, 'CMYK profile CLUT parses')
assert.deepEqual(pCmyk!.clut!.grid, [2, 2, 2], 'CLUT grid')
assert.equal(pCmyk!.name, 'Test CMYK', 'desc tag name wins over filename fallback')
// matrix-only parser must still reject it (documents the gap being closed)
assert.equal(parseMatrixRgbIcc(cmyk, 'x'), null, 'matrix-only parser rejects CMYK profile')

// ---- byte-offset cross-check on the CMYK fixture ----
{
  const view = new DataView(cmyk.buffer, cmyk.byteOffset, cmyk.byteLength)
  assert.equal(String.fromCharCode(cmyk[16], cmyk[17], cmyk[18], cmyk[19]), 'CMYK', 'device class at 16')
  assert.equal(String.fromCharCode(cmyk[36], cmyk[37], cmyk[38], cmyk[39]), 'acsp', 'acsp at 36')
  const count = view.getUint32(128, false)
  let a2b0: { off: number; size: number } | null = null
  for (let i = 0; i < count; i++) {
    const p = 132 + i * 12
    if (String.fromCharCode(cmyk[p], cmyk[p + 1], cmyk[p + 2], cmyk[p + 3]) === 'A2B0') a2b0 = { off: view.getUint32(p + 4, false), size: view.getUint32(p + 8, false) }
  }
  assert.notEqual(a2b0, null, 'A2B0 tag entry present')
  const { off } = a2b0!
  assert.equal(String.fromCharCode(cmyk[off], cmyk[off + 1], cmyk[off + 2], cmyk[off + 3]), 'mft2', 'mft2 data signature')
  assert.equal(cmyk[off + 8], 3, 'inCh at off+8')
  assert.equal(cmyk[off + 10], 2, 'CLUTpoints at off+10')
  const parsedClut = pCmyk!.clut!
  const rawAt = (pt: number, ch: number) => view.getUint16(off + 52 + 3 * 2 * 2 + (pt * 3 + ch) * 2, false) / 65535
  assert.ok(Math.abs(parsedClut.data[4 * 3 + 1] - rawAt(4, 1)) < 1e-9, 'CLUT sample matches raw read')
}

// ---- invalid profiles ----
assert.equal(parseIccProfileBytes(new Uint8Array(200)), null, 'no acsp -> null')
assert.equal(parseIccProfileBytes(buildProfile('XYZ ', [['desc', descTag('x')]])), null, 'unknown device class -> null')

// ---- wiring regression: proofRgbIcc still resolves through the parsed matrix ----
const D50: Mat3 = pRgb!.matrix!
const proof = proofRgbIcc([0.5, 0.5, 0.5], D50, D50, false, pRgb!.trc, 'relative')
assert.ok(proof.rgb.every(v => v >= 0 && v <= 1), 'proof via parsed profile stays in range')

console.log('ICC profile accessor: RGB matrix+TRC, CMYK CLUT-only (parity gap closed), byte-offset cross-check, invalid rejection, proofRgbIcc wiring passed')