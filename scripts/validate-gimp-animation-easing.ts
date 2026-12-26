// Headless validation of the easing table and default animation settings in
// src/editor/plugins/gimp-animation.ts: every easing pins the endpoints and
// the smooth families stay monotonic over the unit interval.
import assert from 'node:assert/strict'
import { EASING, DEFAULT_ANIMATION_SETTINGS } from '../src/editor/plugins/gimp-animation'

const keys = Object.keys(EASING)
assert.strictEqual(keys.length, 28, 'twenty-eight easing functions')
for (const key of keys) assert.strictEqual(typeof EASING[key as keyof typeof EASING], 'function', key + ' is a function')

// Every easing maps 0 -> 0 and 1 -> 1.
for (const [key, fn] of Object.entries(EASING)) {
  assert.ok(Math.abs(fn(0)) < 1e-9, key + ' pins zero')
  assert.ok(Math.abs(fn(1) - 1) < 1e-9, key + ' pins one')
}

// The smooth families are monotonic over the unit interval; back/elastic/bounce
// intentionally overshoot, so they are only endpoint-checked above.
const monotonic = keys.filter(k => !/Back|Elastic|Bounce/.test(k))
for (const key of monotonic) {
  const fn = EASING[key as keyof typeof EASING]
  let prev = fn(0)
  for (let i = 1; i <= 100; i++) {
    const value = fn(i / 100)
    assert.ok(value >= prev - 1e-9, key + ' is monotonic at t=' + (i / 100))
    prev = value
  }
}

// Midpoints stay near the unit interval for the smooth families; the
// overshoot families (back/elastic/bounce) are only endpoint-checked.
for (const key of monotonic) {
  const mid = EASING[key as keyof typeof EASING](0.5)
  assert.ok(mid >= -0.05 && mid <= 1.05, key + ' midpoint stays near [0,1]')
}

// The default animation settings are a well-formed frame budget.
assert.ok(DEFAULT_ANIMATION_SETTINGS.width > 0 && DEFAULT_ANIMATION_SETTINGS.height > 0, 'default frame size is positive')
assert.ok(DEFAULT_ANIMATION_SETTINGS.fps > 0, 'default fps is positive')
assert.ok(Number.isInteger(DEFAULT_ANIMATION_SETTINGS.loopCount) && DEFAULT_ANIMATION_SETTINGS.loopCount >= 0, 'loop count is a non-negative integer')
assert.match(DEFAULT_ANIMATION_SETTINGS.backgroundColor, /^#[0-9a-f]{6}$/i, 'default background is a hex triplet')
assert.ok(DEFAULT_ANIMATION_SETTINGS.defaultFrameDuration > 0, 'default frame duration is positive')

// Signature pinning: linear is the identity, quad easings mirror at 0.5,
// and the default animation document is a 512x512 12fps white canvas.
assert.strictEqual(EASING.linear(0.5), 0.5, 'linear is the identity at 0.5')
assert.strictEqual(EASING.easeInQuad(0.5), 0.25, 'easeInQuad is 0.25 at 0.5')
assert.strictEqual(EASING.easeOutQuad(0.5), 0.75, 'easeOutQuad is 0.75 at 0.5')
assert.strictEqual(DEFAULT_ANIMATION_SETTINGS.width, 512, 'the default canvas is 512 wide')
assert.strictEqual(DEFAULT_ANIMATION_SETTINGS.fps, 12, 'the default frame rate is 12fps')
assert.strictEqual(DEFAULT_ANIMATION_SETTINGS.backgroundColor, '#ffffff', 'the default background is white')

console.log('gimp-animation-easing: easing endpoints, monotonic families, midpoints, default settings and signature pinning verified.')