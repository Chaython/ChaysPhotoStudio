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

console.log('ICC proof: byte matrix/TRC parse, gimp accessors, matrix-predictable round trip, matrix-driven simulation, analytic fallback all passed')
