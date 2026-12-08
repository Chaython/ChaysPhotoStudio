import assert from 'node:assert/strict'
import { extractShapeBuilderFaces } from '../src/editor/engine/shape-builder-topology'
import { Engine } from '../src/editor/engine/engine'
import { newLayer } from '../src/editor/engine/document'
import type { PathAnchor, PsDocument, ShapeSpec } from '../src/editor/types'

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

// The engine must materialize a holed face as a compound vector mask; a plain
// path shape would fill the nested region and recreate the original overlap.
{
  const spec = (x: number, y: number, w: number, h: number): ShapeSpec => ({
    shape: 'rect', x, y, w, h, radius: 0, fill: '#e8a33d', fillOpacity: 100,
    stroke: null, strokeWidth: 0, strokeOpacity: 100, strokeAlign: 'center',
    lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
  })
  const doc = {
    id: 'divide-doc', name: 'Divide', width: 100, height: 100, resolutionPpi: 72,
    layers: [] as any[], activeLayerId: null as string | null, selectedLayerIds: [] as string[],
    selection: null, savedChannels: [], savedPaths: [], history: { states: [], index: -1 },
    channelView: 'rgb', channelTarget: 'composite',
  } as unknown as PsDocument
  const outer = newLayer('shape', 'Outer', 100, 100)
  outer.shape = spec(0, 0, 100, 100)
  const inner = newLayer('shape', 'Inner', 100, 100)
  inner.shape = spec(25, 25, 50, 50)
  doc.layers.push(outer, inner)
  doc.activeLayerId = inner.id
  doc.selectedLayerIds = [outer.id, inner.id]
  const engine = new Engine()
  engine.docs.push(doc)
  engine.setActiveDocument(doc.id)
  const created = engine.divideShapeLayers([outer.id, inner.id])
  assert.equal(created.length, 2, 'Divide creates the ring and the inner region')
  const ringFace = created.find(layer => !!layer.vectorMask?.paths?.length)
  const innerFace = created.find(layer => !layer.vectorMask?.paths?.length)
  assert.ok(ringFace && innerFace, 'divide results include a compound ring and a plain inner face')
  assert.deepEqual(ringFace!.vectorMask!.paths!.map(path => path.op), ['add', 'subtract'],
    'the ring adds its outer contour and subtracts the nested contour')
  assert.ok((innerFace!.shape?.pathAnchors?.length ?? 0) >= 3,
    'the inner region stays a plain editable path')
}

// Moving a generated region must carry its document-space geometry: custom
// path anchors, the path box, and every compound vector-mask contour.
{
  const doc = {
    id: 'move-doc', name: 'Move', width: 100, height: 100, resolutionPpi: 72,
    layers: [] as any[], activeLayerId: null as string | null, selectedLayerIds: [] as string[],
    selection: null, savedChannels: [], savedPaths: [], history: { states: [], index: -1 },
    channelView: 'rgb', channelTarget: 'composite',
  } as unknown as PsDocument
  const pathLayer = newLayer('shape', 'Path shape', 100, 100)
  pathLayer.shape = {
    shape: 'path', x: 10, y: 20, w: 40, h: 30, radius: 0,
    fill: '#e8a33d', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 100,
    strokeAlign: 'center', lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
    pathClosed: true,
    pathAnchors: ring([[10, 20], [50, 20], [50, 50], [10, 50]]).anchors,
  }
  const maskLayer = newLayer('shape', 'Compound shape', 100, 100)
  maskLayer.shape = {
    shape: 'rect', x: 0, y: 0, w: 100, h: 100, radius: 0,
    fill: '#e8a33d', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 100,
    strokeAlign: 'center', lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
  }
  maskLayer.vectorMask = {
    enabled: true, closed: true,
    anchors: ring([[0, 0], [20, 0], [20, 20], [0, 20]]).anchors,
    paths: [
      { op: 'add', closed: true, anchors: ring([[0, 0], [20, 0], [20, 20], [0, 20]]).anchors },
      { op: 'subtract', closed: true, anchors: ring([[5, 5], [15, 5], [15, 15], [5, 15]]).anchors },
    ],
  }
  doc.layers.push(pathLayer, maskLayer)
  doc.activeLayerId = pathLayer.id
  doc.selectedLayerIds = [pathLayer.id, maskLayer.id]
  const engine = new Engine()
  engine.docs.push(doc)
  engine.setActiveDocument(doc.id)
  engine.translateLayers(doc.selectedLayerIds, 7, 3)

  assert.equal(pathLayer.shape?.x, 17, 'a path shape box moves with the layer')
  assert.equal(pathLayer.shape?.y, 23, 'a path shape box moves with the layer')
  assert.equal(pathLayer.shape?.pathAnchors?.[0].x, 17, 'path anchors move with the layer')
  assert.equal(pathLayer.shape?.pathAnchors?.[0].y, 23, 'path anchors move with the layer')
  assert.equal(maskLayer.vectorMask?.anchors[0].x, 7, 'the primary vector-mask contour moves')
  assert.equal(maskLayer.vectorMask?.paths?.[0].anchors[0].x, 7, 'compound add contours move')
  assert.equal(maskLayer.vectorMask?.paths?.[1].anchors[0].x, 12, 'compound subtract contours move')
  assert.deepEqual(engine.layerContentRect(maskLayer.id), { x: 7, y: 3, w: 20, h: 20 },
    'a compound shape is bounded by its visible mask, not its document-sized backing fill')

  doc.activeLayerId = pathLayer.id
  engine.nudgeActiveLayer(2, 4)
  assert.equal(pathLayer.shape?.x, 19, 'arrow-key nudge moves the path box')
  assert.equal(pathLayer.shape?.pathAnchors?.[0].x, 19, 'arrow-key nudge moves path anchors')

  doc.activeLayerId = maskLayer.id
  engine.nudgeActiveLayer(-1, 0)
  assert.equal(maskLayer.vectorMask?.anchors[0].x, 6, 'arrow-key nudge moves the vector mask')
  assert.equal(maskLayer.vectorMask?.paths?.[0].anchors[0].x, 6, 'arrow-key nudge moves compound add contours')
  assert.equal(maskLayer.vectorMask?.paths?.[1].anchors[0].x, 11, 'arrow-key nudge moves compound subtract contours')
}
console.log('Shape Builder planar topology validation passed')
