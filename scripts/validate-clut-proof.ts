// Headless validation of CLUT-based CMYK proofing: the B2A inverse CLUT path in
// proofRgbIcc (direct PCS->device sampling, 4-channel ink -> display preview via
// cmykToRgbPreview) and its fallbacks. Fixture: a synthetic CMYK profile whose
// B2A0 mft1 table is the naive CMYK identity (ink = 1 - PCS value, K = 1 - max),
// so white PCS maps to no ink and black PCS to full K — proof results are exactly
// predictable with an identity source matrix.
import assert from 'node:assert/strict'
import { parseIccProfileBytes, proofRgbIcc, proofRgb, registerIccProfile, iccGamutHull, inGamut, cmykToRgbPreview, xyzToLabNormalized, type Mat3 } from '../src/editor/engine/color-proof'

const ascii = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) }
const u32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v >>> 0, false)
const aligned = (v: number) => (v + 3) & ~3

// mft1 B2A identity: 3 in / 4 out, 2x2x2 grid; ink = [1-x, 1-y, 1-z, 1-max(x,y,z)].
const corners2 = Array.from({ length: 8 }, (_, i) => [Math.floor(i / 4), Math.floor(i / 2) % 2, i % 2])
const buildMft1Cmyk = (): Uint8Array => {
  const inCh = 3, outCh = 4, pts = 2
  const clutCount = outCh * pts ** inCh
  const d = new Uint8Array(48 + inCh * 256 + clutCount + outCh * 256)
  const dv = new DataView(d.buffer)
  ascii(d, 0, 'mft1')
  d[8] = inCh; d[9] = outCh; d[10] = pts; d[11] = 0
  for (let i = 0; i < 9; i++) dv.setInt32(12 + i * 4, i % 4 === 0 ? 65536 : 0, false)
  let pos = 48
  for (let ch = 0; ch < inCh; ch++) for (let j = 0; j < 256; j++) d[pos + ch * 256 + j] = j
  pos += inCh * 256
  for (let i = 0; i < pts ** inCh; i++) {
    const [x, y, z] = corners2[i]
    const ink = [1 - x, 1 - y, 1 - z, 1 - Math.max(x, y, z)]
    for (let c = 0; c < outCh; c++) d[pos + i * outCh + c] = Math.round(ink[c] * 255)
  }
  pos += clutCount
  for (let ch = 0; ch < outCh; ch++) for (let j = 0; j < 256; j++) d[pos + ch * 256 + j] = j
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

// mft2 A2B for the gamut hull: 4 in / 3 out, 2^4 grid; PCS = Lab-normalised
// with L = 1 - 0.5*max(ink), a = 0.5 + 0.4*(m - c), b = 0.5 + 0.4*(y - k).
// Two-entry ramp curves (true identity); single-entry curves would be constant.
const buildMft2CmykA2b = (): Uint8Array => {
  const inCh = 4, outCh = 3, pts = 2
  const clutCount = outCh * pts ** inCh
  const d = new Uint8Array(52 + inCh * 2 * 2 + clutCount * 2 + outCh * 2 * 2)
  const dv = new DataView(d.buffer)
  ascii(d, 0, 'mft2')
  d[8] = inCh; d[9] = outCh; d[10] = pts; d[11] = 0
  for (let i = 0; i < 9; i++) dv.setInt32(12 + i * 4, i % 4 === 0 ? 65536 : 0, false)
  dv.setUint16(48, 2, false); dv.setUint16(50, 2, false)
  let pos = 52
  for (let ch = 0; ch < inCh; ch++) { dv.setUint16(pos + ch * 4, 0, false); dv.setUint16(pos + ch * 4 + 2, 65535, false) }
  pos += inCh * 2 * 2
  for (let i = 0; i < pts ** inCh; i++) {
    const c = Math.floor(i / 8), m = Math.floor(i / 4) % 2, y = Math.floor(i / 2) % 2, k = i % 2
    const pcs = [1 - 0.5 * Math.max(c, m, y, k), 0.5 + 0.4 * (m - c), 0.5 + 0.4 * (y - k)]
    for (let ch = 0; ch < outCh; ch++) dv.setUint16(pos + (i * outCh + ch) * 2, Math.round(pcs[ch] * 65535), false)
  }
  pos += clutCount * 2
  for (let ch = 0; ch < outCh; ch++) { dv.setUint16(pos + ch * 4, 0, false); dv.setUint16(pos + ch * 4 + 2, 65535, false) }
  return d
}

// ---- cmykToRgbPreview unit behavior ----
const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-3, `preview ${a} ~ ${b}`))
near(cmykToRgbPreview([0, 0, 0, 0]), [1, 1, 1])
near(cmykToRgbPreview([0, 0, 0, 1]), [0, 0, 0])
near(cmykToRgbPreview([0, 1, 1, 0]), [1, 0, 0])
near(cmykToRgbPreview([0.5, 0.5, 0.5, 0]), [0.5, 0.5, 0.5])

// ---- CMYK identity proof through the B2A inverse CLUT ----
const prof = buildProfile('CMYK', [['B2A0', buildMft1Cmyk()]])
const parsed = parseIccProfileBytes(prof, 'Test CMYK')
assert.notEqual(parsed, null, 'CMYK fixture parses')
const inv = parsed!.invClut
assert.notEqual(inv, null, 'B2A inverse CLUT parsed')
assert.equal(inv!.outCh, 4, 'inverse CLUT is 4-channel CMYK')
const ID: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const white = proofRgbIcc([1, 1, 1], ID, ID, false, null, 'relative', null, inv)
near(white.rgb, [1, 1, 1])
assert.equal(white.out, false, 'white in gamut')
const black = proofRgbIcc([0, 0, 0], ID, ID, false, null, 'relative', null, inv)
near(black.rgb, [0, 0, 0])
const red = proofRgbIcc([1, 0, 0], ID, ID, false, null, 'relative', null, inv)
near(red.rgb, [1, 0, 0])
const gray = proofRgbIcc([0.5, 0.5, 0.5], ID, ID, false, null, 'relative', null, inv)
assert.ok(Math.abs(gray.rgb[0] - gray.rgb[1]) < 1e-3 && Math.abs(gray.rgb[1] - gray.rgb[2]) < 1e-3, 'gray stays gray')
assert.ok(gray.rgb.every(v => v >= 0 && v <= 1), 'gray preview in range')

// ---- dstInvClut takes precedence over the A2B search path when both given ----
const a2bOnly = proofRgbIcc([0.5, 0.5, 0.5], ID, ID, false, null, 'relative', inv, null)
const both = proofRgbIcc([0.5, 0.5, 0.5], ID, ID, false, null, 'relative', inv, inv)
assert.ok(Math.abs(both.rgb[0] - gray.rgb[0]) < 1e-6, 'invClut path used when both present')
assert.ok(a2bOnly.rgb.every(v => v >= 0 && v <= 1), 'A2B fallback path stays in range')

// ---- Lab PCS: Lab-normalised CLUT input (header offset 20 = 'Lab ') ----
near(xyzToLabNormalized([0.9642, 1.0, 0.8249]), [1, 0.5, 0.5])
near(xyzToLabNormalized([0, 0, 0]), [0, 0.5, 0.5])
const labProf = buildProfile('CMYK', [['B2A0', buildMft1Cmyk()]], 'Lab ')
const labParsed = parseIccProfileBytes(labProf, 'Lab CMYK')
assert.notEqual(labParsed, null, 'Lab CMYK fixture parses')
assert.equal(labParsed!.pcsIlluminant, 'Lab ', 'Lab illuminant read from header')
const labInv = labParsed!.invClut
assert.notEqual(labInv, null, 'Lab fixture inverse CLUT parsed')
// identity src matrix: white -> Lab (1, ~0.524, ~0.447) -> ink [0, ~0.476, ~0.553, 0]
// -> preview equals the Lab-normalised channels (ink = 1 - input).
const labWhite = proofRgbIcc([1, 1, 1], ID, ID, false, null, 'relative', null, labInv, true)
near(labWhite.rgb, xyzToLabNormalized([1, 1, 1]))
assert.equal(labWhite.out, false, 'Lab white not flagged out (forward table cannot detect clipping)')
// flag off -> raw XYZ input (ink ~0 at the (1,1,1) corner) -> white preview;
// proves the flag switches the input encoding.
const xyzWhite = proofRgbIcc([1, 1, 1], ID, ID, false, null, 'relative', null, labInv, false)
near(xyzWhite.rgb, [1, 1, 1])
// black -> Lab (0, 0.5, 0.5) -> ink [1, 0.5, 0.5, 0.25] (K trilinear: only the
// (0,0,0) corner has K=1) -> preview [0, 0.375, 0.375]
const labBlack = proofRgbIcc([0, 0, 0], ID, ID, false, null, 'relative', null, labInv, true)
near(labBlack.rgb, [0, 0.375, 0.375])

// ---- curve application: square input curve (lcms pipeline order) ----
// Same naive-ink B2A, but the input curves are the square ramp ((j/255)^2):
// gray 0.5 -> srgbDecode 0.214 -> square curve 0.046 -> grid 0.046 -> ink
// [0.954, 0.866] -> preview 0.0061 (without curves: 0.1099 — clearly
// distinguishable). Endpoints are exact, so white/black are unaffected.
const buildMft1CmykCurved = (): Uint8Array => {
  const d = buildMft1Cmyk()
  for (let ch = 0; ch < 3; ch++) for (let j = 0; j < 256; j++) d[48 + ch * 256 + j] = Math.round(((j / 255) ** 2) * 255)
  return d
}
const curvedProf = buildProfile('CMYK', [['B2A0', buildMft1CmykCurved()]], 'Lab ')
const curvedInv = parseIccProfileBytes(curvedProf, 'Curved')!.invClut
assert.notEqual(curvedInv, null, 'curved fixture parses')
assert.equal(curvedInv!.inCurves!.length, 3, 'input curves parsed per channel')
assert.equal(curvedInv!.inCurves![0].length, 256, 'mft1 curves are 256-entry')
const curvedGray = proofRgbIcc([0.5, 0.5, 0.5], ID, ID, false, null, 'relative', null, curvedInv, false)
for (const v of curvedGray.rgb) assert.ok(Math.abs(v - 0.0061) < 0.005, `curved gray ~ 0.0061, got ${v}`)
const curvedWhite = proofRgbIcc([1, 1, 1], ID, ID, false, null, 'relative', null, curvedInv, false)
near(curvedWhite.rgb, [1, 1, 1])

// ---- settings wiring: custom-cmyk proof through proofRgb (dialog path) ----
const wiredKey = 'validator-cmyk-lab'
assert.ok(registerIccProfile(labProf, wiredKey), 'registerIccProfile accepts the Lab CMYK fixture')
const wiredSettings = { enabled: true, gamutWarning: false, profile: 'custom-cmyk' as const, intent: 'relative' as const, blackPointCompensation: false, simulatePaperColor: false, customIccKey: wiredKey }
// production srcMatrix is the browser-space D65 XYZ matrix; proofRgb adapts
// D65 -> D50 before Lab normalisation, so the expectation mirrors that chain.
const D65_TO_D50: Mat3 = [1.0478112, 0.0228866, -0.0501270, 0.0295424, 0.9904844, -0.0170491, -0.0092345, 0.0150436, 0.7521316]
const mul3 = (m: Mat3, v: [number, number, number]): [number, number, number] => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
]
const wiredWhite = proofRgb([1, 1, 1], ID, wiredSettings)
near(wiredWhite.rgb, xyzToLabNormalized(mul3(D65_TO_D50, [1, 1, 1])))
const wiredBlack = proofRgb([0, 0, 0], ID, wiredSettings)
near(wiredBlack.rgb, [0, 0.375, 0.375])
// unknown key -> analytic passthrough (unchanged rgb, no crash)
const wiredUnknown = proofRgb([0.25, 0.5, 0.75], ID, { ...wiredSettings, customIccKey: 'no-such-key' })
near(wiredUnknown.rgb, [0.25, 0.5, 0.75])
// non-ICC bytes rejected
assert.equal(registerIccProfile(new Uint8Array([1, 2, 3]), 'bad'), false, 'registerIccProfile rejects non-ICC bytes')

// ---- gamut hull from the A2B table (out-of-gamut detection) ----
const hullProf = buildProfile('CMYK', [['A2B0', buildMft2CmykA2b()], ['B2A0', buildMft1Cmyk()]], 'Lab ')
const hullParsed = parseIccProfileBytes(hullProf, 'Hull')!
assert.notEqual(hullParsed.clut, null, 'A2B CLUT present for hull')
const hull = iccGamutHull(hullParsed.clut!)
assert.notEqual(hull, null, 'A2B hull builds')
assert.ok(hull!.polygon.length >= 3, 'polygon non-degenerate')
assert.ok(Math.abs(hull!.lMin - 0.5) < 0.01 && Math.abs(hull!.lMax - 1) < 0.01, 'L range from samples')
// square hull [0.1, 0.9]^2: centre in, outside-polygon out, L below range out
assert.ok(inGamut(hull!, [0.75, 0.5, 0.5]), 'centre in gamut')
assert.ok(!inGamut(hull!, [0.75, 0.95, 0.5]), 'outside polygon is out')
assert.ok(!inGamut(hull!, [0.3, 0.5, 0.5]), 'L below range is out')
// wiring through proofRgbIcc: gray stays in gamut, very dark source is out
const hullIn = proofRgbIcc([0.5, 0.5, 0.5], ID, ID, false, null, 'relative', hullParsed.clut, hullParsed.invClut, true)
assert.equal(hullIn.out, false, 'gray in gamut via hull')
const hullOut = proofRgbIcc([0.02, 0.02, 0.02], ID, ID, false, null, 'relative', hullParsed.clut, hullParsed.invClut, true)
assert.equal(hullOut.out, true, 'very dark source out of gamut via hull')

console.log('CLUT CMYK proofing: preview conversion, B2A identity proof (white/black/red/gray), Lab PCS input (xyzToLabNormalized + dstPcsLab), settings wiring (registerIccProfile + proofRgb custom-cmyk), gamut hull (A2B polygon + L range + wiring), precedence over A2B search, fallback range passed')