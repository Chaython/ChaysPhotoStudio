// Headless validation of exportPalette in src/editor/plugins/gimp-color-picker.ts.
// Pure string serialization across the aco/ase/gpl/json/css formats.
import assert from 'node:assert/strict'
import { exportPalette } from '../src/editor/plugins/gimp-color-picker'

// json: pretty-printed array.
assert.strictEqual(exportPalette(['#ff0000', '#00ff00'], 'json'), '[\n  "#ff0000",\n  "#00ff00"\n]', 'json pretty-prints the array')

// css: one custom property per color, 1-indexed.
assert.strictEqual(exportPalette(['#ff0000', '#00ff00'], 'css'), '--color-1: #ff0000;\n--color-2: #00ff00;', 'css emits numbered custom properties')

// gpl: GIMP header plus one 'r g b hex' line per color.
assert.strictEqual(exportPalette(['#ff0000'], 'gpl'), 'GIMP Palette\nName: Exported Palette\nColumns: 16\n#\n255 0 0 #ff0000\n', 'gpl header + rgb lines')

// aco and ase fall through to a compact JSON array (the default branch).
assert.strictEqual(exportPalette(['#ff0000'], 'aco'), '["#ff0000"]', 'aco falls back to compact json')
assert.strictEqual(exportPalette(['#ff0000'], 'ase'), '["#ff0000"]', 'ase falls back to compact json')

console.log('color-picker: exportPalette json/css/gpl formatting and aco/ase compact-json fallback verified.')