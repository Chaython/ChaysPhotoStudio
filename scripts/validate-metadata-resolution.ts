// Headless validation of metadataResolutionPpi in src/editor/formats/metadata.ts
// — the pure EXIF/TIFF resolution extractor (a Derived PPI field wins, else
// X/Y resolution averaged with the ResolutionUnit inch/centimetre conversion).
// The module imports only types, so it is safe to import headlessly.
import assert from 'node:assert/strict'
import { metadataResolutionPpi } from '../src/editor/formats/metadata'
import type { ImageMetadataField } from '../src/editor/types'

function fields(...f: ImageMetadataField[]): { fields: ImageMetadataField[] } {
  return { fields: f }
}
function fld(group: string, tag: string, label: string, value: string): ImageMetadataField {
  return { group, tag, label, value }
}

// A Derived PPI field wins directly.
assert.strictEqual(metadataResolutionPpi(fields(fld('Derived', 'PPI', 'Resolution', '300'))), 300, 'a Derived PPI field is used')
// A Derived PPI value clamps to the 1..12000 range.
assert.strictEqual(metadataResolutionPpi(fields(fld('Derived', 'PPI', 'Resolution', '99999'))), 12000, 'a huge PPI clamps to 12000')
// A non-positive Derived PPI is ignored (falls through to EXIF, which is absent).
assert.strictEqual(metadataResolutionPpi(fields(fld('Derived', 'PPI', 'Resolution', '0'))), undefined, 'a zero PPI is ignored')

// EXIF X/Y resolution in inches is averaged.
assert.strictEqual(metadataResolutionPpi(fields(
  fld('EXIF', '0x011A', 'X Resolution', '72'),
  fld('EXIF', '0x011B', 'Y Resolution', '72'),
  fld('EXIF', '0x0128', 'Resolution Unit', '2'),
)), 72, 'inch X/Y resolution averages to 72')
// ResolutionUnit 3 (centimetre) is converted to inches.
assert.ok(Math.abs(metadataResolutionPpi(fields(
  fld('EXIF', '0x011A', 'X Resolution', '72'),
  fld('EXIF', '0x011B', 'Y Resolution', '72'),
  fld('EXIF', '0x0128', 'Resolution Unit', '3'),
))! - 182.88) < 1e-6, 'centimetre resolution converts to inches')
// No resolution information yields undefined.
assert.strictEqual(metadataResolutionPpi(fields()), undefined, 'empty fields yield undefined')
assert.strictEqual(metadataResolutionPpi(undefined), undefined, 'a missing metadata yields undefined')

console.log('metadata resolution: Derived PPI, EXIF inch/centimetre averaging, clamping, and undefined cases verified.')
