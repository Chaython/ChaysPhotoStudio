// Headless validation of the spot/swatch color library in
// src/editor/plugins/spot-colors.ts (no imports). CMYK<->RGB conversions and
// the curated swatch set / lookup, whose RGB is derived from CMYK by construction.
import assert from 'node:assert/strict'
import { cmykToRgb, rgbToCmyk, getSpotSwatches, lookupSpot } from '../src/editor/plugins/spot-colors'

// cmykToRgb: primaries and black.
assert.deepStrictEqual(cmykToRgb(0, 0, 0, 0), { r: 255, g: 255, b: 255 }, 'no ink is white')
assert.deepStrictEqual(cmykToRgb(100, 0, 0, 0), { r: 0, g: 255, b: 255 }, 'cyan only')
assert.deepStrictEqual(cmykToRgb(0, 100, 100, 0), { r: 255, g: 0, b: 0 }, 'magenta+yellow is red')
assert.deepStrictEqual(cmykToRgb(0, 0, 0, 100), { r: 0, g: 0, b: 0 }, 'full black is black')

// rgbToCmyk: white, black, and red.
assert.deepStrictEqual(rgbToCmyk(255, 255, 255), { c: 0, m: 0, y: 0, k: 0 }, 'white is no ink')
assert.deepStrictEqual(rgbToCmyk(0, 0, 0), { c: 0, m: 0, y: 0, k: 100 }, 'black is full K')
assert.deepStrictEqual(rgbToCmyk(255, 0, 0), { c: 0, m: 100, y: 100, k: 0 }, 'red is M+Y')

// The curated set: 33 swatches, unique ids, and RGB derived from CMYK.
{
  const swatches = getSpotSwatches()
  assert.strictEqual(swatches.length, 33, '33 curated swatches')
  assert.strictEqual(new Set(swatches.map(s => s.id)).size, swatches.length, 'ids are unique')
  for (const s of swatches) {
    assert.deepStrictEqual(s.rgb, cmykToRgb(s.cmyk.c, s.cmyk.m, s.cmyk.y, s.cmyk.k), `${s.id} rgb is derived from cmyk`)
  }
  assert.deepStrictEqual(lookupSpot('process-cyan')!.rgb, { r: 0, g: 255, b: 255 }, 'process cyan is cyan')
}

// lookupSpot matches by id, case-insensitive name, and returns null when absent.
assert.strictEqual(lookupSpot('process-cyan')?.id, 'process-cyan', 'lookup by id')
assert.strictEqual(lookupSpot('  Process Cyan  ')?.id, 'process-cyan', 'lookup by trimmed case-insensitive name')
assert.strictEqual(lookupSpot('not-a-color'), null, 'an unknown key is null')

console.log('spot-colors: cmykToRgb/rgbToCmyk primaries, the 33-swatch set with derived RGB, and lookupSpot id/name/null verified.')