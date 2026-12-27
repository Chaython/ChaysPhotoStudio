// Headless validation of the pure geometry/color/format helpers in
// src/editor/utils/canvas.ts (the module import is headless-safe).
import assert from 'node:assert/strict'
import { lerp, rectFromPoints, rectsIntersect, inflateRect, clampRectToSize, unionRect, rgbToHex, hexToRgb, rgbToHsv, hsvToRgb, linearToSrgb, srgbToLinear, luminance, radialFalloff, formatBytes, uid, combineMaskAlpha } from '../src/editor/utils/canvas'

// lerp interpolates linearly between a and b.
assert.strictEqual(lerp(0, 10, 0.5), 5, 'lerp midpoint')
assert.strictEqual(lerp(2, 8, 0), 2, 'lerp at t=0 is a')
assert.strictEqual(lerp(2, 8, 1), 8, 'lerp at t=1 is b')

// rectFromPoints normalizes two corners into an axis-aligned rect.
assert.deepStrictEqual(rectFromPoints(10, 20, 4, 6), { x: 4, y: 6, w: 6, h: 14 }, 'rectFromPoints normalizes')

// rectsIntersect is a strict overlap test (edge-touching does not intersect).
assert.strictEqual(rectsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }), true, 'overlapping rects intersect')
assert.strictEqual(rectsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 20, w: 10, h: 10 }), false, 'disjoint rects do not')
assert.strictEqual(rectsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }), false, 'edge-touching does not intersect')

// inflateRect expands every side by px.
assert.deepStrictEqual(inflateRect({ x: 5, y: 5, w: 10, h: 10 }, 2), { x: 3, y: 3, w: 14, h: 14 }, 'inflateRect')

// clampRectToSize clips a rect into [0,w]x[0,h] and floors/ceils the edges.
assert.deepStrictEqual(clampRectToSize({ x: -5, y: -5, w: 20, h: 20 }, 10, 10), { x: 0, y: 0, w: 10, h: 10 }, 'clampRectToSize clips overflow')
assert.deepStrictEqual(clampRectToSize({ x: 2, y: 2, w: 3, h: 3 }, 10, 10), { x: 2, y: 2, w: 3, h: 3 }, 'clampRectToSize keeps in-bounds')

// unionRect is the bounding box of two rects.
assert.deepStrictEqual(unionRect({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }), { x: 0, y: 0, w: 15, h: 15 }, 'unionRect')

// rgbToHex clamps/rounds each channel to two hex digits.
assert.strictEqual(rgbToHex(255, 0, 0), '#ff0000', 'rgbToHex red')
assert.strictEqual(rgbToHex(16, 16, 16), '#101010', 'rgbToHex pads')
assert.strictEqual(rgbToHex(300, -5, 0), '#ff0000', 'rgbToHex clamps out-of-range')

// linearToSrgb applies the sRGB transfer function and scales to 0..255.
assert.strictEqual(linearToSrgb(0), 0, 'linearToSrgb(0)')
assert.ok(Math.abs(linearToSrgb(1) - 255) < 1e-6, 'linearToSrgb(1) is 255 (within float tolerance)')
assert.ok(linearToSrgb(0.5) > 180 && linearToSrgb(0.5) < 195, 'linearToSrgb(0.5) is mid-gamma')

// formatBytes picks B/KB/MB with one decimal.
assert.strictEqual(formatBytes(512), '512 B', 'formatBytes bytes')
assert.strictEqual(formatBytes(1024), '1.0 KB', 'formatBytes kilobytes')
assert.strictEqual(formatBytes(5 * 1024 * 1024), '5.0 MB', 'formatBytes megabytes')

// uid returns a non-empty string and varies across calls.
assert.strictEqual(typeof uid(), 'string', 'uid is a string')
assert.ok(uid().length > 0, 'uid is non-empty')
assert.notStrictEqual(uid(), uid(), 'uid varies')

// srgbToLinear is the inverse of linearToSrgb (0..255 -> 0..1 linear).
assert.strictEqual(srgbToLinear(0), 0, 'srgbToLinear(0)')
assert.ok(Math.abs(srgbToLinear(255) - 1) < 1e-6, 'srgbToLinear(255) is 1 (within float tolerance)')

// luminance is the Rec.709-weighted sum of linear channels.
assert.strictEqual(luminance(0, 0, 0), 0, 'luminance black')
assert.ok(Math.abs(luminance(255, 255, 255) - 1) < 1e-6, 'luminance white is 1 (within float tolerance)')

// radialFalloff builds a soft radial mask: 1 at the centre, 0 at the rim.
{
  const f = radialFalloff(10)
  assert.strictEqual(f.length, 21 * 21, 'radialFalloff size is (ceil(2r)+1)^2')
  assert.strictEqual(f[10 * 21 + 10], 1, 'centre is fully opaque')
  assert.ok(f[10 * 21 + 20] < 1e-9, 'rim is fully faded (within float tolerance)')
}

// hexToRgb parses #rgb / #rrggbb and falls back to white on invalid input.
assert.deepStrictEqual(hexToRgb('#ff0000'), [255, 0, 0], 'hexToRgb full form')
assert.deepStrictEqual(hexToRgb('#f00'), [255, 0, 0], 'hexToRgb shorthand')
assert.deepStrictEqual(hexToRgb('not-a-color'), [255, 255, 255], 'hexToRgb invalid falls back to white')

// rgbToHsv returns hue 0-360, saturation/value 0-100.
assert.deepStrictEqual(rgbToHsv(255, 0, 0).map(v => Math.round(v)), [0, 100, 100], 'red is hue 0')
assert.deepStrictEqual(rgbToHsv(0, 255, 0).map(v => Math.round(v)), [120, 100, 100], 'green is hue 120')
assert.deepStrictEqual(rgbToHsv(255, 255, 255).map(v => Math.round(v)), [0, 0, 100], 'white is unsaturated')
assert.deepStrictEqual(rgbToHsv(0, 0, 0).map(v => Math.round(v)), [0, 0, 0], 'black is value 0')
// The max===b (blue) hue branch and the negative-hue wrap are untested above.
assert.deepStrictEqual(rgbToHsv(0, 0, 255).map(v => Math.round(v)), [240, 100, 100], 'blue is hue 240')
assert.ok(Math.abs(rgbToHsv(255, 0, 100)[0] - 336.47058823529414) < 1e-9, 'a negative hue wraps by +360')

// hsvToRgb is the inverse; a round-trip recovers the source colour.
assert.deepStrictEqual(hsvToRgb(0, 100, 100).map(v => Math.round(v)), [255, 0, 0], 'hsvToRgb red')
assert.deepStrictEqual(hsvToRgb(120, 100, 100).map(v => Math.round(v)), [0, 255, 0], 'hsvToRgb green')
{
  const [h, s, v] = rgbToHsv(200, 100, 50)
  const back = hsvToRgb(h, s, v).map(x => Math.round(x))
  assert.deepStrictEqual(back, [200, 100, 50], 'HSV round-trip recovers the colour')
}
// The remaining hue sectors: each 60-degree band assigns a distinct component pair.
assert.deepStrictEqual(hsvToRgb(90, 100, 100).map(v => Math.round(v)), [128, 255, 0], 'hue 90 is yellow-green (r=x, g=c)')
assert.deepStrictEqual(hsvToRgb(150, 100, 100).map(v => Math.round(v)), [0, 255, 128], 'hue 150 is spring green (g=c, b=x)')
assert.deepStrictEqual(hsvToRgb(210, 100, 100).map(v => Math.round(v)), [0, 128, 255], 'hue 210 is azure (g=x, b=c)')
assert.deepStrictEqual(hsvToRgb(270, 100, 100).map(v => Math.round(v)), [128, 0, 255], 'hue 270 is violet (r=x, b=c)')

// combineMaskAlpha combines two alpha buffers per mode (add=max, subtract=max(0,a-b), intersect=min).
{
  const a = new Uint8ClampedArray([255, 100, 0, 50])
  const b = new Uint8ClampedArray([100, 200, 255, 50])
  assert.deepStrictEqual(Array.from(combineMaskAlpha(a, b, 'add')), [255, 200, 255, 50], 'add takes the max')
  assert.deepStrictEqual(Array.from(combineMaskAlpha(a, b, 'subtract')), [155, 0, 0, 0], 'subtract clamps at 0')
  assert.deepStrictEqual(Array.from(combineMaskAlpha(a, b, 'intersect')), [100, 100, 0, 50], 'intersect takes the min')
  assert.deepStrictEqual(Array.from(combineMaskAlpha(new Uint8ClampedArray([10, 0]), new Uint8ClampedArray([50, 5]), 'subtract')), [0, 0], 'subtract never goes negative')
  assert.strictEqual(combineMaskAlpha(a, b, 'add').length, 4, 'output length matches input')
}

// formatBytes boundaries: the KB/MB switch and one-decimal rounding.
assert.strictEqual(formatBytes(1536), '1.5 KB', 'formatBytes rounds KB to one decimal')
assert.strictEqual(formatBytes(1024 * 1024 - 1), '1024.0 KB', 'formatBytes keeps the last KB below the MB switch')
assert.strictEqual(formatBytes(1572864), '1.5 MB', 'formatBytes renders 1.5 MB exactly')

// linearToSrgb uses the low linear segment below 0.0031308 and clamps negatives to 0.
assert.ok(Math.abs(linearToSrgb(0.001) - 3.2946) < 1e-9, 'linearToSrgb low segment scales by 12.92')
assert.strictEqual(linearToSrgb(-0.1), 0, 'linearToSrgb clamps a negative input to 0')

// srgbToLinear uses the low linear segment below 0.04045 (divides by 12.92).
assert.ok(Math.abs(srgbToLinear(10) - 0.003035269835488375) < 1e-12, 'srgbToLinear low segment divides by 12.92')

// luminance weights each linear channel by its Rec.709 coefficient.
assert.ok(Math.abs(luminance(255, 0, 0) - 0.2126) < 1e-9, 'luminance weights red at 0.2126')
assert.ok(Math.abs(luminance(0, 255, 0) - 0.7152) < 1e-9, 'luminance weights green at 0.7152')

// rgbToHex pads a single-digit channel to two hex digits.
assert.strictEqual(rgbToHex(1, 1, 1), '#010101', 'rgbToHex pads single-digit channels')

console.log('canvas-helpers: lerp, rectFromPoints, rectsIntersect, inflateRect, clampRectToSize, unionRect, rgbToHex, hexToRgb, rgbToHsv, hsvToRgb, linearToSrgb, srgbToLinear, luminance, radialFalloff, formatBytes, uid, combineMaskAlpha verified.')