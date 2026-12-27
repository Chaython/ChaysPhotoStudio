// Headless validation of the shared color-readout math in
// src/editor/tools/color-readout.ts (Eyedropper / Color Sampler / Info panel):
// hexRgb (hex parsing), rgbHsl (RGB->HSL), rgbCmyk (RGB->CMYK), and readColor
// (combined readout). Pure conversions, deterministic.
import assert from 'node:assert/strict'
import { hexRgb, rgbHsl, rgbCmyk, totalInkCoverage, evaluateInkLimit, INK_LIMIT_DEFAULT, readColor, colorReadoutLines } from '../src/editor/tools/color-readout'

function near(a: number[], b: number[], eps = 1e-6): boolean {
  return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < eps)
}

// hexRgb: 6-digit, 3-digit expansion, and padding/truncation rules.
assert.ok(near(hexRgb('#FF8000'), [255, 128, 0]), '6-digit hex parses to RGB')
assert.ok(near(hexRgb('#F80'), [255, 136, 0]), '3-digit hex expands each digit')
assert.ok(near(hexRgb('12345'), [18, 52, 80]), 'a short hex is zero-padded to 6 digits')
assert.ok(near(hexRgb('#FF80001'), [255, 128, 0]), 'an over-long hex is truncated to 6 digits')

// rgbHsl: primaries and neutrals.
assert.ok(near(rgbHsl(255, 0, 0), [0, 100, 50], 1e-6), 'pure red is hue 0, full saturation, mid lightness')
assert.ok(near(rgbHsl(0, 255, 0), [120, 100, 50], 1e-6), 'pure green is hue 120')
assert.ok(near(rgbHsl(0, 0, 255), [240, 100, 50], 1e-6), 'pure blue is hue 240')
assert.ok(near(rgbHsl(0, 0, 0), [0, 0, 0], 1e-6), 'black is neutral')
assert.ok(near(rgbHsl(255, 255, 255), [0, 0, 100], 1e-6), 'white is full lightness, no saturation')

// rgbCmyk: white has no ink, black is full K, primaries map to their inks.
assert.ok(near(rgbCmyk(255, 255, 255), [0, 0, 0, 0], 1e-6), 'white is no ink')
assert.ok(near(rgbCmyk(0, 0, 0), [0, 0, 0, 100], 1e-6), 'black is full K')
assert.ok(near(rgbCmyk(255, 0, 0), [0, 100, 100, 0], 1e-6), 'red is magenta + yellow')
assert.ok(near(rgbCmyk(0, 255, 0), [100, 0, 100, 0], 1e-6), 'green is cyan + yellow')

// totalInkCoverage: sum of the four ink percentages (print ink-limit check).
assert.strictEqual(totalInkCoverage([0, 0, 0, 0]), 0, 'white has zero total ink')
assert.strictEqual(totalInkCoverage([0, 0, 0, 100]), 100, 'black is 100% K')
assert.strictEqual(totalInkCoverage([0, 100, 100, 0]), 200, 'red is 200% (M+Y)')
assert.ok(Math.abs(totalInkCoverage(rgbCmyk(128, 128, 128)) - 49.8) < 0.01, 'gray 128 is ~49.8% K')

// evaluateInkLimit: editable cap with clamping and over-limit labelling.
{
  assert.strictEqual(INK_LIMIT_DEFAULT, 300, 'default cap is 300%')
  assert.strictEqual(evaluateInkLimit(200).over, false, '200% under the default cap')
  assert.strictEqual(evaluateInkLimit(301).over, true, '301% over the default cap')
  assert.strictEqual(evaluateInkLimit(300).over, false, 'exactly at the cap is not over')
  assert.strictEqual(evaluateInkLimit(250, 240).over, true, 'a tighter cap flags 250%')
  assert.strictEqual(evaluateInkLimit(500, 1).limit, 10, 'an absurd low cap clamps to 10')
  assert.strictEqual(evaluateInkLimit(500, 9999).limit, 400, 'an absurd high cap clamps to 400')
  assert.strictEqual(evaluateInkLimit(250.4, 240).limit, 240, 'a fractional cap rounds')
  assert.strictEqual(evaluateInkLimit(200).label, '200%', 'under-cap label is the percentage')
  assert.strictEqual(evaluateInkLimit(301).label, '301% \u2014 over limit (300%)', 'over-cap label names the limit')
  assert.strictEqual(evaluateInkLimit(99.6).label, '100%', 'labels round to whole percentages')
}

// readColor: combined readout upper-cases the hex and exposes every model.
{
  const rc = readColor('#ff8000')
  assert.strictEqual(rc.hex, '#FF8000', 'readColor upper-cases the hex')
  assert.ok(near(rc.rgb, [255, 128, 0]), 'readColor rgb matches hexRgb')
  assert.strictEqual(rc.hsl.length, 3, 'readColor exposes HSL')
  assert.strictEqual(rc.lab.length, 3, 'readColor exposes Lab')
  assert.strictEqual(rc.cmyk.length, 4, 'readColor exposes CMYK')
  assert.ok(Math.abs(rc.totalInk - 149.8) < 0.01, 'readColor totalInk = C+M+Y+K')
}

// colorReadoutLines formats a color into per-mode readout strings.
assert.deepStrictEqual(colorReadoutLines('#ff0000', 'hex'), ['#FF0000'], 'hex mode uppercases')
assert.deepStrictEqual(colorReadoutLines('#ff0000', 'rgb'), ['RGB 255, 0, 0'], 'rgb mode')
assert.deepStrictEqual(colorReadoutLines('#ff0000', 'hsl'), ['HSL 0\u00b0, 100%, 50%'], 'hsl mode')
assert.deepStrictEqual(colorReadoutLines('#ff0000', 'cmyk'), ['CMYK 0%, 100%, 100%, 0%', 'Total ink 200%'], 'cmyk mode appends total ink')
{
  const all = colorReadoutLines('#ff0000')
  assert.strictEqual(all.length, 6, 'all mode emits six lines')
  assert.strictEqual(all[0], '#FF0000', 'all mode leads with hex')
}

// rgbHsl negative-hue wraparound: magenta computes hue -60 then wraps to 300.
assert.ok(near(rgbHsl(255, 0, 255), [300, 100, 50], 1e-6), 'magenta wraps to hue 300')

// rgbCmyk with a non-trivial black key (gray), not just the white/black specials.
assert.ok(near(rgbCmyk(128, 128, 128), [0, 0, 0, 49.8], 0.01), 'gray is no ink plus ~49.8% K')

// hexRgb on an empty string pads to all zeros.
assert.ok(near(hexRgb(''), [0, 0, 0]), 'an empty hex pads to black')

// colorReadoutLines lab mode formats the Lab tuple to one decimal.
assert.deepStrictEqual(colorReadoutLines('#ff0000', 'lab'), ['Lab 53.2, 80.1, 67.2'], 'lab mode')

console.log('Color readout: hexRgb parsing, rgbHsl primaries/neutrals, rgbCmyk inks, totalInkCoverage, readColor combination, and colorReadoutLines per-mode formatting verified.')
