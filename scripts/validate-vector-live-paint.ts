import assert from 'node:assert/strict'
import { extractShapeBuilderFaces } from '../src/editor/engine/shape-builder-topology'
import { mapVectorPaintGeometry } from '../src/editor/engine/vector-live-paint'
import type { PathAnchor } from '../src/editor/types'

const ring = (x0: number, y0: number, x1: number, y1: number): PathAnchor[] => [
  { x: x0, y: y0, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
  { x: x1, y: y0, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
  { x: x1, y: y1, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
  { x: x0, y: y1, inX: 0, inY: 0, outX: 0, outY: 0, pair: true },
]
const topology = extractShapeBuilderFaces([
  { anchors: ring(0, 0, 70, 70), closed: true },
  { anchors: ring(30, 30, 100, 100), closed: true },
], { tolerance: 0.75 })
assert.ok(topology)
assert.equal(topology.faces.length, 3, 'two intersecting closed paths create three paintable regions')
assert.deepEqual(topology.faces.map(face => face.sourceIndices.join(',')).sort(), ['0', '0,1', '1'],
  'each region retains its source-contour membership')

const anchors = ring(10, 10, 20, 20)
const paint = {
  regions: [{
    id: 'region-1', anchors, holes: [ring(12, 12, 18, 18)],
    fill: '#ff0000', opacity: 75, sourceIndices: [0, 1],
  }],
  boundaries: [{
    anchors: ring(0, 0, 20, 20), closed: true, stroke: '#111111',
    strokeWidth: 2, strokeOpacity: 90, dash: 'dashed' as const,
  }],
}
const mapped = mapVectorPaintGeometry(paint, a => ({
  ...a, x: a.x * 2 + 5, y: a.y * 3 - 4,
}), 2)
assert.equal(mapped.regions[0].anchors[0].x, 25)
assert.equal(mapped.regions[0].anchors[0].y, 26)
assert.equal(mapped.regions[0].holes?.[0][0].x, 29, 'hole contours transform with their region')
assert.equal(mapped.boundaries[0].anchors[1].y, -4, 'source boundaries transform with region geometry')
assert.equal(mapped.boundaries[0].strokeWidth, 4, 'boundary width scales with the geometry')
assert.equal(mapped.regions[0].fill, '#ff0000', 'geometry transforms do not change independent region colors')
assert.deepEqual(mapped.regions[0].sourceIndices, [0, 1], 'source membership survives geometry transforms')
assert.equal(paint.regions[0].anchors[0].x, 10, 'mapping never mutates original project geometry')
assert.equal(paint.boundaries[0].strokeWidth, 2, 'mapping never mutates original stroke metadata')

console.log('Vector Live Paint topology, independent fills, holes and geometry transforms validated')
