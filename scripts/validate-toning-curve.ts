import assert from 'node:assert'
import { buildToningCurve } from '../src/editor/image-ops/toning-curve'

// Two points give a straight line: midpoint stays at the chord value.
{
  const curve = buildToningCurve([{ x: 0, y: 0 }, { x: 1, y: 1 }])
  assert.ok(curve, 'two-point curve builds')
  assert.ok(Math.abs(curve!(0.5) - 0.5) < 1e-9, 'two-point midpoint')
  assert.ok(Math.abs(curve!(0.25) - 0.25) < 1e-9, 'two-point quarter')
}
// S-curve: control values are reproduced exactly and monotonicity holds.
{
  const pts = [{ x: 0, y: 0 }, { x: 0.25, y: 0.1 }, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.9 }, { x: 1, y: 1 }]
  const curve = buildToningCurve(pts)
  assert.ok(curve, 's-curve builds')
  for (const p of pts) assert.ok(Math.abs(curve!(p.x) - p.y) < 1e-9, `control ${p.x} reproduced`)
  let prev = -Infinity
  for (let i = 0; i <= 100; i++) {
    const v = curve!(i / 100)
    assert.ok(v >= prev - 1e-9, 'monotone non-decreasing')
    prev = v
  }
  assert.ok(curve!(0.5) > 0.4 && curve!(0.5) < 0.6, 'midpoint near chord')
}
// Clamping: out-of-domain inputs take the endpoint values.
{
  const curve = buildToningCurve([{ x: 0.2, y: 0.3 }, { x: 0.8, y: 0.7 }])
  assert.ok(curve, 'clamped curve builds')
  assert.strictEqual(curve!(-1), 0.3, 'below domain clamps to first')
  assert.strictEqual(curve!(2), 0.7, 'above domain clamps to last')
  assert.strictEqual(curve!(NaN), 0.3, 'NaN clamps to first')
}
// Guards: fewer than two points, duplicate x, non-finite values.
assert.strictEqual(buildToningCurve([{ x: 0, y: 0 }]), null, 'one point rejected')
assert.strictEqual(buildToningCurve([{ x: 0, y: 0 }, { x: 0, y: 1 }]), null, 'duplicate x rejected')
assert.strictEqual(buildToningCurve([{ x: 0, y: 0 }, { x: NaN, y: 1 }]), null, 'non-finite rejected')
console.log('toning curve: monotone cubic sampling, control reproduction, clamping and guards verified.')
