import assert from 'node:assert'
import { computeMeasurementValue } from '../src/editor/tools/measurement-compute'

// Distance: 3-4-5 triangle hypotenuse.
assert.strictEqual(computeMeasurementValue([{ x: 0, y: 0 }, { x: 3, y: 4 }], 'distance'), 5, '3-4-5 distance')
// Angle at a vertex: (1,0)-(0,0)-(0,1) is a right angle.
{
  const ang = computeMeasurementValue([{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }], 'angle')!
  assert.ok(Math.abs(ang - 90) < 1e-9, 'right angle')
}
// Area: 2x2 square shoelace = 4; perimeter = 8.
{
  const square = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]
  assert.strictEqual(computeMeasurementValue(square, 'area'), 4, 'square area')
  assert.strictEqual(computeMeasurementValue(square, 'perimeter'), 8, 'square perimeter')
}
// Degenerate/insufficient points return null.
assert.strictEqual(computeMeasurementValue([{ x: 0, y: 0 }], 'distance'), null, 'one point distance')
assert.strictEqual(computeMeasurementValue([{ x: 0, y: 0 }, { x: 1, y: 1 }], 'angle'), null, 'two points angle')
assert.strictEqual(computeMeasurementValue([{ x: 0, y: 0 }, { x: 1, y: 1 }], 'area'), null, 'two points area')
assert.strictEqual(computeMeasurementValue([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }], 'angle'), null, 'zero-length leg')
console.log('measurement compute: distance, vertex angle, shoelace area, perimeter and degeneracy guards verified.')
