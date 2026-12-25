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

console.log('Convert/Assign profile wiring: assign-does-not-alter-pixels, convert-changes-pixels, HDR refusal and document metadata bridge passed')