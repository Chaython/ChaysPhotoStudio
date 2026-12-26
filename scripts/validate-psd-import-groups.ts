// Headless PSD import → native group regression test. Stubs a minimal Canvas2D
// so the compositor / engine can run in Node without the `canvas` package or a
// browser. Builds a synthetic PSD layer tree with nested folders via decodePsd's
// `psdNativeGroups`, runs it through the io.ts import builder (`addPsdDocument`),
// and asserts native groups are created with correct membership/nesting and
// `psdGroupPath` provenance kept on each layer.
import assert from 'node:assert/strict'
import { addPsdDocument } from '../src/editor/engine/io'
import { newLayer, compositeDocument } from '../src/editor/engine/document'
import type { DecodedImage } from '../src/editor/formats'
import type { Layer, PsDocument } from '../src/editor/types'
import type { PsdNativeGroup } from '../src/editor/formats/psd'

// ---------- Minimal Canvas2D stub (mirrors scripts/validate-layer-groups.ts) ----------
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
  constructor(canvas: FakeCanvas) { this.canvas = canvas }
  save() { this.stack.push({ ga: this.globalAlpha, gco: this.globalCompositeOperation }) }
  restore() {
    const s = this.stack.pop()
    if (s) { this.globalAlpha = s.ga; this.globalCompositeOperation = s.gco }
  }
  clearRect(x: number, y: number, w: number, h: number) {
    const c = this.canvas; const d = c._data
    const x0 = Math.max(0, Math.floor(x)); const y0 = Math.max(0, Math.floor(y))
    const x1 = Math.min(c.width, Math.floor(x + w)); const y1 = Math.min(c.height, Math.floor(y + h))
    for (let yy = y0; yy < y1; yy++)
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * c.width + xx) * 4
        d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0
      }
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const c = this.canvas; const d = c._data
    const x0 = Math.max(0, Math.floor(x)); const y0 = Math.max(0, Math.floor(y))
    const x1 = Math.min(c.width, Math.floor(x + w)); const y1 = Math.min(c.height, Math.floor(y + h))
    const r = parseInt(this.fillStyle.slice(1, 3), 16)
    const g = parseInt(this.fillStyle.slice(3, 5), 16)
    const b = parseInt(this.fillStyle.slice(5, 7), 16)
    for (let yy = y0; yy < y1; yy++)
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * c.width + xx) * 4
        d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255
      }
  }
  drawImage(img: FakeCanvas, dx: number, dy: number) {
    const src = img._data; const dst = this.canvas._data
    const sw = img.width; const sh = img.height
    const dw = this.canvas.width; const dh = this.canvas.height
    const x0 = Math.max(0, Math.floor(dx)); const y0 = Math.max(0, Math.floor(dy))
    const x1 = Math.min(dw, x0 + sw); const y1 = Math.min(dh, y0 + sh)
    const a = this.globalAlpha; const gco = this.globalCompositeOperation
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const si = ((yy - y0) * sw + (xx - x0)) * 4
        const di = (yy * dw + xx) * 4
        const sa = src[si + 3] / 255
        if (gco === 'source-over') {
          if (sa === 0) continue
          const ra = sa * a; const da = dst[di + 3] / 255; const inv = 1 - ra
          dst[di] = Math.round(src[si] * ra + dst[di] * inv * da)
          dst[di + 1] = Math.round(src[si + 1] * ra + dst[di + 1] * inv * da)
          dst[di + 2] = Math.round(src[si + 2] * ra + dst[di + 2] * inv * da)
          dst[di + 3] = Math.round((ra + da * inv) * 255)
        } else if (gco === 'destination-in') {
          const ra2 = sa * a; const da = dst[di + 3] / 255
          dst[di + 3] = Math.round(da * ra2 * 255)
        }
      }
    }
  }
  getImageData() { return new FakeImageData(this.canvas._data.slice(), this.canvas.width, this.canvas.height) }
  putImageData(img: FakeImageData) { this.canvas._data = new Uint8ClampedArray(img.data) }
  getContextAttributes() { return { colorType: 'unorm8', colorSpace: 'srgb' } }
}

class FakeCanvas {
  private _w = 1; private _h = 1
  _data!: Uint8ClampedArray
  _ctx: FakeCtx
  constructor(w = 1, h = 1) { this._setSize(w, h); this._ctx = new FakeCtx(this) }
  _setSize(w: number, h: number) {
    this._w = Math.max(1, Math.floor(w)); this._h = Math.max(1, Math.floor(h))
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

function fillLayer(layer: Layer, r: number, g: number, b: number, a = 255) {
  const d = (layer.canvas as unknown as FakeCanvas)._data
  for (let i = 0; i < d.length; i += 4) {
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a
  }
}

function pixelAt(canvas: FakeCanvas, x: number, y: number): [number, number, number, number] {
  const d = canvas._data; const i = (y * canvas.width + x) * 4
  return [d[i], d[i + 1], d[i + 2], d[i + 3]]
}

// ---------- Build a synthetic decoded PSD with nested folders ----------
// Storage order (bottom → top): Base (no group), Mid (Outer), Deep (Outer > Inner), Top (Outer)
// psdNativeGroups:
//   Outer: children [Mid(1), Top(3)], parent null
//   Inner: children [Deep(2)], parent "Outer"
function syntheticDecoded(w: number, h: number): DecodedImage {
  const base = newLayer('raster', 'Base', w, h)
  fillLayer(base, 0, 128, 0)
  const mid = newLayer('raster', 'Mid', w, h)
  fillLayer(mid, 128, 0, 0)
  const deep = newLayer('raster', 'Deep', w, h)
  fillLayer(deep, 0, 0, 128)
  const top = newLayer('raster', 'Top', w, h)
  fillLayer(top, 255, 255, 255)

  const psdLayers = [
    { name: 'Base', canvas: base.canvas as unknown as HTMLCanvasElement, left: 0, top: 0,
      opacity: 100, blendMode: 'normal' as const, visible: true, groupPath: [] as string[] },
    { name: 'Mid', canvas: mid.canvas as unknown as HTMLCanvasElement, left: 0, top: 0,
      opacity: 100, blendMode: 'normal' as const, visible: true, groupPath: ['Outer'] },
    { name: 'Deep', canvas: deep.canvas as unknown as HTMLCanvasElement, left: 0, top: 0,
      opacity: 100, blendMode: 'normal' as const, visible: true, groupPath: ['Outer', 'Inner'] },
    { name: 'Top', canvas: top.canvas as unknown as HTMLCanvasElement, left: 0, top: 0,
      opacity: 100, blendMode: 'normal' as const, visible: true, groupPath: ['Outer'] },
  ]

  const nativeGroups: PsdNativeGroup[] = [
    { name: 'Outer', children: [1, 3], parent: null },
    { name: 'Inner', children: [2], parent: 'Outer' },
  ]

  return {
    canvas: base.canvas as unknown as HTMLCanvasElement, width: w, height: h,
    hasAlpha: true, format: 'psd', sourceBitDepth: 8,
    psdLayers: psdLayers as never,
    psdNativeGroups: nativeGroups as never,
  } as unknown as DecodedImage
}

stubDocument()

const W = 4, H = 4
const decoded = syntheticDecoded(W, H)
const doc = addPsdDocument('Nested Folder Import', decoded) as unknown as PsDocument

// --- 1. Native groups are created with correct membership/nesting ---
const outer = doc.layers.find(l => l.name === 'Outer') as Layer | undefined
const inner = doc.layers.find(l => l.name === 'Inner') as Layer | undefined
const base = doc.layers.find(l => l.name === 'Base') as Layer
const mid = doc.layers.find(l => l.name === 'Mid') as Layer
const deep = doc.layers.find(l => l.name === 'Deep') as Layer
const top = doc.layers.find(l => l.name === 'Top') as Layer
assert.ok(outer?.kind === 'group', 'Outer folder became a native group layer')
assert.ok(inner?.kind === 'group', 'Inner folder became a native group layer')
assert.deepEqual(outer!.children!.sort(), [mid.id, top.id, inner!.id].sort(), 'Outer children = Mid + Top + Inner (nested group)')
assert.deepEqual(inner!.children!, [deep.id], 'Inner child = Deep')
assert.ok((outer!.children as string[]).includes(inner!.id), 'Outer nests Inner')
assert.strictEqual(base.psdGroupPath, undefined, 'ungrouped layer leaves psdGroupPath unset (empty groupPath)')
assert.deepEqual(mid.psdGroupPath!, ['Outer'], 'Mid psdGroupPath provenance kept')
assert.deepEqual(deep.psdGroupPath!, ['Outer', 'Inner'], 'Deep nested psdGroupPath provenance kept')
assert.deepEqual(top.psdGroupPath!, ['Outer'], 'Top psdGroupPath provenance kept')
assert.ok(doc.activeLayerId !== null, 'active layer id set after import')
assert.strictEqual(doc.layers.length, 6, 'imported layer count is stable (nested children nested out of the top level)')
assert.strictEqual(base.opacity, 100, 'Base keeps its PSD opacity')
assert.strictEqual(base.blendMode, 'normal', 'Base keeps its PSD blend mode')
assert.strictEqual(base.visible, true, 'Base stays visible')
assert.strictEqual(mid.opacity, 100, 'Mid keeps its PSD opacity')
assert.strictEqual(deep.visible, true, 'Deep stays visible')
assert.strictEqual(top.blendMode, 'normal', 'Top keeps its PSD blend mode')

// --- 2. Groups render via compositing (membership respected, no crash) ---
const out = compositeDocument(doc, undefined, { layers: doc.layers, applyChannelTarget: false }) as unknown as FakeCanvas
const [r, g, b, a] = pixelAt(out, 0, 0)
assert.strictEqual(a, 255, 'composite fully opaque where all layers cover')

console.log('PSD import groups validation passes: native groups created with correct membership/nesting, ' +
  'psdGroupPath provenance kept on layers, group compositing runs headless.')
