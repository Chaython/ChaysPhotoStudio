// Headless validation of the image-ops color-space math in
// src/editor/image-ops/color.ts: Rec.601 luma, HSV/HSL/Lab conversions (with
// round-trips), hexToRgbTriple, hue-family membership, and rgbDist2. These are
// fundamental and were not covered by validate-color-models.ts (which tests
// OKLab/OKLCH/GIMP converters). Pure functions writing into caller arrays.
import assert from 'node:assert/strict'
import {
  luma, rgbToHsv, hsvToRgb, rgbToHsl, hslToRgb, rgbToLab, labToRgb,
  hexToRgbTriple, HUE_CENTERS, hueFamilyWeight, rgbDist2, deltaE2000,
} from '../src/editor/image-ops/color'

function near(a: number[], b: number[], eps: number): boolean {
  return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < eps)
}

// Rec.601 luma anchors.
assert.ok(Math.abs(luma(255, 255, 255) - 255) < 1e-9, 'luma of white is 255')
assert.strictEqual(luma(0, 0, 0), 0, 'luma of black is 0')
assert.ok(Math.abs(luma(255, 0, 0) - 76.245) < 1e-6, 'luma weights red at 0.299')

// HSV round-trip on the primaries and a neutral (exact in range).
{
  const hsv: number[] = [0, 0, 0]
  rgbToHsv(255, 0, 0, hsv)
  assert.ok(near(hsv, [0, 1, 1], 1e-9), 'red is hue 0, full saturation/value')
  const back: number[] = [0, 0, 0]
  hsvToRgb(hsv[0], hsv[1], hsv[2], back)
  assert.ok(near(back, [255, 0, 0], 1e-6), 'red HSV round-trips')
  rgbToHsv(0, 255, 0, hsv)
  assert.ok(near(hsv, [120, 1, 1], 1e-9), 'green is hue 120')
  rgbToHsv(128, 128, 128, hsv)
  assert.ok(near(hsv, [0, 0, 128 / 255], 1e-9), 'a neutral has zero saturation')
}

// HSL round-trip on the primaries and neutrals (exact in range).
{
  const hsl: number[] = [0, 0, 0]
  rgbToHsl(255, 0, 0, hsl)
  assert.ok(near(hsl, [0, 1, 0.5], 1e-9), 'red is hue 0, full saturation, mid lightness')
  const back: number[] = [0, 0, 0]
  hslToRgb(hsl[0], hsl[1], hsl[2], back)
  assert.ok(near(back, [255, 0, 0], 1e-6), 'red HSL round-trips')
  rgbToHsl(255, 255, 255, hsl)
  assert.ok(near(hsl, [0, 0, 1], 1e-9), 'white is full lightness, no saturation')
  rgbToHsl(0, 0, 0, hsl)
  assert.ok(near(hsl, [0, 0, 0], 1e-9), 'black is zero lightness')
}

// Lab anchors: white is L=100, black is L=0; an in-gamut color round-trips.
{
  const lab: number[] = [0, 0, 0]
  rgbToLab(255, 255, 255, lab)
  assert.ok(near(lab, [100, 0, 0], 1e-3), 'white Lab is L=100, a=b=0')
  rgbToLab(0, 0, 0, lab)
  assert.ok(near(lab, [0, 0, 0], 1e-6), 'black Lab is L=0')
  rgbToLab(255, 0, 0, lab)
  const back: number[] = [0, 0, 0]
  labToRgb(lab[0], lab[1], lab[2], back)
  assert.ok(near(back, [255, 0, 0], 1.5), 'red Lab round-trips within tolerance')
}

// hexToRgbTriple: 6-digit, 3-digit expansion, and empty fallback.
assert.ok(near(hexToRgbTriple('#FF8000'), [255, 128, 0], 1e-9), '6-digit hex triple')
assert.ok(near(hexToRgbTriple('#F80'), [255, 136, 0], 1e-9), '3-digit hex expands')
assert.ok(near(hexToRgbTriple(''), [0, 0, 0], 1e-9), 'an empty hex falls back to black')

// HUE_CENTERS are the six family centers.
assert.deepStrictEqual(HUE_CENTERS, [0, 60, 120, 180, 240, 300], 'hue centers')

// hueFamilyWeight: full within +/-16 degrees, zero at +/-44, linear between, wrap-aware.
assert.strictEqual(hueFamilyWeight(0, 0), 1, 'at the center the weight is 1')
assert.strictEqual(hueFamilyWeight(16, 0), 1, 'at +16 the weight is still 1')
assert.strictEqual(hueFamilyWeight(44, 0), 0, 'at +44 the weight is 0')
assert.ok(Math.abs(hueFamilyWeight(30, 0) - 0.5) < 1e-9, 'at +30 the weight is halfway')
assert.strictEqual(hueFamilyWeight(350, 0), 1, 'a hue 10 degrees below 0 wraps to weight 1')

// rgbDist2: zero for identical pixels, symmetric, positive for different pixels.
assert.strictEqual(rgbDist2(10, 20, 30, 10, 20, 30), 0, 'identical pixels have zero distance')
assert.ok(rgbDist2(255, 0, 0, 0, 255, 0) > 0, 'different pixels have positive distance')
assert.strictEqual(
  rgbDist2(255, 0, 0, 0, 255, 0),
  rgbDist2(0, 255, 0, 255, 0, 0),
  'rgbDist2 is symmetric',
)

// Blue hue branch (mx === bn) in rgbToHsv/rgbToHsl — earlier cases only hit the rn/gn branches.
{
  const hsv: number[] = [0, 0, 0]
  rgbToHsv(0, 0, 255, hsv)
  assert.ok(near(hsv, [240, 1, 1], 1e-9), 'blue is hue 240, full saturation/value')
  const hsl: number[] = [0, 0, 0]
  rgbToHsl(0, 0, 255, hsl)
  assert.ok(near(hsl, [240, 1, 0.5], 1e-9), 'blue is hue 240, full saturation, mid lightness')
}

// Hue wraparound and the remaining HSV/HSL sectors.
{
  const back: number[] = [0, 0, 0]
  hsvToRgb(-60, 1, 1, back)
  assert.ok(near(back, [255, 0, 255], 1e-6), 'negative hue wraps to 300 (magenta)')
  hsvToRgb(180, 1, 1, back)
  assert.ok(near(back, [0, 255, 255], 1e-6), 'hue 180 is cyan')
  hslToRgb(240, 1, 0.5, back)
  assert.ok(near(back, [0, 0, 255], 1e-6), 'HSL hue 240 is blue')
  hslToRgb(120, 1, 0.5, back)
  assert.ok(near(back, [0, 255, 0], 1e-6), 'HSL hue 120 is green')
}

// hslToRgb edge lightness: l=0 is black, l=1 is white, and s=0 is a gray.
{
  const o: number[] = [0, 0, 0]
  hslToRgb(120, 1, 0, o)
  assert.ok(near(o, [0, 0, 0], 1e-9), 'HSL lightness 0 is black')
  hslToRgb(120, 1, 1, o)
  assert.ok(near(o, [255, 255, 255], 1e-9), 'HSL lightness 1 is white')
  hslToRgb(120, 0, 0.5, o)
  assert.ok(near(o, [127.5, 127.5, 127.5], 1e-9), 'HSL saturation 0 is a mid gray')
}

// hexToRgbTriple: invalid characters fall back to black via parseInt || 0,
// a partial hex pads with zeros, and a missing '#' is accepted.
assert.ok(near(hexToRgbTriple('#GGHHII'), [0, 0, 0], 1e-9), 'invalid hex characters fall back to black')
assert.ok(near(hexToRgbTriple('#FF'), [0, 0, 255], 1e-9), 'a partial hex pads with zero bytes')
assert.ok(near(hexToRgbTriple('FF8000'), [255, 128, 0], 1e-9), 'a missing # prefix is accepted')

// labToRgb clamps an out-of-gamut Lab into the sRGB cube.
{
  const o: number[] = [0, 0, 0]
  labToRgb(50, 100, 50, o)
  assert.ok(near(o, [255, 0, 43], 1.5), 'an out-of-gamut Lab clamps into the sRGB cube')
}

// CIEDE2000 perceptual color difference — verified against the Sharma 2005
// reference pairs (the industry-standard dE00 used for color-difference
// tolerances), plus identity/symmetry and sRGB-space fixtures via rgbToLab.
{
  const dE = (l1: number[], l2: number[]) => deltaE2000(l1[0], l1[1], l1[2], l2[0], l2[1], l2[2])
  assert.ok(Math.abs(dE([50, 2.6772, -79.7751], [50, 0, -82.7485]) - 2.0425) < 1e-3, 'Sharma pair 1 = 2.0425')
  assert.ok(Math.abs(dE([50, 3.1571, -77.2803], [50, 0, -82.7485]) - 2.8615) < 1e-3, 'Sharma pair 2 = 2.8615')
  assert.ok(Math.abs(dE([50, -1.1848, -84.8006], [50, 0, -82.7485]) - 1.0) < 1e-3, 'Sharma pair 3 = 1.0000')
  assert.ok(Math.abs(dE([50, 2.5, 0], [50, 3.2972, 0]) - 1.0) < 1e-3, 'Sharma pair 4 = 1.0000')
  assert.strictEqual(dE([50, 20, -30], [50, 20, -30]), 0, 'identical Lab has zero dE')
  assert.ok(Math.abs(dE([60, -1.2379, 0.9387], [60, -1.2377, 0.9386]) - dE([60, -1.2377, 0.9386], [60, -1.2379, 0.9387])) < 1e-9, 'dE is symmetric')
  const lab = (r: number, g: number, b: number) => { const o: number[] = [0, 0, 0]; rgbToLab(r, g, b, o); return o }
  assert.ok(Math.abs(dE(lab(255, 255, 255), lab(0, 0, 0)) - 100) < 0.5, 'white vs black dE is 100')
  assert.ok(Math.abs(dE(lab(255, 0, 0), lab(0, 255, 0)) - 86.608) < 0.5, 'sRGB red vs green dE ~86.6')
  assert.ok(Math.abs(dE(lab(255, 0, 0), lab(250, 5, 5)) - 1.053) < 0.5, 'near-identical sRGB reds have small dE')
  assert.ok(dE(lab(255, 0, 0), lab(0, 0, 255)) > dE(lab(255, 0, 0), lab(250, 5, 5)), 'far colors have larger dE than near')
}

console.log('Color space: luma, HSV/HSL/Lab conversions + round-trips, hexToRgbTriple, hue centers/weight, rgbDist2, and CIEDE2000 deltaE verified.')
