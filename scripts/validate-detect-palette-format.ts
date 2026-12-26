// Headless validation of detectPaletteFormat in src/editor/plugins/gimp-patterns.ts.
// Sniffs a buffer's leading bytes to classify the palette container.
import assert from 'node:assert/strict'
import { detectPaletteFormat } from '../src/editor/plugins/gimp-patterns'

const enc = (s: string) => new TextEncoder().encode(s).buffer

// GIMP .gpl is text beginning with the 'GIMP Palette' banner.
assert.strictEqual(detectPaletteFormat(enc('GIMP Palette\nName: x\n')), 'gimp', 'gpl banner -> gimp')

// Adobe .aco: a 16-bit version word of 1 or 2 at offset 0.
{
  const buf = new ArrayBuffer(10)
  new DataView(buf).setUint16(0, 1, false)
  assert.strictEqual(detectPaletteFormat(buf), 'photoshop-aco', 'version 1 -> photoshop-aco')
}

// Adobe .ase: the 'ASEF' signature.
assert.strictEqual(detectPaletteFormat(enc('ASEF....')), 'photoshop-ase', 'ASEF signature -> photoshop-ase')

// JSON: a buffer that parses as JSON.
assert.strictEqual(detectPaletteFormat(enc('[1,2,3]')), 'json', 'json buffer -> json')

// Anything else, and buffers too short to sniff, are unknown.
assert.strictEqual(detectPaletteFormat(enc('random garbage')), 'unknown', 'garbage -> unknown')
assert.strictEqual(detectPaletteFormat(new ArrayBuffer(2)), 'unknown', 'too-short buffer -> unknown')

console.log('patterns: detectPaletteFormat gpl/aco/ase/json/unknown classification verified.')