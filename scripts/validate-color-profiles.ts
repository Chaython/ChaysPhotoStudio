// Headless validation of the pure color-science helpers in
// src/editor/plugins/gimp-color-profiles.ts: the sRGB<->XYZ and XYZ<->Lab
// conversions and the CIE76 color difference. (The module's utils/canvas
// import is headless-safe.) Round-trips avoid hand-computed constants.
import assert from 'node:assert/strict'
import { rgbToXyz, xyzToRgb, xyzToLab, labToXyz, deltaE76 } from '../src/editor/plugins/gimp-color-profiles'

// sRGB white (1,1,1) maps to the D65 white point used by XYZ/Lab.
const [wx, wy, wz] = rgbToXyz(1, 1, 1)
assert.ok(Math.abs(wx - 0.95047) < 1e-4, 'white X is the D65 reference')
assert.ok(Math.abs(wy - 1.0) < 1e-4, 'white Y is 1')
assert.ok(Math.abs(wz - 1.08883) < 1e-4, 'white Z is the D65 reference')

// The D65 white point converts to Lab (100, 0, 0).
const [wl, wa, wb] = xyzToLab(wx, wy, wz)
assert.ok(Math.abs(wl - 100) < 1e-3, 'white L is 100')
assert.ok(Math.abs(wa) < 1e-3, 'white a is 0')
assert.ok(Math.abs(wb) < 1e-3, 'white b is 0')

// XYZ -> sRGB -> XYZ round-trips for in-gamut colors.
for (const [r, g, b] of [[0.5, 0.5, 0.5], [0.2, 0.4, 0.6], [1, 0, 0]] as const) {
  const [x, y, z] = rgbToXyz(r, g, b)
  const [br, bg, bb] = xyzToRgb(x, y, z)
  assert.ok(Math.abs(br - r) < 1e-4 && Math.abs(bg - g) < 1e-4 && Math.abs(bb - b) < 1e-4, `XYZ round-trips (${r},${g},${b})`)
}

// Lab -> XYZ -> Lab round-trips.
for (const [l, a, b] of [[50, 20, -30], [80, -10, 40]] as const) {
  const [x, y, z] = labToXyz(l, a, b)
  const [bl, ba, bb] = xyzToLab(x, y, z)
  assert.ok(Math.abs(bl - l) < 1e-3 && Math.abs(ba - a) < 1e-3 && Math.abs(bb - b) < 1e-3, `Lab round-trips (${l},${a},${b})`)
}

// CIE76: identical colors are 0 apart; a 3-4-5 offset measures 5.
assert.strictEqual(deltaE76([50, 20, -30], [50, 20, -30]), 0, 'identical Lab is 0 apart')
assert.strictEqual(deltaE76([50, 0, 0], [50, 3, 4]), 5, 'a 3-4-5 Lab offset is 5 apart')

console.log('color profiles: sRGB/XYZ/Lab conversions, D65 white point, round-trips, and deltaE76 verified.')
