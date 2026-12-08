import assert from 'node:assert/strict'
import { extractShapeBuilderFaces } from '../src/editor/engine/shape-builder-topology'
import type { PathAnchor } from '../src/editor/types'

const ring = (points: Array<[number, number]>) => ({
  closed: true,
  anchors: points.map(([x, y]): PathAnchor => ({
    x, y, inX: 0, inY: 0, outX: 0, outY: 0, pair: true,
  })),
})

const overlap = extractShapeBuilderFaces([
  ring([[0, 0], [10, 0], [10, 10], [0, 10]]),
  ring([[5, 0], [15, 0], [15, 10], [5, 10]]),
])
assert.ok(overlap)
assert.equal(overlap.faces.length, 3, 'two overlapping rectangles produce three bounded atomic faces')
assert.deepEqual(overlap.faces.map(face => Math.round(face.area)).sort((a, b) => a - b), [50, 50, 50])
assert.equal(overlap.faces.filter(face => face.coverage === 2).length, 1, 'overlap face has two-source coverage')
assert.equal(overlap.faces.filter(face => face.coverage === 1).length, 2, 'outer faces have one-source coverage')

const disjoint = extractShapeBuilderFaces([
  ring([[0, 0], [4, 0], [4, 4], [0, 4]]),
  ring([[10, 0], [14, 0], [14, 4], [10, 4]]),
])
assert.equal(disjoint?.faces.length, 2, 'disjoint shapes remain independently selectable')

const adjacent = extractShapeBuilderFaces([
  ring([[0, 0], [5, 0], [5, 10], [0, 10]]),
  ring([[5, 0], [10, 0], [10, 10], [5, 10]]),
])
assert.equal(adjacent?.faces.length, 2, 'adjacent shapes sharing a full edge remain two faces')

const crossing = extractShapeBuilderFaces([
  ring([[0, 0], [10, 10], [0, 10], [10, 0]]),
])
assert.ok(crossing && crossing.faces.length === 2, 'self-crossing contour is split into bounded faces')

assert.equal(extractShapeBuilderFaces([{ ...ring([[0, 0], [10, 0], [10, 10]]), closed: false }]), null,
  'open contour sets are rejected')
console.log('Shape Builder planar topology validation passed')
