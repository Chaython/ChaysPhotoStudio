// Headless validation of the lens profile database in
// src/editor/plugins/gimp-lens-correction.ts: every profile keeps its key as
// the id and stays inside the documented profile/distortion/vignetting shapes.
import assert from 'node:assert/strict'
import { LENS_PROFILE_DATABASE } from '../src/editor/plugins/gimp-lens-correction'

const keys = Object.keys(LENS_PROFILE_DATABASE)
assert.ok(keys.length >= 14, 'the database holds at least 14 profiles')
for (const [key, profile] of Object.entries(LENS_PROFILE_DATABASE)) {
  assert.strictEqual(profile.id, key, key + ' keeps its key as the id')
  assert.ok(profile.name && profile.manufacturer && profile.model && profile.mount, key + ' has name/manufacturer/model/mount')
  assert.ok(profile.focalLength > 0, key + ' focal length is positive')
  assert.ok(profile.aperture > 0, key + ' aperture is positive')
  assert.ok(profile.resolution > 0, key + ' resolution is positive')
  for (const coeff of ['k1', 'k2', 'k3', 'p1', 'p2'] as const) {
    assert.ok(Number.isFinite(profile.distortion[coeff]), key + ' distortion.' + coeff + ' is finite')
  }
  assert.ok(profile.vignetting.coefficients.length >= 1, key + ' vignetting has coefficients')
  assert.ok(profile.vignetting.coefficients.every(Number.isFinite), key + ' vignetting coefficients are finite')
  assert.ok(profile.vignetting.centerX >= 0 && profile.vignetting.centerX <= 1, key + ' vignetting centerX is 0-1')
  assert.ok(profile.vignetting.centerY >= 0 && profile.vignetting.centerY <= 1, key + ' vignetting centerY is 0-1')
  assert.ok(profile.vignetting.maxRadius > 0, key + ' vignetting maxRadius is positive')
  assert.ok(Number.isFinite(profile.chromaticAberration.redShift), key + ' redShift is finite')
  assert.ok(Number.isFinite(profile.chromaticAberration.blueShift), key + ' blueShift is finite')
  assert.ok(Array.isArray(profile.chromaticAberration.radialProfile), key + ' radialProfile is an array')
}
// The generic profiles cover the common focal bands.
assert.ok(LENS_PROFILE_DATABASE['generic-wide']!.focalLength <= LENS_PROFILE_DATABASE['generic-telephoto']!.focalLength, 'generic wide is shorter than generic telephoto')
assert.ok(LENS_PROFILE_DATABASE['generic-fisheye']!.distortion.k1 < -0.1, 'the fisheye profile has the strongest barrel distortion')
assert.ok(LENS_PROFILE_DATABASE['generic-fisheye']!.focalLength < LENS_PROFILE_DATABASE['generic-wide']!.focalLength, 'the fisheye is the shortest generic focal length')

// Signature pinning: the Canon 24-70 profile keeps its identity and
// barrel k1; the 70-200 anchors the longer focal of the pair.
const canon2470 = LENS_PROFILE_DATABASE['canon-ef-24-70mm-f2.8l-ii']
assert.strictEqual(canon2470!.manufacturer, 'Canon', 'the canon profile names Canon')
assert.strictEqual(canon2470!.focalLength, 24, 'the 24-70 profile anchors at 24mm')
assert.strictEqual(canon2470!.distortion.k1, -0.025, 'the 24-70 profile carries barrel k1')
assert.ok(LENS_PROFILE_DATABASE['canon-ef-70-200mm-f2.8l-iii']!.focalLength > canon2470!.focalLength, 'the 70-200 anchors longer than the 24-70')

console.log('gimp-lens-correction: lens profile database keys, ids, shapes and signature pinning verified.')