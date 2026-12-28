import { strict as assert } from 'node:assert'
import { engine } from '../src/editor/engine/engine'
import type { Layer, PsDocument, Rect, TransformSpec, PathAnchor, TextSpec, ShapeSpec } from '../src/editor/types'

class TestCanvas {
  width = 2
  height = 2
  getContext() {
    return ctxMock()
  }
}
function ctxMock() {
  let font = ''
  return {
    drawImage: () => undefined,
    clearRect: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    putImageData: () => undefined,
    getImageData: () => ({ data: new Uint8ClampedArray(0), width: 0, height: 0 }),
    createImageData: () => ({ data: new Uint8ClampedArray(0), width: 0, height: 0 }),
    getContextAttributes: () => ({}),
    translate: () => undefined,
    scale: () => undefined,
    rotate: () => undefined,
    get imageSmoothingEnabled() { return true },
    set imageSmoothingEnabled(_: boolean) { },
    get imageSmoothingQuality() { return 'high' },
    set imageSmoothingQuality(_: string) { },
    get font() { return font },
    set font(v: string) { font = v },
    measureText: () => ({ width: 40 }),
    fillStyle: '',
    textAlign: '',
    textBaseline: '',
    strokeStyle: '',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    beginPath: () => undefined,
    rect: () => undefined,
    clip: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    bezierCurveTo: () => undefined,
    closePath: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    setLineDash: () => undefined,
    fillText: () => undefined,
  }
}
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { createElement: () => new TestCanvas() },
})
Object.defineProperty(globalThis, 'ImageData', {
  configurable: true,
  value: class ImageData {
    data: Uint8ClampedArray
    width: number
    height: number
    constructor(data: Uint8ClampedArray | number[], width: number, height: number) {
      this.data = data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data)
      this.width = width
      this.height = height
    }
  },
})

let failures = 0
function check(cond: boolean, msg: string) {
  if (!cond) { failures++; console.error('FAIL: ' + msg) }
  else console.log('ok: ' + msg)
}
function covers(r: Rect, doc: { width: number; height: number }) {
  return r.x <= 0 && r.y <= 0 && r.x + r.w >= doc.width && r.y + r.h >= doc.height
}
function reset() {
  engine.docs = []
  ;(engine as any)._activeId = null
}
function makeDoc(w: number, h: number, layers: Layer[], activeId?: string): PsDocument {
  const doc: PsDocument = {
    id: 'doc', name: 'Test', width: w, height: h, resolutionPpi: 72,
    activeLayerId: activeId ?? layers[0]!.id,
    selectedLayerIds: undefined,
    layers,
    savedChannels: [],
    selection: null,
    channelView: 'rgb',
    view: { zoom: 1, panX: 0, panY: 0, rotation: 0 },
    history: { states: [], index: -1 },
    dirty: false, previewFilter: null, previewAdjustment: null,
    _epoch: 1, guides: [],
    _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeV: 0, _liveDrag: null,
  } as unknown as PsDocument
  engine.docs.push(doc)
  ;(engine as any)._activeId = doc.id
  return doc
}
function rasterLayer(id: string, w: number, h: number, ox: number, oy: number): Layer {
  const c = new TestCanvas(); c.width = w; c.height = h
  return {
    id, name: id, kind: 'raster', visible: true, opacity: 100, blendMode: 'normal',
    locked: false, clipped: false, canvas: c, source: null!, mask: null!, hdrPixels: null,
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    offsetX: ox, offsetY: oy, _v: 1, _mv: 1,
  } as unknown as Layer
}

reset()
{
  const doc = makeDoc(200, 200, [rasterLayer('r1', 100, 100, 50, 50)], 'r1')
  const s = engine.expandLayerToFrame('r1', 'global')!
  check(s === 2, 'raster scale is 2')
  const r = engine.layerContentRect('r1')!
  check(covers(r, doc), 'raster content rect covers doc')
  const l = doc.layers.find(x => x.id === 'r1')!
  check(l.offsetX === 0 && l.offsetY === 0, 'raster offset recentered to (0,0)')
  check(l.canvas!.width === 200 && l.canvas!.height === 200, 'raster resampled to 200x200')
}

reset()
{
  const doc = makeDoc(400, 300, [rasterLayer('r2', 100, 100, 10, 10)], 'r2')
  const s = engine.expandLayerToFrame('r2', 'global')!
  check(s === 4, 'raster2 scale is 4')
  const r = engine.layerContentRect('r2')!
  check(covers(r, doc), 'raster2 content rect covers doc')
  const l = doc.layers.find(x => x.id === 'r2')!
  check(l.offsetX === 0 && l.offsetY === -50, 'raster2 offset mapped to (0,-50)')
}

reset()
{
  const src = new TestCanvas(); src.width = 100; src.height = 100
  const doc = makeDoc(400, 300, [{
    id: 'sm1', kind: 'smart', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: src, mask: null!, hdrPixels: null,
    transform: { x: 150, y: 150, scale: 1, rotation: 0 } as TransformSpec,
    smartFilters: [], maskEnabled: true, vectorMask: null, adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1,
  } as unknown as Layer], 'sm1')
  const s = engine.expandLayerToFrame('sm1', 'global')!
  check(s === 4, 'smart scale is 4')
  const r = engine.layerContentRect('sm1')!
  check(covers(r, doc), 'smart content rect covers doc')
  const l = doc.layers.find(x => x.id === 'sm1')!
  const t = l.transform!
  check(Math.abs(t.scale - 4) < 1e-9, 'smart scale *4')
  check(Math.abs(t.x - 200) < 1e-6 && Math.abs(t.y - 150) < 1e-6, 'smart anchor mapped to docCenter')
}

reset()
{
  const src = new TestCanvas(); src.width = 100; src.height = 100
  const quad = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }, { x: 100, y: 200 }]
  const doc = makeDoc(400, 300, [{
    id: 'sm2', kind: 'smart', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: src, mask: null!, hdrPixels: null,
    transform: { x: 150, y: 150, scale: 1, rotation: 0, quad } as TransformSpec,
    smartFilters: [], maskEnabled: true, vectorMask: null, adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1,
  } as unknown as Layer], 'sm2')
  const s = engine.expandLayerToFrame('sm2', 'global')!
  check(s === 4, 'smart-quad scale is 4')
  const r = engine.layerContentRect('sm2')!
  check(covers(r, doc), 'smart-quad content rect covers doc')
  const l = doc.layers.find(x => x.id === 'sm2')!
  const t = l.transform!
  check(Math.abs(t.scale - 4) < 1e-9, 'smart-quad scale *4')
  const q = t.quad!
  check(Math.abs(q[0]!.x - 0) < 1e-6 && Math.abs(q[0]!.y - (-50)) < 1e-6, 'smart-quad TL mapped (0,-50)')
  check(Math.abs(q[1]!.x - 400) < 1e-6 && Math.abs(q[1]!.y - (-50)) < 1e-6, 'smart-quad TR mapped (400,-50)')
}

reset()
{
  const src = new TestCanvas(); src.width = 100; src.height = 100
  const quad = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }, { x: 100, y: 200 }]
  const warp = {
    u: [0, 1], v: [0, 1],
    points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
  }
  const doc = makeDoc(400, 300, [{
    id: 'sm3', kind: 'smart', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: src, mask: null!, hdrPixels: null,
    transform: { x: 150, y: 150, scale: 1, rotation: 0, quad, warp } as TransformSpec,
    smartFilters: [], maskEnabled: true, vectorMask: null, adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1,
  } as unknown as Layer], 'sm3')
  const s = engine.expandLayerToFrame('sm3', 'global')!
  check(s === 4, 'smart-warp scale is 4')
  const r = engine.layerContentRect('sm3')!
  check(covers(r, doc), 'smart-warp content rect covers doc')
  const l = doc.layers.find(x => x.id === 'sm3')!
  check(Math.abs(l.transform!.scale - 4) < 1e-9, 'smart-warp scale *4')
  check(l.transform!.warp !== undefined, 'smart-warp warp preserved')
}

reset()
{
  const doc = makeDoc(200, 200, [{
    id: 'tx1', kind: 'text', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: null!, mask: null!, hdrPixels: null, transform: null,
    smartFilters: [], maskEnabled: true, vectorMask: null, adjustment: null,
    text: { content: 'Hi', fontFamily: 'Arial', fontSize: 20, color: '#000', bold: false, italic: false,
      lineHeight: 1.2, tracking: 0, x: 40, y: 40, boxWidth: 80, boxHeight: 40 } as TextSpec,
    shape: null, blendIf: null, fx: null, _v: 1, _mv: 1,
  } as unknown as Layer], 'tx1')
  const s = engine.expandLayerToFrame('tx1', 'global')!
  check(s === 5, 'text scale is 5')
  const l = doc.layers.find(x => x.id === 'tx1')!
  const t = l.text!
  check(Math.abs(t.x - (-100)) < 1e-6 && Math.abs(t.y - 0) < 1e-6, 'text origin mapped to (-100,0)')
  check(Math.abs(t.fontSize - 100) < 1e-6, 'text fontSize *5')
  check(Math.abs(t.boxWidth! - 400) < 1e-6, 'text boxWidth *5')
  const r = engine.layerContentRect('tx1')!
  check(covers(r, doc), 'text content rect covers doc')
}

reset()
{
  const doc = makeDoc(400, 300, [{
    id: 'sh1', kind: 'shape', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: null!, mask: null!, hdrPixels: null, transform: null,
    smartFilters: [], maskEnabled: true, vectorMask: null, adjustment: null, text: null,
    shape: { x: 50, y: 60, w: 100, h: 80, shape: 'rect' } as ShapeSpec,
    blendIf: null, fx: null, _v: 1, _mv: 1,
  } as unknown as Layer], 'sh1')
  const s = engine.expandLayerToFrame('sh1', 'global')!
  check(s === 4, 'shape scale is 4')
  const r = engine.layerContentRect('sh1')!
  check(covers(r, doc), 'shape content rect covers doc')
  const l = doc.layers.find(x => x.id === 'sh1')!
  const sh = l.shape!
  check(Math.abs(sh.x - 0) < 1e-6 && Math.abs(sh.y - (-10)) < 1e-6, 'shape rect mapped (0,-10)')
  check(Math.abs(sh.w - 400) < 1e-6 && Math.abs(sh.h - 320) < 1e-6, 'shape 400x320')
}

reset()
{
  const anchor: PathAnchor = { x: 60, y: 70, inX: 0, inY: -10, outX: 0, outY: 10, pair: false }
  const doc = makeDoc(400, 300, [{
    id: 'sh2', kind: 'shape', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: null!, mask: null!, hdrPixels: null, transform: null,
    smartFilters: [], maskEnabled: true,
    vectorMask: { anchors: [anchor], closed: true, enabled: true },
    adjustment: null, text: null,
    shape: { x: 50, y: 60, w: 100, h: 80, shape: 'rect' } as ShapeSpec,
    blendIf: null, fx: null, _v: 1, _mv: 1,
  } as unknown as Layer], 'sh2')
  const s = engine.expandLayerToFrame('sh2', 'global')!
  check(s === 4, 'shape+vmask scale is 4')
  const l = doc.layers.find(x => x.id === 'sh2')!
  const vm = l.vectorMask!
  check(Math.abs(vm.anchors[0]!.x - 40) < 1e-6 && Math.abs(vm.anchors[0]!.y - 30) < 1e-6, 'vector mask anchor mapped (40,30)')
  check(Math.abs(vm.anchors[0]!.inX - 0) < 1e-6 && Math.abs(vm.anchors[0]!.inY - (-40)) < 1e-6, 'vector mask inY *4 (-40)')
  check(Math.abs(vm.anchors[0]!.outY - 40) < 1e-6, 'vector mask outY *4 (40)')
  const r = engine.layerContentRect('sh2')!
  check(covers(r, doc), 'shape+vmask content rect covers doc')
  check(Math.abs((r.x + r.w / 2) - doc.width / 2) < 1e-6 && Math.abs((r.y + r.h / 2) - doc.height / 2) < 1e-6, 'masked-shape content rect center is doc center')
}

reset()
{
  const mask = new TestCanvas(); mask.width = 200; mask.height = 300
  const doc = makeDoc(200, 300, [rasterLayer('r3', 100, 100, 50, 100)], 'r3')
  ;(doc.layers[0] as Layer).mask = mask as unknown as HTMLCanvasElement
  const s = engine.expandLayerToFrame('r3', 'global')!
  check(s === 3, 'raster+mask scale is 3')
  const l = doc.layers.find(x => x.id === 'r3')!
  check(l.mask!.width === 200 && l.mask!.height === 300, 'pixel mask redrawn to doc size')
  const r = engine.layerContentRect('r3')!
  check(covers(r, doc), 'raster+mask content rect covers doc')
}

reset()
{
  const doc = makeDoc(200, 200, [rasterLayer('r4', 200, 200, 0, 0)], 'r4')
  const s = engine.expandLayerToFrame('r4', 'global')
  check(s === null, 'already-covered returns null')
}

reset()
{
  // ---------- 11. HDR raster resample ----------
  const hdr = new Float32Array([0.2, 0.4, 0.6, 1, 0.8, 0.1, 0.3, 1, 0.5, 0.9, 0.7, 1, 0.9, 0.5, 0.3, 1])
  const hc = new TestCanvas(); hc.width = 2; hc.height = 2
  const doc = makeDoc(200, 200, [{
    id: 'hr1', kind: 'raster', visible: true, opacity: 100, blendMode: 'normal',
    locked: false, clipped: false, canvas: hc, source: null!, mask: null!, hdrPixels: hdr,
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    offsetX: 40, offsetY: 40, _v: 1, _mv: 1,
  } as unknown as Layer], 'hr1')
  const s = engine.expandLayerToFrame('hr1', 'global')!
  check(s === 100, `hdr raster scale is 100 (got ${s})`)
  const l = doc.layers.find(x => x.id === 'hr1')!
  check(l.canvas!.width === 200 && l.canvas!.height === 200, 'hdr canvas resized to doc size (ceil)')
  check(l.offsetX === 0 && l.offsetY === 0, 'hdr raster offset mapped to (0,0)')
  check(l.hdrPixels!.length > 0, 'hdr pixels resampled')
  const r = engine.layerContentRect('hr1')!
  check(covers(r, doc), 'hdr raster content rect covers doc')
}

reset()
{
  // ---------- 12. smart warp: preserve normalized metadata, map quad, assert destination AABB ----------
  const src = new TestCanvas(); src.width = 100; src.height = 100
  const quad = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }, { x: 100, y: 200 }]
  const warp = {
    u: [0, 0.5, 1], v: [0, 0.5, 1],
    points: [
      { x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 1, y: 0 },
      { x: 0, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.5 },
      { x: 0, y: 1 }, { x: 0.5, y: 1 }, { x: 1, y: 1 },
    ],
  }
  const doc = makeDoc(400, 300, [{
    id: 'sw1', kind: 'smart', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: src, mask: null!, hdrPixels: null,
    transform: { x: 150, y: 150, scale: 1, rotation: 0, quad, warp } as TransformSpec,
    smartFilters: [], maskEnabled: true, vectorMask: null, adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1,
  } as unknown as Layer], 'sw1')
  const s = engine.expandLayerToFrame('sw1', 'global')!
  check(s === 4, 'smart-warp scale is 4')
  const l = doc.layers.find(x => x.id === 'sw1')!
  const t = l.transform!
  check(Math.abs(t.scale - 4) < 1e-9, 'smart-warp scale *4')
  check(t.warp !== undefined, 'smart-warp warp preserved')
  check(t.warp!.u.length === 3 && t.warp!.v.length === 3 && t.warp!.points.length === 9, 'smart-warp normalized source metadata unchanged')
  const q = t.quad!
  check(Math.abs(q[0]!.x - 0) < 1e-6 && Math.abs(q[0]!.y - (-50)) < 1e-6, 'smart-warp quad TL mapped (0,-50)')
  check(Math.abs(q[2]!.x - 400) < 1e-6 && Math.abs(q[2]!.y - 350) < 1e-6, 'smart-warp quad BR mapped (400,350)')
  const r = engine.layerContentRect('sw1')!
  check(covers(r, doc), 'smart-warp post-warp destination AABB covers doc')
}

reset()
{
  // ---------- 13. text: tracking/wordSpacing/baselineShift + savedPaths ----------
  const saved = [{ id: 'p1', name: 'Path 1', anchors: [{ x: 30, y: 30, inX: 0, inY: -5, outX: 0, outY: 5, pair: false }], closed: true, visible: true }]
  const doc = makeDoc(200, 200, [{
    id: 'tx2', kind: 'text', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: null!, mask: null!, hdrPixels: null, transform: null,
    smartFilters: [], maskEnabled: true, vectorMask: null, adjustment: null,
    text: { content: 'Hi', fontFamily: 'Arial', fontSize: 20, color: '#000', bold: false, italic: false,
      lineHeight: 1.2, tracking: 10, wordSpacing: 5, baselineShift: 2, x: 40, y: 40,
      boxWidth: 80, boxHeight: 40, pathId: 'p1' } as TextSpec,
    shape: null, blendIf: null, fx: null, _v: 1, _mv: 1,
  } as unknown as Layer], 'tx2')
  ;(doc as any).savedPaths = saved
  const s = engine.expandLayerToFrame('tx2', 'global')!
  check(s === 5, 'text+path scale is 5')
  const l = doc.layers.find(x => x.id === 'tx2')!
  const t = l.text!
  check(Math.abs(t.tracking - 50) < 1e-6, 'text tracking *5')
  check(Math.abs((t.wordSpacing ?? 0) - 25) < 1e-6, 'text wordSpacing *5')
  check(Math.abs((t.baselineShift ?? 0) - 10) < 1e-6, 'text baselineShift *5')
  check(Math.abs(t.boxWidth! - 400) < 1e-6, 'text boxWidth *5')
  const path = (doc as any).savedPaths!.find(p => p.id === 'p1')!
  check(Math.abs(path.anchors[0]!.x - (-150)) < 1e-6 && Math.abs(path.anchors[0]!.y - (-50)) < 1e-6, 'saved path anchor mapped (-150,-50)')
  check(Math.abs(path.anchors[0]!.inY - (-25)) < 1e-6, 'saved path inY *5 (-25)')
  const r = engine.layerContentRect('tx2')!
  check(covers(r, doc), 'text+path content rect covers doc')
}

reset()
{
  // ---------- 14. shape: vectorPaint + gradientMesh ----------
  const doc = makeDoc(400, 300, [{
    id: 'sh3', kind: 'shape', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false,
    canvas: null!, source: null!, mask: null!, hdrPixels: null, transform: null,
    smartFilters: [], maskEnabled: true, vectorMask: null, adjustment: null, text: null,
    shape: {
      x: 50, y: 60, w: 100, h: 80, shape: 'rect',
      fill: null, stroke: null, sides: 4, starInset: 0,
      radius: 8, strokeWidth: 4, dashLength: 6, gapLength: 3,
      vectorPaint: {
        regions: [{ id: 'r1', anchors: [{ x: 60, y: 70, inX: 0, inY: -4, outX: 0, outY: 4, pair: false }], holes: [], fill: '#f00', opacity: 100, sourceIndices: [0] }],
        boundaries: [{ anchors: [{ x: 50, y: 60, inX: 0, inY: 0, outX: 0, outY: 0, pair: false }], closed: true, stroke: '#000', strokeWidth: 2, strokeOpacity: 100, lineCap: 'butt', dash: 'solid', dashLength: 4, gapLength: 2 }],
      },
      gradientMesh: { rows: 2, columns: 2, nodes: [{ u: 0.25, v: 0.25, color: '#fff', opacity: 100 }] },
    } as ShapeSpec,
    blendIf: null, fx: null, _v: 1, _mv: 1,
  } as unknown as Layer], 'sh3')
  const s = engine.expandLayerToFrame('sh3', 'global')!
  check(s === 4, 'shape+paint+mesh scale is 4')
  const l = doc.layers.find(x => x.id === 'sh3')!
  const sh = l.shape!
  check(Math.abs(sh.radius - 32) < 1e-6, 'shape radius *4')
  check(Math.abs(sh.strokeWidth - 16) < 1e-6, 'shape strokeWidth *4')
  check(Math.abs((sh.dashLength ?? 0) - 24) < 1e-6, 'shape dashLength *4')
  check(Math.abs((sh.gapLength ?? 0) - 12) < 1e-6, 'shape gapLength *4')
  check(Math.abs((sh.vectorPaint!.regions[0]!.anchors[0]!.x) - 40) < 1e-6 && Math.abs((sh.vectorPaint!.regions[0]!.anchors[0]!.y) - 30) < 1e-6, 'vectorPaint region anchor mapped (40,30)')
  check(Math.abs((sh.vectorPaint!.boundaries[0]!.strokeWidth) - 8) < 1e-6, 'vectorPaint boundary strokeWidth *4')
  check(Math.abs(sh.gradientMesh!.nodes[0]!.u - 0.25) < 1e-6, 'gradientMesh node u unchanged (normalized)')
  check(Math.abs(sh.gradientMesh!.nodes[0]!.v - 0.25) < 1e-6, 'gradientMesh node v unchanged (normalized)')
  check(Math.abs(sh.x - 0) < 1e-6 && Math.abs(sh.y - (-10)) < 1e-6, 'shape frame mapped (0,-10)')
  check(Math.abs(sh.w - 400) < 1e-6 && Math.abs(sh.h - 320) < 1e-6, 'shape frame 400x320')
  const r = engine.layerContentRect('sh3')!
  check(covers(r, doc), 'shape+paint+mesh content rect covers doc')
}

console.log(failures === 0 ? 'ALL expand-to-frame validation checks passed' : `${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
