// Headless validation of ColorPickerManager in
// src/editor/plugins/gimp-color-picker.ts — the pure color state and math:
// current color, history (unshift + maxHistory cap) and saved-sample CRUD,
// options merge, color harmonies, WCAG contrast, nearest named color, all-format
// color info and palette export. The canvas sample/pick/palette-from-image paths
// need a live canvas and are out of scope; everything here is pure.
import assert from 'node:assert/strict'
import { ColorPickerManager, type ColorSample } from '../src/editor/plugins/gimp-color-picker'

const mgr = new ColorPickerManager()
const sample = (color: string, id: string): ColorSample => ({
  id, color,
  rgb: { r: 0, g: 0, b: 0 }, hsl: { h: 0, s: 0, l: 0 }, hsv: { h: 0, s: 0, v: 0 },
  lab: { l: 0, a: 0, b: 0 }, cmyk: { c: 0, m: 0, y: 0, k: 0 }, xyz: { x: 0, y: 0, z: 0 },
  oklab: { l: 0, a: 0, b: 0 }, oklch: { l: 0, c: 0, h: 0 }, lch: { l: 0, c: 0, h: 0 },
  position: { x: 0, y: 0 }, timestamp: 0, locked: false,
})

// --- initial state + current color ---
assert.strictEqual(mgr.getCurrentColor(), '#000000', 'default current color is black')
assert.strictEqual(mgr.getHistory().length, 0, 'history starts empty')
assert.strictEqual(mgr.getSamples().length, 0, 'samples start empty')
assert.strictEqual(mgr.getOptions().maxHistory, 50, 'default max history')
mgr.setCurrentColor('#FF0000')
assert.strictEqual(mgr.getCurrentColor(), '#FF0000', 'current color updated')

// --- history: most-recent-first + cap ---
mgr.addToHistory(sample('#FF0000', 'h1'))
mgr.addToHistory(sample('#00FF00', 'h2'))
assert.strictEqual(mgr.getHistory()[0]!.id, 'h2', 'history is most-recent-first')
mgr.setOptions({ maxHistory: 3 })
for (const id of ['a', 'b', 'c']) mgr.addToHistory(sample('#0000FF', id))
assert.strictEqual(mgr.getHistory().length, 3, 'history capped at maxHistory')
assert.strictEqual(mgr.getHistory()[0]!.id, 'c', 'most recent survives the cap')
assert.strictEqual(mgr.removeFromHistory('c'), true, 'removeFromHistory removes')
assert.strictEqual(mgr.getHistory().some(s => s.id === 'c'), false, 'removed id gone from history')
assert.strictEqual(mgr.removeFromHistory('nope'), false, 'removeFromHistory on missing is false')
mgr.clearHistory()
assert.strictEqual(mgr.getHistory().length, 0, 'clearHistory empties')

// --- saved samples CRUD ---
mgr.addSample(sample('#FF0000', 's1'))
mgr.addSample(sample('#00FF00', 's2'))
assert.strictEqual(mgr.getSamples().length, 2, 'two samples stored')
assert.strictEqual(mgr.removeSample('s1'), true, 'removeSample removes')
assert.strictEqual(mgr.removeSample('nope'), false, 'removeSample on missing is false')
mgr.clearSamples()
assert.strictEqual(mgr.getSamples().length, 0, 'clearSamples empties')

// --- options merge ---
mgr.setOptions({ valueFormat: 'rgb' })
assert.strictEqual(mgr.getOptions().valueFormat, 'rgb', 'option merged')
assert.strictEqual(mgr.getOptions().maxHistory, 3, 'unrelated option preserved')

// --- color harmonies (base red) ---
const harm = mgr.getHarmonies('#FF0000')
assert.strictEqual(harm.complementary[0], '#FF0000', 'harmony keeps the base first')
assert.strictEqual(harm.complementary[1]!.toLowerCase(), '#00ffff', 'complementary of red is cyan')
assert.strictEqual(harm.triadic.length, 3, 'triadic has three')
assert.strictEqual(harm.tetradic.length, 4, 'tetradic has four')
assert.strictEqual(harm.analogous.length, 3, 'analogous has three')
assert.strictEqual(harm.monochromatic.length, 5, 'monochromatic has five')
assert.strictEqual(harm.splitComplementary.length, 3, 'split-complementary has three')

// --- WCAG contrast ---
assert.ok(Math.abs(mgr.getContrastRatio('#FFFFFF', '#000000') - 21) < 0.01, 'black/white contrast is 21')
assert.ok(Math.abs(mgr.getContrastRatio('#000000', '#FFFFFF') - 21) < 0.01, 'contrast is symmetric')
const wcagAA = mgr.checkWCAGCompliance('#000000', '#FFFFFF', 'AA', 'normal')
assert.strictEqual(wcagAA.pass, true, 'black/white passes AA')
assert.strictEqual(wcagAA.required, 4.5, 'AA normal requires 4.5')
assert.strictEqual(mgr.checkWCAGCompliance('#000000', '#FFFFFF', 'AAA', 'normal').required, 7, 'AAA normal requires 7')
assert.strictEqual(mgr.checkWCAGCompliance('#000000', '#FFFFFF', 'AA', 'large').required, 3, 'AA large requires 3')
assert.strictEqual(mgr.checkWCAGCompliance('#777777', '#777777', 'AA', 'normal').pass, false, 'identical colors fail AA')

// --- nearest named color ---
assert.strictEqual(mgr.getNearestNamedColor('#000000').name, 'Black', 'black nearest is Black')
assert.strictEqual(mgr.getNearestNamedColor('#FFFFFF').name, 'White', 'white nearest is White')

// --- all-format color info ---
const info = mgr.getColorInfo('#FF0000')
assert.strictEqual(info.hex, '#FF0000', 'info echoes hex')
assert.strictEqual(info.rgb, 'rgb(255, 0, 0)', 'info rgb at 8-bit precision')
assert.ok(info.hsl.startsWith('hsl(') && info.lab.startsWith('lab(') && info.cmyk.startsWith('cmyk('), 'other formats present')

// --- palette export ---
mgr.addSample(sample('#FF0000', 'p1'))
mgr.addSample(sample('#00FF00', 'p2'))
assert.deepStrictEqual(JSON.parse(mgr.exportPalette('json')).map((s: ColorSample) => s.id), ['p1', 'p2'], 'json export lists samples')
assert.ok(mgr.exportPalette('css').includes('--color-p1:'), 'css export uses custom properties')
assert.ok(mgr.exportPalette('gpl').startsWith('GIMP Palette'), 'gpl export carries the GIMP header')

// --- subscribe/notify ---
let count = 0
const unsub = mgr.subscribe(() => { count++ })
mgr.setCurrentColor('#123456')
assert.ok(count > 0, 'setCurrentColor notifies')
const before = count
unsub()
mgr.setCurrentColor('#654321')
assert.strictEqual(count, before, 'unsubscribed listener is silent')

console.log('color picker manager: current color, history cap, sample CRUD, options merge, harmonies, WCAG contrast, named colors, color info, palette export and notify verified.')
