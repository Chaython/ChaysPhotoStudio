// Headless validation of the pure color-science helpers in
// src/editor/plugins/gimp-color-profiles.ts: the sRGB<->XYZ and XYZ<->Lab
// conversions and the CIE76 color difference. (The module's utils/canvas
// import is headless-safe.) Round-trips avoid hand-computed constants.
import assert from 'node:assert/strict'
import { rgbToXyz, xyzToRgb, xyzToLab, labToXyz, deltaE76, BUILT_IN_PROFILES, DEFAULT_COLOR_MANAGEMENT, ColorManagement, type ColorProfile } from '../src/editor/plugins/gimp-color-profiles'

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

// DEFAULT_COLOR_MANAGEMENT: the shipped manager defaults.
assert.equal(DEFAULT_COLOR_MANAGEMENT.profiles.size, Object.keys(BUILT_IN_PROFILES).length, 'manager starts with every built-in profile')
assert.deepStrictEqual(
  [DEFAULT_COLOR_MANAGEMENT.activeInputProfile, DEFAULT_COLOR_MANAGEMENT.activeDisplayProfile, DEFAULT_COLOR_MANAGEMENT.activeOutputProfile, DEFAULT_COLOR_MANAGEMENT.activeDocumentProfile],
  ['srgb', 'srgb', 'srgb', 'srgb'],
  'all active slots default to srgb')
assert.strictEqual(DEFAULT_COLOR_MANAGEMENT.proofSetup, null, 'no proof setup by default')
assert.equal(DEFAULT_COLOR_MANAGEMENT.customProfiles.size, 0, 'no custom profiles by default')

// ColorManagement registry (pure Map-based; importProfile is FileReader-bound).
function customProfile(id: string): ColorProfile {
  return {
    id, name: 'Custom ' + id, description: 'test custom profile', data: new ArrayBuffer(8),
    type: 'display', colorSpace: 'rgb', pcs: 'xyz',
    whitePoint: { x: 0.3127, y: 0.329, z: 0.3583 }, chromaticAdaptation: 'bradford',
    manufacturer: 'Test', model: 'T-1', copyright: 'none', calibrationDate: '2026-01-01',
    fileSize: 8, isDefault: false, isSystem: false,
  }
}
{
  const cm = new ColorManagement()
  assert.strictEqual(cm.getProfile('srgb')?.name, 'sRGB IEC61966-2.1', 'a built-in profile resolves')
  assert.strictEqual(cm.getProfile('nope'), undefined, 'an unknown profile is undefined')
  assert.equal(cm.getAllProfiles().length, Object.keys(BUILT_IN_PROFILES).length, 'built-ins only at first')
  const cs = cm.getProfilesByType('color-space')
  assert.ok(cs.length > 0 && cs.every(p => p.type === 'color-space'), 'type filter keeps only color-space profiles')
  assert.ok(cs.some(p => p.id === 'srgb'), 'srgb is a color-space profile')
  const rgb = cm.getProfilesByColorSpace('rgb')
  assert.ok(rgb.length > 0 && rgb.every(p => p.colorSpace === 'rgb'), 'color-space filter keeps only rgb profiles')

  cm.addCustomProfile(customProfile('mine'))
  assert.strictEqual(cm.getProfile('mine')?.name, 'Custom mine', 'a custom profile resolves')
  assert.equal(cm.getAllProfiles().length, Object.keys(BUILT_IN_PROFILES).length + 1, 'custom profile is listed')
  assert.throws(() => cm.addCustomProfile(customProfile('srgb')), /already exists/, 'a built-in id is rejected')
  assert.throws(() => cm.addCustomProfile(customProfile('mine')), /already exists/, 'a duplicate custom id is rejected')
  assert.strictEqual(cm.exportProfile('mine')?.byteLength, 8, 'exportProfile returns the custom data')
  assert.strictEqual(cm.exportProfile('nope'), null, 'exportProfile of an unknown id is null')
  assert.strictEqual(cm.removeCustomProfile('srgb'), false, 'a built-in cannot be removed')
  assert.strictEqual(cm.removeCustomProfile('mine'), true, 'a custom profile is removed')
  assert.strictEqual(cm.removeCustomProfile('mine'), false, 'removing a missing custom profile is false')

  assert.strictEqual(cm.setInputProfile('adobe-rgb'), true, 'setting a known input profile succeeds')
  assert.strictEqual(cm.getActiveProfiles().input, 'adobe-rgb', 'the active input profile updated')
  assert.strictEqual(cm.setInputProfile('nope'), false, 'setting an unknown input profile fails')
  assert.strictEqual(cm.getActiveProfiles().input, 'adobe-rgb', 'a failed set leaves the active profile')
  assert.strictEqual(cm.setDisplayProfile('prophoto'), true, 'display profile set')
  assert.strictEqual(cm.setDocumentProfile('cmyk-us-web'), true, 'document profile set')

  const setup = { name: 'ISO Coated', profileId: 'srgb' } as never
  cm.setProofSetup(setup)
  assert.strictEqual(cm.getProofSetup(), setup, 'proof setup round-trips')
  cm.clearProofSetup()
  assert.strictEqual(cm.getProofSetup(), null, 'clearing the proof setup nulls it')
}

console.log('color profiles: sRGB/XYZ/Lab conversions, D65 white point, round-trips, deltaE76, DEFAULT_COLOR_MANAGEMENT defaults and the ColorManagement registry verified.')
