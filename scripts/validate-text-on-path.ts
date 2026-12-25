// Headless text-on-path regression test. Stubs a minimal Canvas2D so the
// engine can run in Node without the canvas npm package or a browser.
import assert from 'node:assert/strict'
import { renderTextCanvas } from '../src/editor/engine/document'
import { serializeProject, openSerializedProject } from '../src/editor/engine/io'
import type { PathAnchor, PsDocument, SavedPath, TextSpec } from '../src/editor/types'

// ---------- Minimal Canvas2D stub with a transform stack ----------
class FakeImageData {
  data: Uint8ClampedArray
  width: number
  height: number
  constructor(data: Uint8ClampedArray, w: number, h: number) {
    this.data = data
    this.width = w
    this.height = h
  }
}

class FakeCtx {
  canvas: FakeCanvas
  globalAlpha = 1
  globalCompositeOperation = 'source-over'
  fillStyle = '#000000'
  font = '48px Arial'
  textAlign = 'left'
  textBaseline = 'alphabetic'
  private stack: Array<{ a: number; b: number; c: number; d: number; e: number; f: number }> = []
  // current transform matrix [a b c d e f]; point (x,y)->(a*x+c*y+e, b*x+d*y+f)
  a = 1; b = 0; c = 0; d = 1; e = 0; f = 0
  /** Records every glyph placement: baseline center (e,f) at draw time. */
  placements: { text: string; x: number; y: number; width: number }[] = []
  constructor(canvas: FakeCanvas) {
    this.canvas = canvas
  }
  save() { this.stack.push({ a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f }) }
  restore() {
    const s = this.stack.pop()
    if (s) { this.a = s.a; this.b = s.b; this.c = s.c; this.d = s.d; this.e = s.e; this.f = s.f }
  }
  clearRect() {}
  fillRect() {}
  translate(tx: number, ty: number) {
    this.e += this.a * tx + this.c * ty
    this.f += this.b * tx + this.d * ty
  }
  rotate(r: number) {
    const cs = Math.cos(r), sn = Math.sin(r)
    const { a, b, c, d } = this
    this.a = a * cs - b * sn
    this.b = a * sn + b * cs
    this.c = c * cs - d * sn
    this.d = c * sn + d * cs
  }
  scale(sx: number, sy: number) {
    this.a *= sx; this.b *= sx; this.c *= sy; this.d *= sy
  }
  beginPath() {}
  moveTo() {}
  lineTo() {}
  rect() {}
  clip() {}
  arc() {}
  arcTo() {}
  ellipse() {}
  bezierCurveTo() {}
  closePath() {}
  setLineDash() {}
  getLineDash() { return [] }
  stroke() {}
  fill() {}
  drawImage() {}
  measureText(text: string): { width: number } {
    // Monospace-ish deterministic width so placement geometry is predictable.
    return { width: 12 }
  }
  fillText(text: string, x: number, y: number) {
    // Glyph baseline center is the current transform origin.
    this.placements.push({ text, x: this.e, y: this.f, width: this.measureText(text).width })
  }
  getImageData(): FakeImageData {
    return new FakeImageData(new Uint8ClampedArray(this.canvas._data.length), this.canvas.width, this.canvas.height)
  }
  putImageData() {}
  getContextAttributes() { return { colorType: 'unorm8', colorSpace: 'srgb' } }
}

class FakeCanvas {
  private _w = 1
  private _h = 1
  _data!: Uint8ClampedArray
  _ctx: FakeCtx
  constructor(w = 1, h = 1) {
    this._setSize(w, h)
    this._ctx = new FakeCtx(this)
  }
  _setSize(w: number, h: number) {
    this._w = Math.max(1, Math.floor(w))
    this._h = Math.max(1, Math.floor(h))
    this._data = new Uint8ClampedArray(this._w * this._h * 4)
  }
  get width() { return this._w }
  set width(v: number) { this._setSize(v, this._h) }
  get height() { return this._h }
  set height(v: number) { this._setSize(this._w, v) }
  getContext(_type?: string, _attrs?: any) { return this._ctx }
  toDataURL() { return 'data:image/png;base64,stub' }
}

function stubDocument() {
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => new FakeCanvas(1, 1) },
    configurable: true, writable: true,
  })
  Object.defineProperty(globalThis, 'ImageData', {
    value: FakeImageData, configurable: true, writable: true,
  })
}

function makeDoc(savedPaths: SavedPath[]): PsDocument {
  return {
    id: 'doc-1', name: 'Test', width: 200, height: 200,
    resolutionPpi: 72, workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [], activeLayerId: null, selection: null, channelView: 'rgb',
    channelTarget: 'composite', channelEditingTarget: null, savedChannels: [],
    view: { zoom: 1, panX: 0, panY: 0, rotation: 0 },
    history: { states: [], index: -1 }, dirty: false,
    previewFilter: null, previewAdjustment: null,
    _epoch: 1, guides: [], savedPaths,
    _stroke: null, _strokeLayerId: null, _strokeErase: false, _strokeOpacity: 1,
    _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null,
    _strokeV: 0, _liveDrag: null, artboards: [], activeArtboardId: null,
  } as unknown as PsDocument
}

function straightPath(id: string): SavedPath {
  const anchor = (x: number, y: number): PathAnchor => ({ x, y, inX: 0, inY: 0, outX: 0, outY: 0, pair: true })
  return { id, name: 'Line', anchors: [anchor(0, 0), anchor(100, 0)], closed: false, visible: true }
}

function specOver(pathId: string | null, overrides: Partial<TextSpec> = {}): TextSpec {
  return {
    content: 'ABC', fontFamily: 'Arial', fontSize: 48, color: '#000000',
    bold: false, italic: false, align: 'left', lineHeight: 1.2, tracking: 0, x: 0, y: 48,
    pathId, side: 'above', flip: false, startTrim: 0, endTrim: 1,
    ...overrides,
  }
}

stubDocument()

// 1. Straight-line path places glyphs along it at cumulative length positions.
{
  const doc = makeDoc([straightPath('p1')])
  const c = renderTextCanvas(doc, specOver('p1'))
  const ctx = c.getContext('2d') as unknown as FakeCtx
  const xs = ctx.placements.map(p => Math.round(p.x * 100) / 100)
  const ys = ctx.placements.map(p => Math.round(p.y * 100) / 100)
  assert.deepEqual(ctx.placements.map(p => p.text), ['A', 'B', 'C'], 'all three glyphs placed')
  assert.deepEqual(xs, [0, 12, 24], 'glyphs spaced by cumulative width along the line')
  assert.deepEqual(ys, [-16.8, -16.8, -16.8], 'glyphs sit above (left of) the path direction')
}

// 2. side='below' mirrors to the right of the path direction.
{
  const doc = makeDoc([straightPath('p1')])
  const c = renderTextCanvas(doc, specOver('p1', { side: 'below' }))
  const ctx = c.getContext('2d') as unknown as FakeCtx
  const ys = ctx.placements.map(p => Math.round(p.y * 100) / 100)
  assert.deepEqual(ys, [16.8, 16.8, 16.8], 'below places glyphs on the right of path direction')
}

// 3. Trim window moves the span.
{
  const doc = makeDoc([straightPath('p1')])
  const c = renderTextCanvas(doc, specOver('p1', { startTrim: 0.5, endTrim: 0.75 }))
  const ctx = c.getContext('2d') as unknown as FakeCtx
  const xs = ctx.placements.map(p => Math.round(p.x * 100) / 100)
  assert.deepEqual(ctx.placements.map(p => p.text), ['A', 'B', 'C'], 'trimmed span still fits all three glyphs')
  assert.deepEqual(xs, [50, 62, 74], 'trim window shifts the span along the path')
}

// 4. flip mirrors each glyph across the tangent; center placement unchanged.
{
  const doc = makeDoc([straightPath('p1')])
  const base = renderTextCanvas(doc, specOver('p1', { flip: false }))
  const flipped = renderTextCanvas(doc, specOver('p1', { flip: true }))
  const b = base.getContext('2d') as unknown as FakeCtx
  const f = flipped.getContext('2d') as unknown as FakeCtx
  assert.deepEqual(f.placements.map(p => p.text), b.placements.map(p => p.text), 'flip keeps same glyph sequence')
  assert.deepEqual(
    f.placements.map(p => [Math.round(p.x * 100), Math.round(p.y * 100)]),
    b.placements.map(p => [Math.round(p.x * 100), Math.round(p.y * 100)]),
    'flip does not move glyph centers, only mirrors across tangent',
  )
}

// 5. Missing/unknown pathId renders nothing (safe fallback).
{
  const doc = makeDoc([straightPath('p1')])
  const c = renderTextCanvas(doc, specOver('nope'))
  const ctx = c.getContext('2d') as unknown as FakeCtx
  assert.deepEqual(ctx.placements, [], 'unknown pathId places no glyphs')
}

// 6. Serialization round-trip through io.ts preserves TextSpec path fields.
;(async () => {
  const doc = makeDoc([straightPath('p1')])
  const layerText: TextSpec = specOver('p1', { content: 'Hi', side: 'below', startTrim: 0.25, endTrim: 0.9 })
  const project = serializeProject({ ...doc, layers: [{ id: 'L1', name: 'T', kind: 'text', visible: true, opacity: 100, blendMode: 'normal', locked: false, clipped: false, text: layerText, shape: null, adjustment: null, mask: null, maskEnabled: true, smartFilters: [], source: null, transform: null, canvas: null, fx: null, blendIf: null, _v: 1, _mv: 1 }] as any })
  const json = JSON.stringify(project)
  const reparsed = JSON.parse(json) as ReturnType<typeof serializeProject>
  const reopened = await openSerializedProject(reparsed, 'round trip')
  const textLayer = reopened.layers.find(l => l.kind === 'text' && l.text)
  assert.ok(textLayer && textLayer.text, 'text layer survived io round trip')
  assert.strictEqual(textLayer.text!.pathId, 'p1', 'pathId round-trips through io.ts')
  assert.strictEqual(textLayer.text!.side, 'below', 'side round-trips through io.ts')
  assert.strictEqual(textLayer.text!.flip, false, 'flip round-trips through io.ts')
  assert.strictEqual(textLayer.text!.startTrim, 0.25, 'startTrim round-trips through io.ts')
  assert.strictEqual(textLayer.text!.endTrim, 0.9, 'endTrim round-trips through io.ts')
})()

console.log('PASS: validate-text-on-path — text-on-path geometry + io round-trip')

