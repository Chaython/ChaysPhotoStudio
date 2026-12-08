import assert from 'node:assert/strict'
import { buildCompoundVectorMask } from '../src/editor/engine/compound-paths'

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
assert.equal(buildCompoundVectorMask([rect(0, 0)], 'union'), null)
assert.equal(buildCompoundVectorMask([rect(0, 0), { ...rect(1, 1), closed: false }], 'union'), null)
const originalX = inputs[0].anchors[0].x
const result = buildCompoundVectorMask(inputs, 'union')!
result.paths![0].anchors[0].x = 999
assert.equal(inputs[0].anchors[0].x, originalX, 'compound mask must clone source anchors')
console.log('Compound vector path validation passed')
