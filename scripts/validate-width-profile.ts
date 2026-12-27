// Headless validation of sampleWidthProfile in src/editor/engine/width-profile.ts —
// parity line 200 (Illustrator variable-width strokes). Pure position->width
// interpolation over width points; no canvas.
import assert from 'node:assert/strict'
import { sampleWidthProfile } from '../src/editor/engine/width-profile'

// --- empty profile and a single point ---
assert.strictEqual(sampleWidthProfile([], 0.5), 0, 'empty profile samples zero')
assert.strictEqual(sampleWidthProfile([{ t: 0.5, width: 30 }], 0), 30, 'a lone point is constant')
assert.strictEqual(sampleWidthProfile([{ t: 0.5, width: 30 }], 1), 30, 'a lone point ignores t')

// --- two-point linear profile with end clamping ---
{
  const p = [{ t: 0, width: 10 }, { t: 1, width: 40 }]
  assert.strictEqual(sampleWidthProfile(p, 0), 10, 'start width')
  assert.strictEqual(sampleWidthProfile(p, 0.5), 25, 'midpoint interpolates')
  assert.strictEqual(sampleWidthProfile(p, 1), 40, 'end width')
  assert.strictEqual(sampleWidthProfile(p, -1), 10, 'below the profile clamps to the start')
  assert.strictEqual(sampleWidthProfile(p, 2), 40, 'above the profile clamps to the end')
}

// --- three-point profile interpolates through the middle vertex ---
{
  const p = [{ t: 0, width: 10 }, { t: 0.5, width: 50 }, { t: 1, width: 10 }]
  assert.strictEqual(sampleWidthProfile(p, 0.25), 30, 'quarter point rises toward the peak')
  assert.strictEqual(sampleWidthProfile(p, 0.5), 50, 'peak vertex is exact')
  assert.strictEqual(sampleWidthProfile(p, 0.75), 30, 'three-quarter point falls symmetrically')
}

// --- unsorted input is sorted by t internally ---
assert.strictEqual(sampleWidthProfile([{ t: 1, width: 40 }, { t: 0, width: 10 }], 0.5), 25, 'unsorted points still interpolate')

console.log('width profile: empty/lone-point constants, two- and three-point interpolation, clamping and unsorted input verified.')
