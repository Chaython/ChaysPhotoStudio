import assert from 'node:assert/strict'
import { buildCompoundVectorMask } from '../src/editor/engine/compound-paths'
import { vectorMaskBounds } from '../src/editor/engine/vector-mask'

const rect = (x: number, y: number) => ({
  closed: true,
  anchors: [
    { x, y, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
    { x: x + 10, y, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
    { x: x + 10, y: y + 10, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
    { x, y: y + 10, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
  ],
})
const inputs = [rect(0, 0), rect(5, 5)]
for (const [operation, expected] of [
  ['union', 'add'],
  ['subtract', 'subtract'],
  ['intersect', 'intersect'],
  ['exclude', 'exclude'],
] as const) {
  const mask = buildCompoundVectorMask(inputs, operation)
  assert.ok(mask, `${operation} should build a mask`)
  assert.equal(mask.paths?.length, 2)
  assert.equal(mask.paths?.[0].op, 'add')
  assert.equal(mask.paths?.[1].op, expected)
  assert.equal(mask.enabled, true)
}
assert.deepEqual(vectorMaskBounds(buildCompoundVectorMask(inputs, 'union')!), { x: 0, y: 0, w: 15, h: 15 })
assert.deepEqual(vectorMaskBounds(buildCompoundVectorMask(inputs, 'intersect')!), { x: 5, y: 5, w: 5, h: 5 },
  'Intersect bounds tighten to the overlapping region')
assert.deepEqual(vectorMaskBounds(buildCompoundVectorMask(inputs, 'subtract')!), { x: 0, y: 0, w: 10, h: 10 },
  'Subtract keeps the enclosing extent instead of growing to include the cut shape')
assert.deepEqual(vectorMaskBounds(buildCompoundVectorMask(inputs, 'exclude')!), { x: 0, y: 0, w: 15, h: 15 },
  'Exclude covers both source extents')
assert.equal(buildCompoundVectorMask([rect(0, 0)], 'union'), null)
assert.equal(buildCompoundVectorMask([rect(0, 0), { ...rect(1, 1), closed: false }], 'union'), null)
const originalX = inputs[0].anchors[0].x
const result = buildCompoundVectorMask(inputs, 'union')!
result.paths![0].anchors[0].x = 999
assert.equal(inputs[0].anchors[0].x, originalX, 'compound mask must clone source anchors')
console.log('Compound vector path validation passed')
