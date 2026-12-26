// Headless validation of two pure GIMP-plugin data tables:
// BUILT_IN_EXPORT_PERSONAS (gimp-export-personas.ts) and FILTER_GALLERY_PRESETS
// (gimp-filter-gallery.ts). Both modules are import-free, so they load cleanly.
import assert from 'node:assert/strict'
import { BUILT_IN_EXPORT_PERSONAS } from '../src/editor/plugins/gimp-export-personas'
import { FILTER_GALLERY_PRESETS } from '../src/editor/plugins/gimp-filter-gallery'

// Export personas: a fixed list of unique, fully-described presets.
{
  const ids = BUILT_IN_EXPORT_PERSONAS.map(p => p.id)
  assert.strictEqual(new Set(ids).size, ids.length, 'persona ids are unique')
  assert.strictEqual(ids.length, 17, 'seventeen built-in personas')
  assert.strictEqual(ids[0], 'web-standard', 'first persona is web-standard')
  assert.strictEqual(ids[ids.length - 1], 'hdr-merge', 'last persona is hdr-merge')
  assert.ok(BUILT_IN_EXPORT_PERSONAS.every(p => typeof p.name === 'string' && typeof p.description === 'string'), 'every persona has a name and description')
}

// Filter-gallery presets: every entry names a non-empty filter stack.
{
  const entries = Object.values(FILTER_GALLERY_PRESETS)
  assert.strictEqual(entries.length, 7, 'seven gallery presets')
  assert.ok(entries.every(g => typeof g.name === 'string' && Array.isArray(g.filters) && g.filters.length > 0), 'every preset has a name and filters')
  assert.ok(FILTER_GALLERY_PRESETS['vintage-photo'].filters.every(f => typeof f.id === 'string'), 'vintage filters carry ids')
}

// Signature pinning: print-standard is a 300 DPI TIFF print; the
// ink-sketch gallery preset is a named filter stack.
const printStandard = BUILT_IN_EXPORT_PERSONAS.find(p => p.id === 'print-standard')
assert.ok(printStandard, 'the print-standard persona exists')
assert.strictEqual(printStandard?.category, 'print', 'print-standard is a print persona')
assert.strictEqual(printStandard?.format, 'tiff', 'print-standard exports TIFF')
assert.strictEqual(printStandard?.quality, 100, 'print-standard ships quality 100')
assert.ok(FILTER_GALLERY_PRESETS['ink-sketch'].name, 'the ink-sketch gallery preset is named')

console.log('gimp export personas and filter gallery: unique described personas, named filter stacks and signature pinning verified.')