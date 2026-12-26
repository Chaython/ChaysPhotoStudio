// Headless validation of the palette export helpers in
// src/editor/plugins/gimp-patterns.ts (exportPaletteAsGpl, exportPaletteAsAco).
// Pure serialization; the module's canvas import is headless-safe.
import assert from 'node:assert/strict'
import { exportPaletteAsGpl, exportPaletteAsAco } from '../src/editor/plugins/gimp-patterns'

const preset = { name: 'Test', columns: 8, source: 'custom' as const, colors: [{ name: 'Red', hex: '#ff0000' }, { name: 'Green', hex: '#00ff00' }] }

// GPL: header lines plus one 'r g b name' line per color.
assert.strictEqual(exportPaletteAsGpl(preset), 'GIMP Palette\nName: Test\nColumns: 8\n#\n255 0 0 Red\n0 255 0 Green\n', 'gpl header + rgb/name lines')

// ACO: 4-byte header (version 1, color count) then 10 bytes per color —
// colorspace(0), R, G, B (each 16-bit, 0..65535), then 2 padding bytes.
{
  const view = new DataView(exportPaletteAsAco(preset))
  assert.strictEqual(view.byteLength, 4 + 2 * 10, 'aco is 4 header + 10 per color')
  assert.strictEqual(view.getUint16(0), 1, 'aco version 1')
  assert.strictEqual(view.getUint16(2), 2, 'aco color count')
  // Red: colorspace 0, R=65535, G=0, B=0, padding 0.
  assert.strictEqual(view.getUint16(4), 0, 'red colorspace rgb')
  assert.strictEqual(view.getUint16(6), 65535, 'red R is full 16-bit')
  assert.strictEqual(view.getUint16(8), 0, 'red G')
  assert.strictEqual(view.getUint16(10), 0, 'red B')
  assert.strictEqual(view.getUint16(12), 0, 'red padding')
  // Green: colorspace 0, R=0, G=65535, B=0, padding 0.
  assert.strictEqual(view.getUint16(14), 0, 'green colorspace rgb')
  assert.strictEqual(view.getUint16(16), 0, 'green R')
  assert.strictEqual(view.getUint16(18), 65535, 'green G is full 16-bit')
  assert.strictEqual(view.getUint16(20), 0, 'green B')
  assert.strictEqual(view.getUint16(22), 0, 'green padding')
}

console.log('patterns: exportPaletteAsGpl header/rgb lines and exportPaletteAsAco 16-bit word layout verified.')