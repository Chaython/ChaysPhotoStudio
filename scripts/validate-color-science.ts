// Headless validation of the color-science helpers in
// src/editor/plugins/gimp-color-profiles.ts (deltaE94, deltaE2000,
// bradfordAdaptation). The module's canvas import is headless-safe; these
// functions are pure math.
import assert from 'node:assert/strict'
import { deltaE94, deltaE2000, bradfordAdaptation } from '../src/editor/plugins/gimp-color-profiles'

// deltaE94 (CIE94, kL=kC=kH=1): identical colors differ by zero.
assert.strictEqual(deltaE94([50, 20, -10], [50, 20, -10]), 0, 'identical Lab differs by 0')

// Known single-axis differences: a 10-unit a shift and a 10-unit L shift each give 10.
assert.ok(Math.abs(deltaE94([50, 0, 0], [50, 10, 0]) - 10) < 1e-9, 'a-axis difference of 10')
assert.ok(Math.abs(deltaE94([50, 0, 0], [60, 0, 0]) - 10) < 1e-9, 'L-axis difference of 10')

// CIE94 weights the chroma scaling by the reference (lab1) chroma, so it is
// intentionally asymmetric: swapping the arguments changes sc/sh and the
// result. Assert the two orderings differ for unequal chroma.
assert.ok(Math.abs(deltaE94([50, 20, -10], [55, 25, -5]) - deltaE94([55, 25, -5], [50, 20, -10])) > 1e-6, 'deltaE94 is asymmetric (reference chroma weights sc/sh)')
// Even equal-lightness colors with different chroma weight differently.
assert.ok(Math.abs(deltaE94([50, 20, -10], [50, 40, -10]) - deltaE94([50, 40, -10], [50, 20, -10])) > 1e-6, 'deltaE94 asymmetric at equal L')


// deltaE2000 is a simplified shim that delegates to deltaE94.
assert.strictEqual(deltaE2000([50, 0, 0], [50, 10, 0]), deltaE94([50, 0, 0], [50, 10, 0]), 'deltaE2000 delegates to deltaE94')

// bradfordAdaptation with matching white points is the identity (within float tolerance).
{
  const out = bradfordAdaptation([0.3, 0.4, 0.5], [0.9505, 1.0, 1.089], [0.9505, 1.0, 1.089])
  assert.ok(Math.abs(out[0] - 0.3) < 1e-6, 'identity adapts X back')
  assert.ok(Math.abs(out[1] - 0.4) < 1e-6, 'identity adapts Y back')
  assert.ok(Math.abs(out[2] - 0.5) < 1e-6, 'identity adapts Z back')
}

// A real adaptation returns finite values (the white-point map is a simplification).
{
  const out = bradfordAdaptation([0.2, 0.3, 0.4], [0.9505, 1.0, 1.089], [0.9642, 1.0, 0.8249])
  assert.ok(out.every(v => Number.isFinite(v)), 'adaptation output is finite')
}

// deltaE94 chroma-only difference: da=db=0 makes dh2 negative, so the hue term
// collapses to 0 and only the chroma weight contributes (10 / 1.9 = 5.263...).
assert.ok(Math.abs(deltaE94([50, 20, 0], [50, 30, 0]) - 10 / (1 + 0.045 * 20)) < 1e-9, 'a chroma-only difference collapses the hue term to 0')

console.log('color-science: deltaE94 (identical 0, a/L axis 10, reference-chroma asymmetry), deltaE2000 delegation, and bradfordAdaptation identity + finite output verified.')
