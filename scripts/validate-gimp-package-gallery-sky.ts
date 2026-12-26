// Headless validation of the picture-package, filter-gallery and sky-library
// preset tables in src/editor/plugins/gimp-picture-package.ts,
// gimp-filter-gallery.ts and gimp-sky-replacement.ts.
import assert from 'node:assert/strict'
import { PICTURE_PACKAGE_PRESETS } from '../src/editor/plugins/gimp-picture-package'
import { FILTER_GALLERY_PRESETS } from '../src/editor/plugins/gimp-filter-gallery'
import { SKY_LIBRARY } from '../src/editor/plugins/gimp-sky-replacement'

// Picture packages: type/paper size stay inside the option unions.
assert.strictEqual(Object.keys(PICTURE_PACKAGE_PRESETS).length, 9, 'nine picture packages')
const packageTypes = new Set(['standard','wallet','passport','custom','school','wedding','holiday','sports','family','portfolio'])
const paperSizes = new Set(['4x6','5x7','8x10','11x14','A4','Letter','A3','12x12','Custom'])
for (const [key, preset] of Object.entries(PICTURE_PACKAGE_PRESETS)) {
  assert.ok(preset.name, key + ' has a name')
  assert.ok(packageTypes.has(preset.type!), key + ' has a valid package type')
  assert.ok(paperSizes.has(preset.paperSize!), key + ' has a valid paper size')
  assert.ok(typeof preset.layout === 'string' && preset.layout, key + ' has a layout')
  assert.ok(Number.isInteger(preset.copies!) && preset.copies! >= 1, key + ' copies is a positive integer')
  if (preset.dpi !== undefined) assert.ok(preset.dpi > 0, key + ' dpi is positive')
}

// Filter gallery presets: every preset is a non-empty list of filter steps.
assert.strictEqual(Object.keys(FILTER_GALLERY_PRESETS).length, 7, 'seven gallery presets')
for (const [key, preset] of Object.entries(FILTER_GALLERY_PRESETS)) {
  assert.ok(preset.name, key + ' has a name')
  assert.ok(preset.filters.length >= 1, key + ' has at least one filter')
  for (const filter of preset.filters) {
    assert.ok(typeof filter.id === 'string' && filter.id, key + ' filter has an id')
    assert.ok(filter.params && typeof filter.params === 'object', key + ' filter has params')
    for (const value of Object.values(filter.params)) {
      assert.ok(value === null || ['number','string','boolean'].includes(typeof value) || Array.isArray(value), key + ' param ' + typeof value + ' is JSON-like')
    }
  }
}

// Sky library: every sky has a name, tags and a valid time of day.
assert.strictEqual(Object.keys(SKY_LIBRARY).length, 10, 'ten skies')
const timesOfDay = new Set(['sunrise','day','sunset','night','stormy','cloudy'])
for (const [key, sky] of Object.entries(SKY_LIBRARY)) {
  assert.ok(sky.name, key + ' has a name')
  assert.strictEqual(typeof sky.preview, 'string', key + ' preview is a string')
  assert.ok(sky.tags.length >= 1 && sky.tags.every(t => typeof t === 'string' && t), key + ' has non-empty string tags')
  assert.ok(timesOfDay.has(sky.timeOfDay), key + ' has a valid time of day')
}

// Signature pinning: the standard package is a single 4x6 print; the
// vintage gallery opens with a curves filter; the clear-blue sky tags
// 'clear' and golden-hour tags 'sunset'.
const std = PICTURE_PACKAGE_PRESETS['standard-4x6']
assert.strictEqual(std.name, 'Standard 4x6', 'the standard package keeps its name')
assert.strictEqual(std.paperSize, '4x6', 'the standard package uses 4x6 paper')
assert.strictEqual(std.copies, 1, 'the standard package prints one copy')
const vintage = FILTER_GALLERY_PRESETS['vintage-photo']
assert.strictEqual(vintage.name, 'Vintage Photo', 'the vintage gallery keeps its name')
assert.strictEqual(vintage.filters[0].id, 'curves', 'the vintage gallery opens with curves')
assert.ok(SKY_LIBRARY['clear-blue'].tags.includes('clear'), 'the clear-blue sky tags clear')
assert.ok(SKY_LIBRARY['golden-hour'].tags.includes('sunset'), 'the golden-hour sky tags sunset')

console.log('gimp-package-gallery-sky: package types/paper sizes, gallery filter steps, sky tags/times and signature pinning verified.')