import assert from 'node:assert/strict'
import { srgbTrc, proofRgbIcc, parseMatrixRgbIcc, iccProfileMatrixFromBytes, iccProfileTrtFromBytes, type Mat3 } from '../src/editor/engine/color-proof'
import { generateSrgbIccV2 } from '../src/editor/formats/srgb-icc'
import { getProfileMatrix, getProfileTrt, SRGB_PROFILE } from '../src/editor/plugins/gimp-color-management'

// Minimal sRGB / Adobe RGB primaries used only to exercise matrix+TRC simulation.
const D50_SRGB_M: Mat3 = [
  0.4360747, 0.3850649, 0.1430804,
  0.2225045, 0.7168786, 0.0606169,
  0.0139322, 0.0971045, 0.7141733,
]
const ADOBE_M: Mat3 = [
  0.5767309, 0.1855540, 0.1881852,
  0.2973769, 0.6273491, 0.0752741,
  0.0270343, 0.0706872, 0.9911085,
]

const trc = { r: srgbTrc, g: srgbTrc, b: srgbTrc }

// ---- fixture: a real ICC profile's matrix/TRC round-trips through the byte parser ----
const iccBytes = generateSrgbIccV2()
const parsed = parseMatrixRgbIcc(iccBytes, 'Test sRGB')
assert.notEqual(parsed, null, 'generated sRGB ICC parses')
const p = parsed!
assert.ok(p.matrix.every((v, i) => Math.abs(v - D50_SRGB_M[i]) < 1e-4), 'parsed matrix matches sRGB primaries')
assert.notEqual(p.trc, null, 'parsed profile carries r/g/b TRC')
assert.ok(p.trc!.r && p.trc!.g && p.trc!.b, 'all three channel TRCs present')

// byte-level accessors
assert.deepEqual(iccProfileMatrixFromBytes(iccBytes) ?? [], p.matrix, 'iccProfileMatrixFromBytes matches parsed matrix')
const t2 = iccProfileTrtFromBytes(iccBytes)
assert.notEqual(t2, null, 'iccProfileTrtFromBytes returns trc')
assert.equal(typeof t2!.r.decode, 'function', 'r.decode is a function')
assert.equal(typeof t2!.r.encode, 'function', 'r.encode is a function')
assert.ok(Math.abs(t2!.r.decode(t2!.r.encode(0.5)) - 0.5) < 1e-4, 'TRC encode/decode round-trips near identity')

// gimp-color-management accessors: empty built-in data -> null
assert.equal(getProfileMatrix(SRGB_PROFILE), null, 'built-in sRGB has no embedded matrix (empty data)')
assert.equal(getProfileTrt(SRGB_PROFILE), null, 'built-in sRGB has no embedded TRC (empty data)')

// ---- matrix-predictable: round trip source->PCS->destination through the same matrix is identity ----
const white = proofRgbIcc([1, 1, 1], D50_SRGB_M, D50_SRGB_M, false, trc, 'relative')
assert.ok(white.rgb.every((v, i) => Math.abs(v - 1) < 0.02), 'white round-trips to white through matching matrix')

const black = proofRgbIcc([0, 0, 0], D50_SRGB_M, D50_SRGB_M, false, trc, 'relative')
assert.ok(black.rgb.every((v, i) => Math.abs(v - 0) < 0.02), 'black round-trips to black through matching matrix')

const gray = proofRgbIcc([0.5, 0.5, 0.5], D50_SRGB_M, D50_SRGB_M, false, trc, 'relative')
assert.ok(Math.abs(gray.rgb[0] - gray.rgb[1]) < 0.02 && Math.abs(gray.rgb[1] - gray.rgb[2]) < 0.02, 'gray stays gray through symmetric matrix')

// ---- real profile-matrix simulation: the destination matrix actually drives the result ----
const saturated: [number, number, number] = [1, 0, 0]
const throughSame = proofRgbIcc(saturated, D50_SRGB_M, D50_SRGB_M, false, trc, 'relative')
const throughAdobe = proofRgbIcc(saturated, D50_SRGB_M, ADOBE_M, false, trc, 'relative')
assert.ok(
  throughSame.rgb.some((v, i) => Math.abs(v - throughAdobe.rgb[i]) > 1e-4),
  'real matrix+TRC simulation is driven by the destination profile matrix'
)

// analytic fallback when no real profile data: dstTrc null falls back to srgbTrc and still resolves
const fallback = proofRgbIcc([0.2, 0.4, 0.6], D50_SRGB_M, D50_SRGB_M, false, null, 'relative')
assert.ok(!fallback.out, 'fallback path reports in-gamut for in-range input')
assert.ok(fallback.rgb.every((v) => v >= 0 && v <= 1), 'fallback clamps to 0-1')

// a profile with data but no matrix/TRC yields null accessors (fallback path stays analytic)
const noMatrix = { ...SRGB_PROFILE, data: new ArrayBuffer(128) } as any
assert.equal(getProfileMatrix(noMatrix), null, 'profile with data but no acsp/RGB matrix yields null')
assert.equal(getProfileTrt(noMatrix), null, 'profile with data but no curv TRC yields null')

// ---- parametric (para) TRC: real profiles use these instead of sampled curv ----
const ascii = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) }
const u32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(o, v >>> 0, false)
const fixed = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).setInt32(o, Math.round(v * 65536), false)
const aligned = (v: number) => (v + 3) & ~3
const xyzTag = (x: number, y: number, z: number) => { const d = new Uint8Array(20); ascii(d, 0, 'XYZ '); fixed(d, 8, x); fixed(d, 12, y); fixed(d, 16, z); return d }
// para tag payload: type UInt32 then g/a/b/c s15Fixed16 — no internal signature.
const paraTag = (type: number, g: number, a = 0, b = 0, c = 0) => {
  const d = new Uint8Array(8 + 4 * 4)
  u32(d, 0, type); fixed(d, 4, g); fixed(d, 8, a); fixed(d, 12, b); fixed(d, 16, c)
  return d
}
const buildParaIcc = (curve: Uint8Array): Uint8Array => {
  const tags = [
    { name: 'wtpt', data: xyzTag(0.9642, 1, 0.8249) },
    { name: 'rXYZ', data: xyzTag(0.4360747, 0.2225045, 0.0139322) },
    { name: 'gXYZ', data: xyzTag(0.3850649, 0.7168786, 0.0971045) },
    { name: 'bXYZ', data: xyzTag(0.1430804, 0.0606169, 0.7141733) },
    { name: 'rTRC', data: curve }, { name: 'gTRC', data: curve }, { name: 'bTRC', data: curve },
  ]
  let next = 128 + 4 + tags.length * 12
  const offsets = tags.map(t => { next = aligned(next); const s = next; next += t.data.length; return s })
  const out = new Uint8Array(next)
  ascii(out, 16, 'RGB '); ascii(out, 36, 'acsp')
  u32(out, 128, tags.length)
  for (let i = 0; i < tags.length; i++) {
    const off = 132 + i * 12
    ascii(out, off, tags[i].name); u32(out, off + 4, offsets[i]); u32(out, off + 8, tags[i].data.length)
    out.set(tags[i].data, offsets[i])
  }
  return out
}

// type 1 gamma 2.2
const gammaIcc = buildParaIcc(paraTag(1, 2.2))
const gammaParsed = parseMatrixRgbIcc(gammaIcc, 'Gamma 2.2')
assert.notEqual(gammaParsed, null, 'para gamma profile parses')
assert.notEqual(gammaParsed!.trc, null, 'para profile carries TRC (not dropped like curv-only)')
assert.ok(Math.abs(gammaParsed!.trc!.r.decode(0.5) - Math.pow(0.5, 2.2)) < 1e-3, 'para type 1 decode = X^g')
assert.ok(Math.abs(gammaParsed!.trc!.r.encode(Math.pow(0.5, 2.2)) - 0.5) < 1e-3, 'para type 1 encode inverts decode')

// type 3 sRGB-style affine gamma
const srgbPara = paraTag(3, 2.4, 1 / 1.055, 0.055 / 1.055, 0)
const srgbParaIcc = buildParaIcc(srgbPara)
const srgbParsed = parseMatrixRgbIcc(srgbParaIcc, 'sRGB para')
assert.notEqual(srgbParsed!.trc, null, 'para type 3 profile carries TRC')
const expectSrgb = (v: number) => Math.pow((v + 0.055) / 1.055, 2.4)
assert.ok(Math.abs(srgbParsed!.trc!.r.decode(0.5) - expectSrgb(0.5)) < 1e-3, 'para type 3 decode = ((X+a)*...)^g')
assert.ok(Math.abs(srgbParsed!.trc!.g.decode(0.25) - expectSrgb(0.25)) < 1e-3, 'para type 3 applies per channel')

// the parsed para TRC is wired into proofRgbIcc: a gamma-2.2 destination TRC
// produces a different encoded result than the sRGB TRC on an asymmetric path
const viaGamma = proofRgbIcc([0.5, 0.4, 0.3], D50_SRGB_M, ADOBE_M, false, gammaParsed!.trc, 'relative')
const viaSrgb = proofRgbIcc([0.5, 0.4, 0.3], D50_SRGB_M, ADOBE_M, false, trc, 'relative')
assert.ok(viaGamma.rgb.some((v, i) => Math.abs(v - viaSrgb.rgb[i]) > 1e-4), 'para TRC wired into proofRgbIcc changes the result')

console.log('ICC proof: byte matrix/TRC parse, para parametric TRC, gimp accessors, matrix-predictable round trip, matrix-driven simulation, analytic fallback all passed')
