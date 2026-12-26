// Headless validation of the easing library in src/editor/plugins/
// gimp-animation.ts (EASING). Every curve is anchored 0->0 and 1->1; linear is
// the identity; quad/cubic midpoints are exact. The module's utils/canvas import
// is headless-safe and EASING itself is pure math.
import assert from 'node:assert/strict'
import { EASING } from '../src/editor/plugins/gimp-animation'

const entries = Object.entries(EASING) as [string, (t: number) => number][]
assert.ok(entries.length >= 20, 'the easing library has at least 20 curves')

// Every easing curve is anchored: 0 -> 0 and 1 -> 1.
for (const [name, ease] of entries) {
  assert.ok(Math.abs(ease(0)) < 1e-9, `${name}(0) is 0`)
  assert.ok(Math.abs(ease(1) - 1) < 1e-9, `${name}(1) is 1`)
}

// linear is the identity.
assert.strictEqual(EASING.linear(0.25), 0.25, 'linear(0.25)')
assert.strictEqual(EASING.linear(0.5), 0.5, 'linear(0.5)')
assert.strictEqual(EASING.linear(0.75), 0.75, 'linear(0.75)')

// Known midpoints for the quad/cubic easings.
assert.ok(Math.abs(EASING.easeInQuad(0.5) - 0.25) < 1e-9, 'easeInQuad(0.5) = 0.25')
assert.ok(Math.abs(EASING.easeOutQuad(0.5) - 0.75) < 1e-9, 'easeOutQuad(0.5) = 0.75')
assert.ok(Math.abs(EASING.easeInOutQuad(0.5) - 0.5) < 1e-9, 'easeInOutQuad(0.5) = 0.5')
assert.ok(Math.abs(EASING.easeInCubic(0.5) - 0.125) < 1e-9, 'easeInCubic(0.5) = 0.125')

console.log('easing: ' + entries.length + ' curves anchored 0->0/1->1, linear identity, and quad/cubic midpoints verified.')