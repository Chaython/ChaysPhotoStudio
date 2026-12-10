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

const pointInPolygon = (points: Array<{ x: number; y: number }>, x: number, y: number) => {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j]
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
const faceCoverageAt = (faces: Array<{ points: Array<{ x: number; y: number }>; holes?: Array<Array<{ x: number; y: number }>>; coverage: number }>, x: number, y: number) =>
  faces.reduce((total, face) => {
    if (!pointInPolygon(face.points, x, y)) return total
    if ((face.holes ?? []).some(hole => pointInPolygon(hole, x, y))) return total
    return total + face.coverage
  }, 0)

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

// Intersections computed from different flattened segment pairs can round to
// different 1e-5 grid keys. Those near-coincident vertices must be snapped
// together; otherwise the outer face becomes self-intersecting and whole
// regions disappear from Shape Builder / Divide.
const nearCoincident = extractShapeBuilderFaces([
  ring([[53, 55.75], [51.5, 64.5], [42.5, 58.75], [33.75, 51.5], [42.25, 35.75], [55.25, 45.75]]),
  ring([[53.75, 59.25], [30.5, 66.5], [37.25, 55.5]]),
], { tolerance: .75 })
assert.ok(nearCoincident)
assert.equal(nearCoincident.faces.length, 5, 'near-coincident crossings keep every bounded region')
assert.equal(faceCoverageAt(nearCoincident.faces, 52.48, 49.111), 1,
  'the lower lobe outside the second shape remains a selectable region')
assert.equal(faceCoverageAt(nearCoincident.faces, 46, 58), 2,
  'the overlap still reports two-source coverage')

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

// Pathfinder Intersect must bound the visible compound region by the
// intersection of the source extents, not the union of every component.
{
  const doc = {
    id: 'intersect-doc', name: 'Intersect', width: 100, height: 100, resolutionPpi: 72,
    layers: [] as any[], activeLayerId: null as string | null, selectedLayerIds: [] as string[],
    selection: null, savedChannels: [], savedPaths: [], history: { states: [], index: -1 },
    channelView: 'rgb', channelTarget: 'composite',
  } as unknown as PsDocument
  const layer = newLayer('shape', 'Intersect shape', 100, 100)
  layer.shape = {
    shape: 'rect', x: 0, y: 0, w: 100, h: 100, radius: 0,
    fill: '#e8a33d', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 100,
    strokeAlign: 'center', lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
  }
  layer.vectorMask = {
    enabled: true, closed: true,
    anchors: ring([[10, 10], [30, 10], [30, 30], [10, 30]]).anchors,
    paths: [
      { op: 'add', closed: true, anchors: ring([[10, 10], [30, 10], [30, 30], [10, 30]]).anchors },
      { op: 'intersect', closed: true, anchors: ring([[15, 15], [25, 15], [25, 25], [15, 25]]).anchors },
    ],
  }
  doc.layers.push(layer)
  doc.activeLayerId = layer.id
  doc.selectedLayerIds = [layer.id]
  const engine = new Engine()
  engine.docs.push(doc)
  engine.setActiveDocument(doc.id)
  assert.deepEqual(engine.layerContentRect(layer.id), { x: 15, y: 15, w: 10, h: 10 },
    'an Intersect compound shape is bounded by the overlapping extents')
  layer.vectorMask!.paths![1].anchors = ring([[50, 50], [60, 50], [60, 60], [50, 60]]).anchors
  assert.equal(engine.layerContentRect(layer.id), null,
    'an empty Intersect compound shape has no visible content bounds')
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

// Layer masks are linked to their content. Moving a masked layer must move the
// mask with it; the live-drag preview already translates the masked silhouette,
// so a fixed mask would visibly snap back on release.
{
  class FakeMaskContext {
    readonly owner: FakeMaskCanvas
    constructor(owner: FakeMaskCanvas) { this.owner = owner }
    getContextAttributes() { return { colorType: 'unorm8', colorSpace: 'srgb' } }
    getImageData(x: number, y: number, w: number, h: number) {
      const data = new Uint8ClampedArray(w * h * 4)
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) {
          const sx = x + col, sy = y + row
          if (sx < 0 || sy < 0 || sx >= this.owner.width || sy >= this.owner.height) continue
          const si = (sy * this.owner.width + sx) * 4
          const di = (row * w + col) * 4
          data.set(this.owner.pixels.subarray(si, si + 4), di)
        }
      }
      return { data, width: w, height: h, colorSpace: 'srgb' }
    }
    drawImage(src: FakeMaskCanvas, dx: number, dy: number) {
      const pixels = src.pixels.slice()
      const ox = Math.round(dx), oy = Math.round(dy)
      for (let y = 0; y < src.height; y++) {
        for (let x = 0; x < src.width; x++) {
          const tx = x + ox, ty = y + oy
          if (tx < 0 || ty < 0 || tx >= this.owner.width || ty >= this.owner.height) continue
          const si = (y * src.width + x) * 4
          if (!pixels[si + 3]) continue
          const di = (ty * this.owner.width + tx) * 4
          this.owner.pixels.set(pixels.subarray(si, si + 4), di)
        }
      }
    }
  }

  class FakeMaskCanvas {
    private _w: number
    private _h: number
    pixels: Uint8ClampedArray
    private ctx: FakeMaskContext
    constructor(w: number, h: number) {
      this._w = w
      this._h = h
      this.pixels = new Uint8ClampedArray(w * h * 4)
      this.ctx = new FakeMaskContext(this)
    }
    get width() { return this._w }
    set width(value: number) {
      this._w = Math.max(1, Math.round(value))
      this.pixels = new Uint8ClampedArray(this._w * this._h * 4)
    }
    get height() { return this._h }
    set height(value: number) {
      this._h = Math.max(1, Math.round(value))
      this.pixels = new Uint8ClampedArray(this._w * this._h * 4)
    }
    getContext() { return this.ctx }
    setAlpha(x: number, y: number, alpha: number) {
      this.pixels[(y * this._w + x) * 4 + 3] = alpha
    }
    alphaAt(x: number, y: number) {
      return this.pixels[(y * this._w + x) * 4 + 3]
    }
  }

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => new FakeMaskCanvas(1, 1) },
  })

  const doc = {
    id: 'mask-move-doc', name: 'Mask Move', width: 20, height: 20, resolutionPpi: 72,
    layers: [] as any[], activeLayerId: null as string | null, selectedLayerIds: [] as string[],
    selection: null, savedChannels: [], savedPaths: [], history: { states: [], index: -1 },
    channelView: 'rgb', channelTarget: 'composite',
  } as unknown as PsDocument
  const layer = newLayer('shape', 'Masked shape', 20, 20)
  layer.shape = {
    shape: 'rect', x: 4, y: 4, w: 8, h: 8, radius: 0,
    fill: '#e8a33d', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 100,
    strokeAlign: 'center', lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
  }
  const mask = new FakeMaskCanvas(20, 20)
  for (let y = 4; y < 8; y++) for (let x = 4; x < 8; x++) mask.setAlpha(x, y, 255)
  layer.mask = mask as unknown as HTMLCanvasElement
  doc.layers.push(layer)
  doc.activeLayerId = layer.id
  doc.selectedLayerIds = [layer.id]
  const engine = new Engine()
  engine.docs.push(doc)
  engine.setActiveDocument(doc.id)
  engine.translateLayers([layer.id], 3, 2)
  const movedMask = layer.mask as unknown as FakeMaskCanvas
  assert.equal(movedMask.alphaAt(4, 4), 0, 'the old mask silhouette is cleared')
  assert.equal(movedMask.alphaAt(7, 6), 255, 'the layer mask follows the moved layer')
  assert.equal(movedMask.alphaAt(10, 9), 255, 'the whole mask region translates')
  assert.equal(layer.shape?.x, 7, 'the masked shape content moves too')
  assert.equal(layer.shape?.y, 6, 'the masked shape content moves too')
}
console.log('Shape Builder planar topology validation passed')
