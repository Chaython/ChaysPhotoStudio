// Headless validation of the layer-style and adjustment-layer default tables in
// src/editor/plugins/gimp-layer-effects.ts and gimp-adjustment-layers.ts.
import assert from 'node:assert/strict'
import { DEFAULT_LAYER_EFFECTS, LAYER_STYLE_PRESETS } from '../src/editor/plugins/gimp-layer-effects'
import { ADJUSTMENT_DEFAULTS } from '../src/editor/plugins/gimp-adjustment-layers'

// The default layer effects start empty with a fixed global light.
assert.deepStrictEqual(DEFAULT_LAYER_EFFECTS.effects, [], 'the default effects list is empty')
assert.strictEqual(DEFAULT_LAYER_EFFECTS.globalLight.angle, 120, 'the default light angle')
assert.strictEqual(DEFAULT_LAYER_EFFECTS.globalLight.altitude, 30, 'the default light altitude')

// Style presets: every preset is a well-formed effects document.
assert.strictEqual(Object.keys(LAYER_STYLE_PRESETS).length, 6, 'six layer style presets')
const effectTypes = new Set(['drop-shadow','inner-shadow','outer-glow','inner-glow','bevel-emboss','satin','color-overlay','gradient-overlay','pattern-overlay','stroke','stroke-gradient','stroke-pattern'])
for (const [key, style] of Object.entries(LAYER_STYLE_PRESETS)) {
  assert.ok(Number.isFinite(style.globalLight.angle) && style.globalLight.angle >= 0 && style.globalLight.angle <= 360, key + ' light angle is 0-360')
  assert.ok(Number.isFinite(style.globalLight.altitude) && style.globalLight.altitude >= 0 && style.globalLight.altitude <= 90, key + ' light altitude is 0-90')
  assert.ok(style.effects.length >= 1, key + ' has at least one effect')
  for (const effect of style.effects) {
    assert.ok(effectTypes.has(effect.type), key + ' effect type is valid')
    assert.strictEqual(typeof effect.enabled, 'boolean', key + ' effect enabled is a boolean')
    assert.ok(effect.params && typeof effect.params === 'object', key + ' effect has params')
  }
}

// Adjustment defaults cover every adjustment type with finite values.
const adjustmentTypes = ['levels','curves','brightness-contrast','exposure','vibrance','hue-saturation','color-balance','black-white','photo-filter','channel-mixer','selective-color','gradient-map','posterize','threshold','invert','camera-raw','shadow-highlight','color-lookup','equalize','desaturate','hdr-toning']
assert.deepStrictEqual(Object.keys(ADJUSTMENT_DEFAULTS).sort(), [...adjustmentTypes].sort(), 'every adjustment type has defaults')
for (const [key, defaults] of Object.entries(ADJUSTMENT_DEFAULTS)) {
  for (const [field, value] of Object.entries(defaults)) {
    assert.ok(value === null || ['number','string','boolean','object'].includes(typeof value), key + '.' + field + ' is JSON-like')
    if (typeof value === 'number') assert.ok(Number.isFinite(value), key + '.' + field + ' is finite')
  }
}
assert.strictEqual(ADJUSTMENT_DEFAULTS['levels']!.gamma, 1.0, 'levels gamma defaults to 1')
assert.strictEqual(ADJUSTMENT_DEFAULTS['levels']!.inputLow, 0, 'levels input low defaults to 0')
assert.strictEqual(ADJUSTMENT_DEFAULTS['levels']!.inputHigh, 255, 'levels input high defaults to 255')

// Signature pinning: chrome layers bevel-emboss then gradient-overlay;
// drop-shadow uses a multiply blend.
const chrome = LAYER_STYLE_PRESETS.chrome
assert.ok(chrome.effects.length === 2, 'chrome layers exactly two effects')
assert.strictEqual(chrome.effects[0].type, 'bevel-emboss', 'chrome opens with bevel-emboss')
assert.strictEqual(chrome.effects[1].type, 'gradient-overlay', 'chrome closes with gradient-overlay')
assert.strictEqual(LAYER_STYLE_PRESETS['drop-shadow'].effects[0].params.blendMode, 'multiply', 'drop-shadow uses a multiply blend')

console.log('gimp-layer-effects-adjustments: style presets, adjustment default coverage, levels defaults and signature pinning verified.')