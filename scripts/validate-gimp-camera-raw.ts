// Headless validation of the Camera Raw settings and presets in
// src/editor/plugins/gimp-camera-raw.ts: the defaults stay well-formed and
// every preset value is finite, with valid enum fields where present.
import assert from 'node:assert/strict'
import { DEFAULT_CAMERA_RAW_SETTINGS, CAMERA_RAW_PRESETS } from '../src/editor/plugins/gimp-camera-raw'

const whiteBalances = new Set(['auto','daylight','cloudy','shade','tungsten','fluorescent','flash','custom'])
const uprights = new Set(['off','auto','level','vertical','full','guided'])

// The defaults: enums valid, point curve anchored, blending/midpoint in range.
assert.ok(whiteBalances.has(DEFAULT_CAMERA_RAW_SETTINGS.basic.whiteBalance), 'default white balance is valid')
assert.ok(typeof DEFAULT_CAMERA_RAW_SETTINGS.basic.profile === 'string', 'default profile is a string')
for (const value of Object.values(DEFAULT_CAMERA_RAW_SETTINGS.basic)) {
  if (typeof value === 'number') assert.ok(Number.isFinite(value), 'default basic value is finite')
}
assert.ok(DEFAULT_CAMERA_RAW_SETTINGS.toneCurve.pointCurve.length >= 2, 'default point curve has at least two points')
for (const [input, output] of DEFAULT_CAMERA_RAW_SETTINGS.toneCurve.pointCurve) {
  assert.ok(input >= 0 && input <= 255 && output >= 0 && output <= 255, 'default point curve values are 0-255')
}
assert.ok(DEFAULT_CAMERA_RAW_SETTINGS.colorGrading.blending >= 0 && DEFAULT_CAMERA_RAW_SETTINGS.colorGrading.blending <= 100, 'default blending is 0-100')
assert.ok(DEFAULT_CAMERA_RAW_SETTINGS.effects.vignette.midpoint >= 0 && DEFAULT_CAMERA_RAW_SETTINGS.effects.vignette.midpoint <= 100, 'default vignette midpoint is 0-100')
assert.ok(uprights.has(DEFAULT_CAMERA_RAW_SETTINGS.geometry.upright), 'default upright is valid')

// Presets: six named looks; every present value is finite and enums valid.
assert.strictEqual(Object.keys(CAMERA_RAW_PRESETS).length, 6, 'six camera raw presets')
function walk(value: unknown, path: string) {
  if (typeof value === 'number') { assert.ok(Number.isFinite(value), path + ' is finite'); return }
  if (typeof value === 'string') return
  if (Array.isArray(value)) { value.forEach((item, i) => walk(item, path + '[' + i + ']')); return }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (key === 'whiteBalance') assert.ok(whiteBalances.has(item as string), path + '.whiteBalance is valid')
      if (key === 'upright') assert.ok(uprights.has(item as string), path + '.upright is valid')
      walk(item, path + '.' + key)
    }
  }
}
for (const [key, preset] of Object.entries(CAMERA_RAW_PRESETS)) {
  assert.ok(key, 'preset key is non-empty')
  walk(preset, key)
}

// Preset signatures: each preset carries its defining values.
assert.strictEqual(CAMERA_RAW_PRESETS.bw.basic?.saturation, -100, 'the bw preset fully desaturates')
assert.strictEqual(CAMERA_RAW_PRESETS.portrait.basic?.exposure, 0.2, 'the portrait preset lifts exposure')
assert.strictEqual(CAMERA_RAW_PRESETS.landscape.basic?.contrast, 15, 'the landscape preset raises contrast')
const vintageCurve = CAMERA_RAW_PRESETS.vintage.toneCurve?.pointCurve
assert.ok(vintageCurve && vintageCurve.length === 5, 'the vintage preset has a five-point curve')
assert.deepStrictEqual(vintageCurve?.[0], [0, 15], 'the vintage curve lifts the black point')
assert.strictEqual(CAMERA_RAW_PRESETS.cinematic.colorGrading?.shadows?.hue, 210, 'the cinematic preset tints shadows toward hue 210')
const xpCurve = CAMERA_RAW_PRESETS['cross-process'].toneCurve?.pointCurve
assert.deepStrictEqual(xpCurve?.[0], [0, 20], 'the cross-process curve opens at [0, 20]')

console.log('gimp-camera-raw: defaults, point curve, preset finiteness and preset signatures verified.')