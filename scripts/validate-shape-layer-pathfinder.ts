import assert from 'node:assert/strict'
import { shapeSpecToClosedAnchors } from '../src/editor/engine/shape-path-anchors'
import type { ShapeSpec } from '../src/editor/types'

const spec = (shape: ShapeSpec['shape'], overrides: Partial<ShapeSpec> = {}): ShapeSpec => ({
  shape, x: 10, y: 20, w: 100, h: 60, radius: 12,
  fill: '#fff', stroke: null, strokeWidth: 0, sides: 5, starInset: 45,
  ...overrides,
})

for (const shape of ['rect', 'rounded-rect', 'ellipse', 'triangle', 'polygon', 'star'] as const) {
  const anchors = shapeSpecToClosedAnchors(spec(shape))
  assert.ok(anchors && anchors.length >= 3, `${shape} should convert to closed anchors`)
  assert.ok(anchors.every(a => [a.x, a.y, a.inX, a.inY, a.outX, a.outY].every(Number.isFinite)))
}
assert.equal(shapeSpecToClosedAnchors(spec('line')), null, 'open line geometry is not a closed boolean operand')
assert.equal(shapeSpecToClosedAnchors(spec('path', { pathClosed: false, pathAnchors: [] })), null)
assert.equal(shapeSpecToClosedAnchors(spec('path', {
  pathClosed: true,
  pathAnchors: [
    { x: 0, y: 0, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
    { x: 10, y: 0, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
    { x: 10, y: 10, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
  ],
}))?.length, 3)
const ellipse = shapeSpecToClosedAnchors(spec('ellipse'))!
assert.ok(ellipse.some(a => Math.abs(a.outY) > 0), 'ellipse retains smooth Bézier handles')
const rounded = shapeSpecToClosedAnchors(spec('rounded-rect'))!
assert.equal(rounded.length, 8)
assert.ok(rounded.some(a => Math.abs(a.inX) + Math.abs(a.inY) + Math.abs(a.outX) + Math.abs(a.outY) > 0))
console.log('Independent shape Pathfinder geometry validation passed')
