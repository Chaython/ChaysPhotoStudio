import assert from 'node:assert/strict'
import {
  assignProfile,
  assignProfileToDocument,
  convertColorSpace,
  convertCanvasColorSpace,
  getAssignedProfile,
  hdrConversionAllowed,
  SRGB_PROFILE,
  BUILT_IN_PROFILES,
} from '../src/editor/plugins/gimp-color-management'

// Edit > Assign Profile / Edit > Convert to Profile — behavioural checks on the pure bridge helpers.
// Runs in Node (no DOM/canvas), so convertCanvasColorSpace itself is asserted present but not invoked.

const ADOBE_RGB = BUILT_IN_PROFILES.AdobeRGB

// --- 1. Assign Profile does not alter pixels -------------------------------
const image = { canvas: undefined as unknown as HTMLCanvasElement, profile: SRGB_PROFILE, assignedProfile: null as any }
const assigned = assignProfile(image, ADOBE_RGB)
assert.equal(assigned.canvas, image.canvas, 'assign keeps the same canvas reference (no pixel copy)')
assert.equal(assigned.assignedProfile?.name, 'Adobe RGB (1998)', 'assign sets the assigned profile')
assert.equal(image.assignedProfile, null, 'assign does not mutate the input image')

// --- 2. Convert changes pixels where testable ------------------------------
const graySrgb = convertColorSpace(128, 128, 128, 'sRGB', 'sRGB')
assert.deepEqual(graySrgb, [128, 128, 128], 'sRGB passthrough is stable')
const grayAdobe = convertColorSpace(128, 128, 128, 'sRGB', 'AdobeRGB')
assert.notDeepEqual(grayAdobe, [128, 128, 128], 'sRGB→AdobeRGB changes pixel values (conversion is active)')
assert.deepEqual(convertColorSpace(0, 0, 0, 'sRGB', 'AdobeRGB'), [0, 0, 0], 'black maps to black')
assert.deepEqual(convertColorSpace(255, 255, 255, 'sRGB', 'AdobeRGB'), [255, 255, 255], 'white maps to white')
const clamped = convertColorSpace(300, -50, 255, 'sRGB', 'sRGB')
assert.deepEqual(clamped, [255, 0, 255], 'inputs clamp to 0-255')
assert.equal(typeof convertCanvasColorSpace, 'function', 'convertCanvasColorSpace bridge helper is present (browser/DOM only)')

// --- 2b. ProPhoto (D50) round-trip neutrality ------------------------------
// ProPhoto XYZ is D50-referred; convertColorSpace Bradford-adapts D50->D65
// before the D65 XYZ_TO_SRGB stage. Without the adaptation, neutrals tint
// (white round-trips to [255,231,222]-style) — regression guard for that.
const nearRGB = (got: [number, number, number], want: [number, number, number], tol: number, label: string) => {
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(got[i] - want[i]) <= tol, `${label}: channel ${i} ${got[i]} ~ ${want[i]} (±${tol})`)
}
const ppWhite = convertColorSpace(255, 255, 255, 'sRGB', 'ProPhotoRGB')
nearRGB(convertColorSpace(ppWhite[0], ppWhite[1], ppWhite[2], 'ProPhotoRGB', 'sRGB'), [255, 255, 255], 2, 'white sRGB->ProPhoto->sRGB')
nearRGB(convertColorSpace(255, 255, 255, 'ProPhotoRGB', 'sRGB'), [255, 255, 255], 2, 'ProPhoto white -> sRGB neutral')
const ppGray = convertColorSpace(128, 128, 128, 'sRGB', 'ProPhotoRGB')
nearRGB(convertColorSpace(ppGray[0], ppGray[1], ppGray[2], 'ProPhotoRGB', 'sRGB'), [128, 128, 128], 2, 'gray 128 sRGB->ProPhoto->sRGB')
// (Chromatic round-trips are intentionally not asserted: the destination
// side of convertColorSpace is a documented approximation — XYZ_TO_SRGB is
// used for every non-sRGB destination — so only the neutral behaviour, which
// the white-point adaptation guarantees exactly, is regression-guarded here.)

// --- 2c. Gray Gamma 2.2 encoding --------------------------------------------
// Gray source/target previously skipped the gamma curve (stored values treated
// as linear): sRGB 128 -> Gray came out 55 instead of ~127, and Gray 128 ->
// sRGB came out 188 instead of ~129. Guards pin the power-curve behaviour.
nearRGB(convertColorSpace(128, 128, 128, 'Gray', 'Gray'), [128, 128, 128], 1, 'gray 128 Gray->Gray stable')
nearRGB(convertColorSpace(128, 128, 128, 'sRGB', 'Gray'), [127, 127, 127], 2, 'sRGB 128 -> Gray Gamma 2.2 ~127')
nearRGB(convertColorSpace(128, 128, 128, 'Gray', 'sRGB'), [129, 129, 129], 2, 'Gray 128 -> sRGB ~129')
assert.deepEqual(convertColorSpace(0, 0, 0, 'Gray', 'sRGB'), [0, 0, 0], 'gray black -> black')
assert.deepEqual(convertColorSpace(255, 255, 255, 'sRGB', 'Gray'), [255, 255, 255], 'white -> gray white')
assert.deepEqual(convertColorSpace(-50, -50, -50, 'Gray', 'sRGB'), [0, 0, 0], 'negative gray clamps to black')

// --- 2d. Encoding-curve self-consistency (reachable spaces) ------------------
// convertColorSpace is a gamma/encoding change, not a true colorimetric gamut
// conversion: the XYZ stage is an identity round-trip, so sRGB -> X -> sRGB is
// exact and same-space conversions are identity. These guards pin that
// self-consistency (the Gray/ProPhoto bugs above were encoding-curve bugs).
for (const space of ['Rec2020', 'DCI-P3', 'AdobeRGB', 'ProPhotoRGB', 'Gray'] as const) {
  const enc = convertColorSpace(128, 128, 128, 'sRGB', space)
  const back = convertColorSpace(enc[0], enc[1], enc[2], space, 'sRGB')
  assert.deepEqual(back, [128, 128, 128], `sRGB 128 -> ${space} -> sRGB round-trips exactly`)
}
assert.deepEqual(convertColorSpace(128, 128, 128, 'Rec2020', 'Rec2020'), [128, 128, 128], 'Rec2020 same-space is identity')
assert.deepEqual(convertColorSpace(128, 128, 128, 'DCI-P3', 'DCI-P3'), [128, 128, 128], 'DCI-P3 same-space is identity')
assert.deepEqual(convertColorSpace(255, 255, 255, 'Rec2020', 'sRGB'), [255, 255, 255], 'Rec2020 white is neutral')
assert.deepEqual(convertColorSpace(0, 0, 0, 'Rec2020', 'sRGB'), [0, 0, 0], 'Rec2020 black is neutral')
assert.deepEqual(convertColorSpace(255, 255, 255, 'DCI-P3', 'sRGB'), [255, 255, 255], 'DCI-P3 white is neutral')
assert.deepEqual(convertColorSpace(255, 255, 255, 'sRGB', 'Gray'), [255, 255, 255], 'white -> Gray is neutral')
assert.deepEqual(convertColorSpace(0, 0, 0, 'sRGB', 'Gray'), [0, 0, 0], 'black -> Gray is neutral')

// --- 2e. AdobeRGB true colorimetric conversion -------------------------------
// The Adobe RGB destination uses the verified inverse of ADOBERGB_TO_XYZ
// (colorimetric), not the sRGB-inverse gamma-only approximation. sRGB red maps
// to ~219 in Adobe RGB (gamma-only would leave it at 255); linearToAdobeRGB
// clamps the tiny-negative linear values the true matrix produces.
nearRGB(convertColorSpace(255, 0, 0, 'sRGB', 'AdobeRGB'), [219, 0, 0], 2, 'sRGB red -> AdobeRGB colorimetric')
nearRGB(convertColorSpace(0, 255, 0, 'sRGB', 'AdobeRGB'), [144, 255, 60], 2, 'sRGB green -> AdobeRGB colorimetric')
nearRGB(convertColorSpace(0, 0, 255, 'sRGB', 'AdobeRGB'), [0, 0, 250], 2, 'sRGB blue -> AdobeRGB colorimetric')
assert.deepEqual(convertColorSpace(255, 255, 255, 'sRGB', 'AdobeRGB'), [255, 255, 255], 'white -> AdobeRGB neutral')
const adobeRed = convertColorSpace(255, 0, 0, 'sRGB', 'AdobeRGB')
nearRGB(convertColorSpace(adobeRed[0], adobeRed[1], adobeRed[2], 'AdobeRGB', 'sRGB'), [255, 0, 0], 2, 'sRGB red -> AdobeRGB -> sRGB round-trip')

// --- 2f. ProPhoto true colorimetric destination + encode-curve fix ------------
// The ProPhoto destination now uses the verified inverse of PROPHOTO_TO_XYZ_D50
// (D65->D50 Bradford adapt, then inverse), not the sRGB-inverse approximation.
// linearToProPhoto's encode threshold was also wrong (16/512 on the linear value
// instead of the exact inverse 1/512 = (16/512)^1.8), mis-encoding dark tones;
// the dark-band guards below fail under the old threshold.
nearRGB(convertColorSpace(255, 0, 0, 'sRGB', 'ProPhotoRGB'), [179, 70, 26], 2, 'sRGB red -> ProPhoto colorimetric')
nearRGB(convertColorSpace(0, 255, 0, 'sRGB', 'ProPhotoRGB'), [138, 237, 78], 2, 'sRGB green -> ProPhoto colorimetric')
nearRGB(convertColorSpace(0, 0, 255, 'sRGB', 'ProPhotoRGB'), [86, 35, 235], 2, 'sRGB blue -> ProPhoto colorimetric')
assert.deepEqual(convertColorSpace(255, 255, 255, 'sRGB', 'ProPhotoRGB'), [255, 255, 255], 'white -> ProPhoto neutral')
assert.deepEqual(convertColorSpace(128, 128, 128, 'sRGB', 'ProPhotoRGB'), [109, 109, 109], 'gray 128 -> ProPhoto')
assert.deepEqual(convertColorSpace(8, 8, 8, 'sRGB', 'ProPhotoRGB'), [9, 9, 9], 'sRGB 8 -> ProPhoto dark-band encode')
assert.deepEqual(convertColorSpace(20, 20, 20, 'sRGB', 'ProPhotoRGB'), [16, 16, 16], 'sRGB 20 -> ProPhoto dark-band encode')
assert.deepEqual(convertColorSpace(9, 9, 9, 'ProPhotoRGB', 'sRGB'), [8, 8, 8], 'ProPhoto 9 dark-band decode -> sRGB 8')
assert.deepEqual(convertColorSpace(16, 16, 16, 'ProPhotoRGB', 'sRGB'), [20, 20, 20], 'ProPhoto 16 dark-band decode -> sRGB 20')

// --- 2g. Rec2020 / DCI-P3 true colorimetric conversion ------------------------
// These source/destination stages previously reused the sRGB primaries
// (SRGB_TO_XYZ / XYZ_TO_SRGB), so they were gamma-only. Now they use matrices
// derived from the BT.2020 and DCI-P3 primaries (verified inv*fwd = identity,
// D65 white -> [1,1,1]). sRGB red maps to [202,59,19] in Rec.2020 and [237,69,53]
// in DCI-P3 (gamma-only would leave red at 255); neutrals are unchanged.
nearRGB(convertColorSpace(255, 0, 0, 'sRGB', 'Rec2020'), [202, 59, 19], 2, 'sRGB red -> Rec2020 colorimetric')
nearRGB(convertColorSpace(0, 255, 0, 'sRGB', 'Rec2020'), [145, 245, 69], 2, 'sRGB green -> Rec2020 colorimetric')
nearRGB(convertColorSpace(0, 0, 255, 'sRGB', 'Rec2020'), [43, 13, 241], 2, 'sRGB blue -> Rec2020 colorimetric')
nearRGB(convertColorSpace(255, 0, 0, 'sRGB', 'DCI-P3'), [237, 69, 53], 2, 'sRGB red -> DCI-P3 colorimetric')
nearRGB(convertColorSpace(0, 255, 0, 'sRGB', 'DCI-P3'), [131, 252, 93], 2, 'sRGB green -> DCI-P3 colorimetric')
nearRGB(convertColorSpace(0, 0, 255, 'sRGB', 'DCI-P3'), [0, 0, 246], 2, 'sRGB blue -> DCI-P3 colorimetric')
assert.deepEqual(convertColorSpace(255, 255, 255, 'sRGB', 'Rec2020'), [255, 255, 255], 'white -> Rec2020 neutral')
assert.deepEqual(convertColorSpace(255, 255, 255, 'sRGB', 'DCI-P3'), [255, 255, 255], 'white -> DCI-P3 neutral')
assert.deepEqual(convertColorSpace(128, 128, 128, 'sRGB', 'Rec2020'), [115, 115, 115], 'gray 128 -> Rec2020 neutral')
assert.deepEqual(convertColorSpace(128, 128, 128, 'sRGB', 'DCI-P3'), [141, 141, 141], 'gray 128 -> DCI-P3 neutral')
const r20Red = convertColorSpace(255, 0, 0, 'sRGB', 'Rec2020')
nearRGB(convertColorSpace(r20Red[0], r20Red[1], r20Red[2], 'Rec2020', 'sRGB'), [255, 0, 0], 2, 'sRGB red -> Rec2020 -> sRGB round-trip')
const p3Red = convertColorSpace(255, 0, 0, 'sRGB', 'DCI-P3')
nearRGB(convertColorSpace(p3Red[0], p3Red[1], p3Red[2], 'DCI-P3', 'sRGB'), [255, 0, 0], 2, 'sRGB red -> DCI-P3 -> sRGB round-trip')

// --- 3. HDR refusal logic ---------------------------------------------------
assert.equal(hdrConversionAllowed(8).allowed, true, '8-bit conversion allowed')
assert.equal(hdrConversionAllowed(16).allowed, true, '16-bit conversion allowed')
assert.equal(hdrConversionAllowed(32).allowed, false, '32-bit HDR conversion refused')
assert.match(hdrConversionAllowed(32).reason ?? '', /scene-linear/, '32-bit refusal cites the missing scene-linear path')

// --- 4. Document-level assigned profile (metadata bridge) ------------------
const docA: any = { metadata: { fields: [] } }
assignProfileToDocument(docA, ADOBE_RGB)
assert.equal(getAssignedProfile(docA)?.name, 'Adobe RGB (1998)', 'assigned profile is readable back')
assert.equal(docA.metadata.fields.length, 1, 'exactly one ICC metadata field stored')
assignProfileToDocument(docA, SRGB_PROFILE)
assert.equal(getAssignedProfile(docA)?.name, 'sRGB IEC61966-2.1', 're-assign replaces the previous profile')
assert.equal(docA.metadata.fields.length, 1, 're-assign does not duplicate the field')

const docB: any = {}
assignProfileToDocument(docB, SRGB_PROFILE)
assert.equal(getAssignedProfile(docB)?.name, 'sRGB IEC61966-2.1', 'missing metadata is initialized on assign')
assert.equal(getAssignedProfile(null), null, 'null document yields no profile')

console.log('Convert/Assign profile wiring: assign-does-not-alter-pixels, convert-changes-pixels, ProPhoto D50 adaptation, Gray Gamma 2.2 encoding, encoding-curve self-consistency, AdobeRGB + ProPhoto + Rec2020 + DCI-P3 colorimetric conversion, ProPhoto dark-band encode curve, HDR refusal and document metadata bridge passed')