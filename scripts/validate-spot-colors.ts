// Headless validation for the spot/swatch library and CMYK conversion.
import assert from 'node:assert'
import { getSpotSwatches, lookupSpot, cmykToRgb, rgbToCmyk, nearestSpot } from '../src/editor/plugins/spot-colors'

// 1. Swatch set is non-empty with unique ids and names.
{
  const sw = getSpotSwatches()
  assert.ok(sw.length >= 24, 'swatch count >= 24: ' + sw.length)
  const ids = new Set(sw.map(s => s.id))
  assert.strictEqual(ids.size, sw.length, 'unique ids')
  const names = new Set(sw.map(s => s.name.toLowerCase()))
  assert.strictEqual(names.size, sw.length, 'unique names')
}

// 2. Color fidelity: RGB -> CMYK -> RGB reproduces each swatch's RGB within a few
// units (CMYK->RGB->CMYK is inherently lossy for k-heavy colors, so this is the
// user-facing invariant: picking a swatch and reading its CMYK back is stable).
{
  for (const s of getSpotSwatches()) {
    const cm = rgbToCmyk(s.rgb.r, s.rgb.g, s.rgb.b)
    const back = cmykToRgb(cm.c, cm.m, cm.y, cm.k)
    assert.ok(Math.abs(back.r - s.rgb.r) <= 3 && Math.abs(back.g - s.rgb.g) <= 3 && Math.abs(back.b - s.rgb.b) <= 3,
      `${s.id} rgb fidelity: ${back.r},${back.g},${back.b} vs ${s.rgb.r},${s.rgb.g},${s.rgb.b}`)
  }
}

// 3. Known conversions: process cyan/magenta/yellow/black.
{
  assert.deepStrictEqual(cmykToRgb(100, 0, 0, 0), { r: 0, g: 255, b: 255 }, 'cyan')
  assert.deepStrictEqual(cmykToRgb(0, 100, 0, 0), { r: 255, g: 0, b: 255 }, 'magenta')
  assert.deepStrictEqual(cmykToRgb(0, 0, 100, 0), { r: 255, g: 255, b: 0 }, 'yellow')
  assert.deepStrictEqual(cmykToRgb(0, 0, 0, 100), { r: 0, g: 0, b: 0 }, 'black')
  assert.deepStrictEqual(rgbToCmyk(0, 255, 255), { c: 100, m: 0, y: 0, k: 0 }, 'cyan back')
}

// 4. Lookup by id and by (case-insensitive) name; miss returns null.
{
  assert.strictEqual(lookupSpot('process-cyan')?.name, 'Process Cyan', 'by id')
  assert.strictEqual(lookupSpot('NAVY BLUE')?.id, 'navy', 'by name case-insensitive')
  assert.strictEqual(lookupSpot('does-not-exist'), null, 'miss')
}

// 5. RGB is derived from CMYK by construction; rgbToCmyk primaries are exact.
{
  for (const s of getSpotSwatches()) {
    assert.deepStrictEqual(s.rgb, cmykToRgb(s.cmyk.c, s.cmyk.m, s.cmyk.y, s.cmyk.k), `${s.id} rgb derived from cmyk`)
  }
  assert.deepStrictEqual(rgbToCmyk(255, 255, 255), { c: 0, m: 0, y: 0, k: 0 }, 'white is no ink')
  assert.deepStrictEqual(rgbToCmyk(0, 0, 0), { c: 0, m: 0, y: 0, k: 100 }, 'black is full K')
  assert.deepStrictEqual(rgbToCmyk(255, 0, 0), { c: 0, m: 100, y: 100, k: 0 }, 'red is M+Y')
}

// 6. nearestSpot: perceptually-nearest swatch (CIEDE2000) for an arbitrary color.
{
  assert.strictEqual(nearestSpot(255, 0, 0).id, 'coral', 'pure red maps to the nearest warm swatch')
  assert.strictEqual(nearestSpot(0, 255, 255).id, 'process-cyan', 'cyan maps to process cyan')
  assert.strictEqual(nearestSpot(255, 0, 255).id, 'process-magenta', 'magenta maps to process magenta')
  assert.strictEqual(nearestSpot(255, 255, 0).id, 'process-yellow', 'yellow maps to process yellow')
  assert.strictEqual(nearestSpot(0, 0, 0).id, 'process-black', 'black maps to process black')
  // every swatch is its own nearest match (identity / determinism)
  for (const s of getSpotSwatches()) {
    assert.strictEqual(nearestSpot(s.rgb.r, s.rgb.g, s.rgb.b).id, s.id, `${s.id} is its own nearest match`)
  }
}

console.log('Spot color validation passes: swatch set, CMYK round-trip, known conversions, derived RGB, lookup, nearestSpot.')
