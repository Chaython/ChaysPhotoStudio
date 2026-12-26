// Headless validation of the IEC 61966-2-1 (sRGB) transfer functions in
// src/editor/utils/canvas.ts: sceneLinearToSrgb (EOTF) and srgbToSceneLinear
// (inverse EOTF). Pure color-management math with known anchors, a round-trip
// property, monotonicity, and the HDR-above-1 carry behavior.
import assert from 'node:assert/strict'
import { sceneLinearToSrgb, srgbToSceneLinear } from '../src/editor/utils/canvas'

function near(a: number, b: number, eps = 1e-6): boolean { return Math.abs(a - b) < eps }

// sceneLinearToSrgb anchors: the linear segment endpoint and the unit point.
assert.ok(near(sceneLinearToSrgb(0), 0), 'EOTF of 0 is 0')
assert.ok(near(sceneLinearToSrgb(0.0031308), 0.04045, 1e-5), 'EOTF at the linear threshold is ~0.04045')
assert.ok(near(sceneLinearToSrgb(1), 1), 'EOTF of 1 is 1')
assert.ok(sceneLinearToSrgb(0.5) > 0.73 && sceneLinearToSrgb(0.5) < 0.74, 'EOTF of 0.5 is ~0.735')
// HDR scene values above 1 are intentionally carried above SDR white.
assert.ok(sceneLinearToSrgb(2) > 1, 'EOTF carries scene values above 1 past SDR white')
assert.strictEqual(sceneLinearToSrgb(Number.NaN), 0, 'EOTF of NaN is 0')

// srgbToSceneLinear anchors: the inverse threshold and the unit point.
assert.ok(near(srgbToSceneLinear(0), 0), 'inverse EOTF of 0 is 0')
assert.ok(near(srgbToSceneLinear(0.04045), 0.0031308, 1e-5), 'inverse EOTF at the threshold is ~0.0031308')
assert.ok(near(srgbToSceneLinear(1), 1), 'inverse EOTF of 1 is 1')
assert.ok(srgbToSceneLinear(0.5) > 0.21 && srgbToSceneLinear(0.5) < 0.22, 'inverse EOTF of 0.5 is ~0.214')
assert.strictEqual(srgbToSceneLinear(Number.NaN), 0, 'inverse EOTF of NaN is 0')

// Round-trip: each function inverts the other across the SDR range.
for (const v of [0.1, 0.25, 0.5, 0.75, 0.9]) {
  assert.ok(near(srgbToSceneLinear(sceneLinearToSrgb(v)), v, 1e-9), 'round-trip at ' + v)
  assert.ok(near(sceneLinearToSrgb(srgbToSceneLinear(v)), v, 1e-9), 'inverse round-trip at ' + v)
}

// Monotonicity: brighter scene values map to brighter sRGB values.
assert.ok(sceneLinearToSrgb(0.1) < sceneLinearToSrgb(0.5) && sceneLinearToSrgb(0.5) < sceneLinearToSrgb(1), 'EOTF is monotonic')
assert.ok(srgbToSceneLinear(0.1) < srgbToSceneLinear(0.5) && srgbToSceneLinear(0.5) < srgbToSceneLinear(1), 'inverse EOTF is monotonic')

console.log('sRGB transfer: EOTF/inverse anchors, round-trip, monotonicity, and HDR-above-1 carry verified.')
