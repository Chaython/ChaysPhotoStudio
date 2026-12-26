// Headless validation of the format, color-profile and metadata tables in
// src/editor/plugins/gimp-formats.ts, gimp-color-profiles.ts and
// gimp-metadata.ts.
import assert from 'node:assert/strict'
import { SUPPORTED_FORMATS, FORMAT_SAVE_OPTIONS } from '../src/editor/plugins/gimp-formats'
import { BUILT_IN_PROFILES, DEFAULT_COLOR_MANAGEMENT } from '../src/editor/plugins/gimp-color-profiles'
import { DEFAULT_METADATA_OPTIONS, GIMP_PARASITE_NAMES } from '../src/editor/plugins/gimp-metadata'

// Supported formats: ids match keys and the support matrix stays boolean.
assert.strictEqual(Object.keys(SUPPORTED_FORMATS).length, 17, 'seventeen supported formats')
for (const [key, format] of Object.entries(SUPPORTED_FORMATS)) {
  assert.strictEqual(format.id, key, key + ' keeps its key as the id')
  assert.ok(format.name, key + ' has a name')
  assert.ok(format.extensions.length >= 1 && format.extensions.every(e => e.startsWith('.')), key + ' extensions are dot-prefixed')
  assert.ok(format.mimeTypes.length >= 1 && format.mimeTypes.every(m => m.startsWith('image/') || m.startsWith('application/')), key + ' mime types are typed')
  for (const flag of ['layers','transparency','animation','colorProfiles','metadata','hdr','lossless'] as const) {
    assert.strictEqual(typeof format.supports[flag], 'boolean', key + ' supports.' + flag + ' is a boolean')
  }
  assert.ok(format.supports.compression.every(c => typeof c === 'string'), key + ' compression modes are strings')
  if (format.maxDimensions) assert.ok(format.maxDimensions.width > 0 && format.maxDimensions.height > 0, key + ' max dimensions are positive')
}

// Save options only describe formats the reader knows, with boolean flags.
for (const [key, options] of Object.entries(FORMAT_SAVE_OPTIONS)) {
  assert.ok(SUPPORTED_FORMATS[key], key + ' save options describe a supported format')
  for (const [flag, value] of Object.entries(options)) {
    assert.strictEqual(typeof value, 'boolean', key + ' save option ' + flag + ' is a boolean')
  }
}

// Color profiles: ids match keys and the profile metadata stays well-formed.
assert.strictEqual(Object.keys(BUILT_IN_PROFILES).length, 11, 'eleven built-in profiles')
const profileTypes = new Set(['input','display','output','device-link','color-space','abstract'])
const colorSpaces = new Set(['rgb','cmyk','gray','lab','xyz','ycbcr','hsv','hls','cmy','luv','lch'])
for (const [key, profile] of Object.entries(BUILT_IN_PROFILES)) {
  assert.strictEqual(profile.id, key, key + ' keeps its key as the id')
  assert.ok(profile.name && profile.description, key + ' has name/description')
  assert.ok(profile.data instanceof ArrayBuffer, key + ' data is an ArrayBuffer')
  assert.ok(profileTypes.has(profile.type), key + ' has a valid profile type')
  assert.ok(colorSpaces.has(profile.colorSpace), key + ' has a valid color space')
  assert.ok(['xyz','lab'].includes(profile.pcs), key + ' has a valid PCS')
  assert.ok(Number.isFinite(profile.whitePoint.x) && Number.isFinite(profile.whitePoint.y) && Number.isFinite(profile.whitePoint.z), key + ' white point is finite')
  assert.ok(typeof profile.manufacturer === 'string' && typeof profile.model === 'string', key + ' has manufacturer/model')
  assert.ok(profile.fileSize >= 0, key + ' file size is non-negative')
  assert.strictEqual(typeof profile.isDefault, 'boolean', key + ' isDefault is a boolean')
  assert.strictEqual(typeof profile.isSystem, 'boolean', key + ' isSystem is a boolean')
}
assert.strictEqual(BUILT_IN_PROFILES['srgb']!.isDefault, true, 'sRGB is the default profile')

// The default colour management wiring points at sRGB everywhere.
assert.strictEqual(DEFAULT_COLOR_MANAGEMENT.activeInputProfile, 'srgb', 'default input profile')
assert.strictEqual(DEFAULT_COLOR_MANAGEMENT.activeDisplayProfile, 'srgb', 'default display profile')
assert.strictEqual(DEFAULT_COLOR_MANAGEMENT.activeOutputProfile, 'srgb', 'default output profile')
assert.strictEqual(DEFAULT_COLOR_MANAGEMENT.activeDocumentProfile, 'srgb', 'default document profile')
assert.ok(DEFAULT_COLOR_MANAGEMENT.profiles.has('srgb'), 'the profile map holds sRGB')
assert.strictEqual(DEFAULT_COLOR_MANAGEMENT.customProfiles.size, 0, 'no custom profiles by default')

// GIMP parasite names are unique, gimp-prefixed strings.
const parasiteValues = Object.values(GIMP_PARASITE_NAMES)
assert.strictEqual(parasiteValues.length, 16, 'sixteen parasite names')
assert.strictEqual(new Set(parasiteValues).size, 16, 'parasite names are unique')
assert.ok(parasiteValues.every(v => v.startsWith('gimp-')), 'parasite names are gimp-prefixed')

// Default metadata export options are all booleans.
for (const [flag, value] of Object.entries(DEFAULT_METADATA_OPTIONS)) {
  assert.strictEqual(typeof value, 'boolean', 'metadata option ' + flag + ' is a boolean')
}

// Signature pinning: the srgb profile carries its IEC identity; the
// metadata defaults include exif/iptc/xmp/icc and keep parasites off;
// parasite names keep the gimp- prefix.
const srgb = BUILT_IN_PROFILES.srgb
assert.strictEqual(srgb.name, 'sRGB IEC61966-2.1', 'the srgb profile keeps its IEC name')
assert.strictEqual(srgb.colorSpace, 'rgb', 'the srgb profile is an RGB space')
assert.strictEqual(srgb.manufacturer, 'IEC', 'the srgb profile names the IEC')
assert.strictEqual(DEFAULT_METADATA_OPTIONS.includeExif, true, 'metadata defaults include exif')
assert.strictEqual(DEFAULT_METADATA_OPTIONS.includeParasites, false, 'metadata defaults keep parasites off')
assert.strictEqual(GIMP_PARASITE_NAMES.LAYER_POSITION, 'gimp-layer-position', 'parasite names keep the gimp- prefix')

console.log('gimp-formats-profiles-metadata: format matrix, save options, color profiles, parasite names, metadata defaults and signature pinning verified.')