// Headless validation of interpolateBlendShapes/blendEasing in
// src/editor/engine/blend.ts — parity line 199 (Illustrator blend tool and
// spine). Pure evenly-spaced polygon interpolation with easing; no canvas.
import assert from 'node:assert/strict'
import { interpolateBlendShapes, blendEasing, type BlendPoint } from '../src/editor/engine/blend'

const P = (x: number, y: number): BlendPoint => ({ x, y })
const a = [P(0, 0), P(10, 0), P(10, 10), P(0, 10)]
const b = [P(20, 0), P(30, 0), P(30, 10), P(20, 10)]

// --- one linear step is the midpoint of corresponding points ---
{
  const steps = interpolateBlendShapes(a, b, 1)
  assert.strictEqual(steps.length, 1, 'one step yields one intermediate polygon')
  assert.deepStrictEqual(steps[0], [P(10, 0), P(20, 0), P(20, 10), P(10, 10)], 'midpoint averages endpoints')
}

// --- three steps are evenly spaced at t = 1/4, 1/2, 3/4 ---
{
  const steps = interpolateBlendShapes(a, b, 3)
  assert.strictEqual(steps.length, 3, 'three steps yield three polygons')
  assert.strictEqual(steps[0][0].x, 5, 'first step is a quarter of the way')
  assert.strictEqual(steps[1][0].x, 10, 'second step is halfway')
  assert.strictEqual(steps[2][0].x, 15, 'third step is three quarters')
}

// --- mismatched lengths, empty input and non-positive steps yield no blend ---
assert.deepStrictEqual(interpolateBlendShapes(a, [P(0, 0), P(1, 1)], 3), [], 'mismatched lengths blend to nothing')
assert.deepStrictEqual(interpolateBlendShapes([], [], 3), [], 'empty input blends to nothing')
assert.deepStrictEqual(interpolateBlendShapes(a, b, 0), [], 'zero steps blend to nothing')
assert.deepStrictEqual(interpolateBlendShapes(a, b, -2), [], 'negative steps blend to nothing')

// --- easing maps t through the curve ---
assert.strictEqual(blendEasing(0.25, 'ease-in'), 0.0625, 'ease-in is quadratic')
assert.strictEqual(blendEasing(0.25, 'ease-out'), 0.4375, 'ease-out mirrors ease-in')
assert.strictEqual(blendEasing(0.25, 'ease-in-out'), 0.15625, 'ease-in-out is smoothstep')
assert.strictEqual(blendEasing(0.5, 'ease-in-out'), 0.5, 'smoothstep is symmetric at the midpoint')
for (const easing of ['linear', 'ease-in', 'ease-out', 'ease-in-out'] as const) {
  assert.strictEqual(blendEasing(0, easing), 0, `${easing} starts at 0`)
  assert.strictEqual(blendEasing(1, easing), 1, `${easing} ends at 1`)
}
assert.strictEqual(blendEasing(-1, 'linear'), 0, 't is clamped below')
assert.strictEqual(blendEasing(2, 'linear'), 1, 't is clamped above')

// --- easing bends the blend: one ease-in step lands at 25% toward b ---
{
  const steps = interpolateBlendShapes([P(0, 0)], [P(10, 0)], 1, 'ease-in')
  assert.strictEqual(steps[0][0].x, 2.5, 'ease-in midpoint is 25% of the way')
}

console.log('blend interpolation: midpoint, even spacing, guards, easing curves and eased blend verified.')
