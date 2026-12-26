// Headless validation of the canvas working-profile default and the IEC
// 61966-2-1 transfer pair (scene-linear <-> sRGB) used for HDR previews.
// With no DOM, the working profile falls back to its 8-bit sRGB default.
import assert from 'node:assert/strict'
import { sceneLinearToSrgb, srgbToSceneLinear, currentCanvasWorkingProfile } from '../src/editor/utils/canvas'

// The working profile defaults to 8-bit sRGB when no float16/P3 context exists.
assert.deepStrictEqual(currentCanvasWorkingProfile(), { bitDepth: 8, colorSpace: 'srgb' }, 'default working profile')

// The transfer functions round-trip scene-linear values through sRGB.
for (const v of [0, 0.25, 0.5, 1]) {
  assert.ok(Math.abs(srgbToSceneLinear(sceneLinearToSrgb(v)) - v) < 1e-4, 'round-trip at ' + v)
}
// Non-finite input is clamped to black.
assert.strictEqual(sceneLinearToSrgb(NaN), 0, 'NaN maps to 0')

console.log('canvas profile: default working profile and scene-linear/sRGB transfer round-trip verified.')