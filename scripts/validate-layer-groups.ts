// Headless Layer Group regression test. Stubs a minimal Canvas2D so the compositor can run in Node without the `canvas` npm package or a browser.
import assert from 'node:assert/strict'
import { newLayer, compositeDocument } from '../src/editor/engine/document'
import { serializeProject, openSerializedProject } from '../src/editor/engine/io'
import type { Layer, PsDocument, LayerKind } from '../src/editor/types'

// ---------- Minimal Canvas2D stub ----------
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
  private stack: Array<{ ga: number; gco: string }> = []
  constructor(canvas: FakeCanvas) {
    this.canvas = canvas
  }
  save() {
    this.stack.push({ ga: this.globalAlpha, gco: this.globalCompositeOperation })
  }
  restore() {
    const s = this.stack.pop()
    if (s) {
      this.globalAlpha = s.ga
      this.globalCompositeOperation = s.gco
    }
  }
  clearRect(x: number, y: number, w: number, h: number) {
    const c = this.canvas
    const d = c._data
    const x0 = Math.max(0, Math.floor(x))
    const y0 = Math.max(0, Math.floor(y))
    const x1 = Math.min(c.width, Math.floor(x + w))
    const y1 = Math.min(c.height, Math.floor(y + h))
    for (let yy = y0; yy < y1; yy++)
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * c.width + xx) * 4
        d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0
      }
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const c = this.canvas
    const d = c._data
    const x0 = Math.max(0, Math.floor(x))
    const y0 = Math.max(0, Math.floor(y))
    const x1 = Math.min(c.width, Math.floor(x + w))
    const y1 = Math.min(c.height, Math.floor(y + h))
    const r = parseInt(this.fillStyle.slice(1, 3), 16)
    const g = parseInt(this.fillStyle.slice(3, 5), 16)
    const b = parseInt(this.fillStyle.slice(5, 7), 16)
    for (let yy = y0; yy < y1; yy++)
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * c.width + xx) * 4
        d[i] = r
        d[i + 1] = g
        d[i + 2] = b
        d[i + 3] = 255
      }
  }
  drawImage(img: FakeCanvas, dx: number, dy: number) {
    const src = img._data
    const dst = this.canvas._data
    const sw = img.width
    const sh = img.height
    const dw = this.canvas.width
    const dh = this.canvas.height
    const x0 = Math.max(0, Math.floor(dx))
    const y0 = Math.max(0, Math.floor(dy))
    const x1 = Math.min(dw, x0 + sw)
    const y1 = Math.min(dh, y0 + sh)
    const a = this.globalAlpha
    const gco = this.globalCompositeOperation
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const si = ((yy - y0) * sw + (xx - x0)) * 4
        const di = (yy * dw + xx) * 4
        const sa = src[si + 3] / 255
        if (gco === 'source-over') {
          if (sa === 0) continue
          const ra = sa * a
          const da = dst[di + 3] / 255
          const inv = 1 - ra
          dst[di] = Math.round(src[si] * ra + dst[di] * inv * da)
          dst[di + 1] = Math.round(src[si + 1] * ra + dst[di + 1] * inv * da)
          dst[di + 2] = Math.round(src[si + 2] * ra + dst[di + 2] * inv * da)
          dst[di + 3] = Math.round((ra + da * inv) * 255)
        } else if (gco === 'destination-in') {
          // keep dst where src is opaque; scale dst alpha by src alpha
          const ra2 = sa * a
          const da = dst[di + 3] / 255
          dst[di + 3] = Math.round(da * ra2 * 255)
        }
      }
    }
  }
  getImageData(): FakeImageData {
    return new FakeImageData(this.canvas._data.slice(), this.canvas.width, this.canvas.height)
  }
  putImageData(img: FakeImageData) {
    this.canvas._data = new Uint8ClampedArray(img.data)
  }
  getContextAttributes() {
    return { colorType: 'unorm8', colorSpace: 'srgb' }
  }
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
  getContext(_type?: string, _attrs?: any) {
    return this._ctx
  }
  toDataURL() {
    return 'data:image/png;base64,stub'
  }
}

function stubDocument() {
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => new FakeCanvas(1, 1) },
    configurable: true,
    writable: true,
  })
  Object.defineProperty(globalThis, 'ImageData', {
    value: FakeImageData,
    configurable: true,
    writable: true,
  })
}

function fillLayer(layer: Layer, r: number, g: number, b: number, a = 255) {
  const d = (layer.canvas as unknown as FakeCanvas)._data
  for (let i = 0; i < d.length; i += 4) {
    d[i] = r
    d[i + 1] = g
    d[i + 2] = b
    d[i + 3] = a
  }
}

function pixelAt(canvas: FakeCanvas, x: number, y: number): [number, number, number, number] {
  const d = canvas._data
  const i = (y * canvas.width + x) * 4
  return [d[i], d[i + 1], d[i + 2], d[i + 3]]
}

function makeDoc(layers: Layer[]): PsDocument {
  return {
    id: 'doc-1',
    name: 'Test',
    width: 4,
    height: 4,
    resolutionPpi: 72,
    workingBitDepth: 8,
    sourceBitDepth: 8,
    workingColorSpace: 'srgb',
    layers,
    activeLayerId: layers[0]?.id ?? null,
    selection: null,
    channelView: 'rgb',
    channelTarget: 'composite',
    channelEditingTarget: null,
    savedChannels: [],
    view: { zoom: 1, panX: 0, panY: 0, rotation: 0 },
    history: { states: [], index: -1 },
    dirty: false,
    previewFilter: null,
    previewAdjustment: null,
    _epoch: 1,
    guides: [],
    _stroke: null,
    _strokeLayerId: null,
    _strokeErase: false,
    _strokeOpacity: 1,
    _strokeBlendMode: 'normal',
    _strokeBbox: null,
    _strokeBgColor: null,
    _strokeV: 0,
    _liveDrag: null,
    artboards: [],
    activeArtboardId: null,
  } as unknown as PsDocument
}

function composite(doc: PsDocument, layers: Layer[]): FakeCanvas {
  return compositeDocument(doc, undefined, { layers, applyChannelTarget: false }) as unknown as FakeCanvas
}

// ---------- Run ----------
stubDocument()

// 1. Nested group composite equals manual child-then-group blend.
{
  const red = newLayer('raster', 'Red', 4, 4)
  fillLayer(red, 255, 0, 0)
  const blue = newLayer('raster', 'Blue', 4, 4)
  fillLayer(blue, 0, 0, 255)

  const group = newLayer('group', 'Group', 4, 4)
  group.children = [red.id, blue.id]

  const viaGroup = composite(makeDoc([group, red, blue]), [group])
  const manual = composite(makeDoc([red, blue]), [red, blue])

  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const a = pixelAt(viaGroup, x, y)
      const b = pixelAt(manual, x, y)
      assert.deepEqual(a, b, 'nested group composite matches manual at ' + x + ',' + y)
    }
}

// 2. Group opacity applies once to the composited result — identical to
// drawing the same layer directly at the same opacity. Absolute premultiplied
// values depend on the harness compositing formula, so the invariant is
// asserted by relative equality (as in test 1), plus partial-alpha sanity.
{
  const red = newLayer('raster', 'Red', 4, 4)
  fillLayer(red, 255, 0, 0)

  const group = newLayer('group', 'Group', 4, 4)
  group.children = [red.id]
  group.opacity = 50

  const viaGroup = composite(makeDoc([group, red]), [group])

  const direct = newLayer('raster', 'RedDirect', 4, 4)
  fillLayer(direct, 255, 0, 0)
  direct.opacity = 50
  const directOut = composite(makeDoc([direct]), [direct])

  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++)
      assert.deepEqual(pixelAt(viaGroup, x, y), pixelAt(directOut, x, y),
        `group opacity matches direct layer opacity at ${x},${y}`)

  const [r, g, b, a] = pixelAt(viaGroup, 0, 0)
  assert.strictEqual(g, 0, 'group opacity applied once (G)')
  assert.strictEqual(b, 0, 'group opacity applied once (B)')
  assert.ok(a > 0 && a < 255, `group opacity applied once (A=${a} is partial)`) 
  assert.ok(r > 0, `group opacity applied once (R=${r} is nonzero)`) 
}

// 3. Group mask affects the whole group as one unit.
{
  const red = newLayer('raster', 'Red', 4, 4)
  fillLayer(red, 255, 0, 0)

  const group = newLayer('group', 'Group', 4, 4)
  group.children = [red.id]
  // Mask: opaque left half, transparent right half.
  const mask = new FakeCanvas(4, 4)
  const md = mask._data
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const i = (y * 4 + x) * 4
      md[i] = md[i + 1] = md[i + 2] = 255
      md[i + 3] = x < 2 ? 255 : 0
    }
  group.mask = mask as unknown as HTMLCanvasElement

  const out = composite(makeDoc([group, red]), [group])
  for (let y = 0; y < 4; y++) {
    const left = pixelAt(out, 0, y)
    const right = pixelAt(out, 3, y)
    assert.deepEqual(left, [255, 0, 0, 255], 'masked left half visible at ' + 0 + ',' + y)
    assert.deepEqual(right, [0, 0, 0, 0], 'masked right half hidden at ' + 3 + ',' + y)
  }
}

// 4. Hidden group hides its children.
{
  const red = newLayer('raster', 'Red', 4, 4)
  fillLayer(red, 255, 0, 0)

  const group = newLayer('group', 'Group', 4, 4)
  group.children = [red.id]
  group.visible = false

  const out = composite(makeDoc([group, red]), [group])
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++)
      assert.deepEqual(pixelAt(out, x, y), [0, 0, 0, 0], 'hidden group hides children at ' + x + ',' + y)
}

// 5. IO round-trip preserves group children structure.
{
  const red = newLayer('raster', 'Red', 4, 4)
  const blue = newLayer('raster', 'Blue', 4, 4)
  const childGroup = newLayer('group', 'Child Group', 4, 4)
  childGroup.children = [red.id]
  const outer = newLayer('group', 'Outer', 4, 4)
  outer.children = [blue.id, childGroup.id]

  // Group styling: opacity and blend mode must survive the round trip.
  outer.opacity = 60
  outer.blendMode = 'multiply'
  const doc = makeDoc([outer, blue, red, childGroup])
  // Harness note: raster pixel serialization needs a real PNG decoder (Image);
  // this test asserts group-structure round trip only, so raster canvases are
  // detached before serializing. Pixel round-trip is covered elsewhere.
  for (const l of doc.layers) if (l.kind === 'raster') l.canvas = null
  const project = serializeProject(doc)
  const json = JSON.stringify(project)
  const parsed = JSON.parse(json)
  const restored = await openSerializedProject(parsed, 'Round Trip')

  const restoredOuter = restored.layers.find((l: Layer) => l.id === outer.id)
  assert.ok(restoredOuter, 'outer group survives round trip')
  assert.ok(Array.isArray(restoredOuter!.children), 'outer children preserved')
  assert.deepEqual(
    (restoredOuter!.children as string[]).sort(),
    [blue.id, childGroup.id].sort(),
    'outer children ids match'
  )

  const restoredChild = restored.layers.find((l: Layer) => l.id === childGroup.id)
  assert.ok(restoredChild, 'nested group survives round trip')
  assert.deepEqual(
    (restoredChild!.children as string[]).sort(),
    [red.id].sort(),
    'nested group children ids match'
  )

  const restoredRed = restored.layers.find((l: Layer) => l.id === red.id)
  assert.ok(restoredRed, 'leaf layer survives round trip')
  assert.strictEqual(restoredRed!.children, undefined, 'leaf layer has no children')
  assert.strictEqual(restoredOuter!.opacity, 60, 'group opacity survives round trip')
  assert.strictEqual(restoredOuter!.blendMode, 'multiply', 'group blend mode survives round trip')
}

// 6. Orphan-clipped-child policy unchanged.
{
  const base = newLayer('raster', 'Base', 4, 4)
  fillLayer(base, 0, 255, 0)
  const clip = newLayer('raster', 'Clip', 4, 4)
  fillLayer(clip, 255, 0, 0)
  clip.clipped = true

  const docHidden = makeDoc([base, clip])
  docHidden.layers[0].visible = false
  const outHidden = composite(docHidden, docHidden.layers)
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++)
      assert.deepEqual(pixelAt(outHidden, x, y), [0, 0, 0, 0], 'clipped child hidden with base at ' + x + ',' + y)

  // Fresh layers: the hidden-case above mutated `base.visible`, and layer
  // objects are shared by reference between docs.
  const base2 = newLayer('raster', 'Base2', 4, 4)
  fillLayer(base2, 0, 255, 0)
  const clip2 = newLayer('raster', 'Clip2', 4, 4)
  fillLayer(clip2, 255, 0, 0)
  clip2.clipped = true
  const docVisible = makeDoc([base2, clip2])
  const outVisible = composite(docVisible, docVisible.layers)
  const [r, g, b, a] = pixelAt(outVisible, 0, 0)
  assert.strictEqual(r, 255, 'clipped child over base via source-over: red wins (R)')
  assert.strictEqual(g, 0, 'clipped child over base via source-over: red wins (G)')
  assert.strictEqual(b, 0, 'clipped child over base via source-over: red wins (B)')
  assert.strictEqual(a, 255, 'clipped child over base via source-over: red wins (A)')
}

console.log(
  'Layer group validation passes: nested composite equivalence, group opacity applied once, ' +
  'group mask affects whole group, hidden group hides children, io round-trip preserves structure, ' +
  'orphan-clipped-child policy unchanged.'
)
