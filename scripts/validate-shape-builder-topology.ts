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
assert.deepEqual(overlap.faces.map(face => face.sourceIndices.join(',')).sort(), ['0', '0,1', '1'],
  'each atomic face records exactly which source contours cover it')
assert.ok(overlap.faces.every(face => !face.holes?.length), 'overlapping faces must not report holes')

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

// A contour inside another contour must become a hole in the enclosing face,
// not a second face that covers the same area.
const nested = extractShapeBuilderFaces([
  ring([[0, 0], [100, 0], [100, 100], [0, 100]]),
  ring([[25, 25], [75, 25], [75, 75], [25, 75]]),
])
assert.ok(nested)
assert.equal(nested.faces.length, 2, 'nested contours still expose the inner face')
const outerFace = nested.faces.find(face => face.area > 9000)!
const innerFace = nested.faces.find(face => face.area < 3000)!
assert.equal(outerFace.holes?.length, 1, 'the enclosing face cuts out the nested contour')
assert.ok((outerFace.holes?.[0].length ?? 0) >= 4, 'the hole keeps an editable closed contour')
assert.ok(outerFace.holes?.[0].every(point => point.x >= 25 && point.x <= 75 && point.y >= 25 && point.y <= 75),
  'the hole follows the nested contour')
assert.equal(innerFace.holes, undefined, 'the innermost face has no holes')
assert.deepEqual(outerFace.sourceIndices, [0], 'the annular face belongs only to the outer source')
assert.deepEqual(innerFace.sourceIndices, [0, 1], 'the nested face records both covering source contours')

const triple = extractShapeBuilderFaces([
  ring([[0, 0], [100, 0], [100, 100], [0, 100]]),
  ring([[20, 20], [80, 20], [80, 80], [20, 80]]),
  ring([[40, 40], [60, 40], [60, 60], [40, 60]]),
])
assert.ok(triple)
assert.equal(triple.faces.length, 3)
const [outermost, middle, innermost] = [...triple.faces].sort((a, b) => b.area - a.area)
assert.equal(outermost.holes?.length, 1, 'a face only cuts out its immediate nested child')
assert.equal(middle.holes?.length, 1, 'the middle ring cuts out the innermost face')
assert.equal(innermost.holes, undefined)
console.log('Shape Builder planar topology validation passed')
