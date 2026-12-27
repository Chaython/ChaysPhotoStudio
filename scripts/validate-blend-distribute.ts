import assert from 'node:assert'
import { distributeAlongSpine } from '../src/editor/engine/blend-distribute'

// Straight spine: three samples at t=0, 0.5, 1 with zero tangent.
{
  const samples = distributeAlongSpine([{ x: 0, y: 0 }, { x: 10, y: 0 }], { count: 3 })
  assert.ok(samples, 'straight samples')
  assert.strictEqual(samples!.length, 3, 'count honored')
  assert.deepStrictEqual([samples![0].x, samples![0].y], [0, 0], 'start point')
  assert.deepStrictEqual([samples![1].x, samples![1].y], [5, 0], 'midpoint')
  assert.deepStrictEqual([samples![2].x, samples![2].y], [10, 0], 'end point')
  assert.ok(samples!.every(s => Math.abs(s.angle) < 1e-9), 'horizontal tangent')
}
// L-shaped spine: quarter/three-quarter samples land on the right segments.
{
  const samples = distributeAlongSpine([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], { count: 5 })
  assert.ok(samples, 'L samples')
  // t=0.25 -> s=5 -> first segment (5,0), angle 0.
  assert.deepStrictEqual([samples![1].x, samples![1].y], [5, 0], 'quarter point')
  assert.ok(Math.abs(samples![1].angle) < 1e-9, 'quarter tangent horizontal')
  // t=0.75 -> s=15 -> second segment (10,5), angle pi/2.
  assert.deepStrictEqual([samples![3].x, samples![3].y], [10, 5], 'three-quarter point')
  assert.ok(Math.abs(samples![3].angle - Math.PI / 2) < 1e-9, 'three-quarter tangent vertical')
}
// Interior-only distribution avoids the endpoints.
{
  const samples = distributeAlongSpine([{ x: 0, y: 0 }, { x: 10, y: 0 }], { count: 3, endpoints: false })
  assert.ok(samples, 'interior samples')
  assert.ok(samples!.every(s => s.t > 0 && s.t < 1), 'interior t values')
  assert.deepStrictEqual([samples![0].x, samples![1].x, samples![2].x], [2.5, 5, 7.5], 'interior spacing')
}
// Guards: single point, duplicate points (zero length).
assert.strictEqual(distributeAlongSpine([{ x: 0, y: 0 }]), null, 'single point')
assert.strictEqual(distributeAlongSpine([{ x: 0, y: 0 }, { x: 0, y: 0 }]), null, 'zero length')
console.log('blend distribute: arc-length spacing, tangent orientation, interior mode and guards verified.')
