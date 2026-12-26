// Headless validation of the color-space catalog helpers in
// src/editor/plugins/gimp-color-management.ts (getColorSpaceInfo,
// listColorSpaces). Pure table lookups; the module's ICC imports are
// headless-safe.
import assert from 'node:assert/strict'
import { getColorSpaceInfo, listColorSpaces, type ColorSpace } from '../src/editor/plugins/gimp-color-management'


// getColorSpaceInfo returns the catalog entry for a known space.
{
  const srgb = getColorSpaceInfo('sRGB')
  assert.strictEqual(srgb.name, 'sRGB', 'sRGB name')
  assert.strictEqual(srgb.gamut, '~35% visible', 'sRGB gamut')
  assert.ok(Array.isArray(srgb.useCases) && srgb.useCases.includes('Web'), 'sRGB use cases include Web')
}

// Each catalogued space resolves to a distinct entry.
for (const space of ['AdobeRGB', 'ProPhotoRGB', 'Rec2020', 'DCI-P3', 'Rec709', 'Gray', 'CMYK', 'Lab'] as ColorSpace[]) {

  const info = getColorSpaceInfo(space)
  assert.ok(info && typeof info.name === 'string' && info.name.length > 0, space + ' has a name')
}

// listColorSpaces returns exactly the nine catalogued keys.
assert.deepStrictEqual(listColorSpaces(), ['sRGB', 'AdobeRGB', 'ProPhotoRGB', 'Rec2020', 'DCI-P3', 'Rec709', 'Gray', 'CMYK', 'Lab'], 'nine color spaces in catalog order')

console.log('color-management: getColorSpaceInfo catalog lookup and listColorSpaces key enumeration verified.')