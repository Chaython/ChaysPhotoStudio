// Headless validation of buildLiveDrag — the cached below/stack/above split the
// editor renders while a layer is dragged (60fps preview). Verifies the split
// boundaries (below = layers beneath, stack = the dragged layer, above = layers
// above) and the clipped-child clip-mask path. Uses the same minimal Canvas2D
// stub as validate-layer-group-composite.ts.
import assert from 'node:assert/strict'
import { engine } from '../src/editor/engine/engine'
import { buildLiveDrag } from '../src/editor/engine/document'

// ---------- Minimal Canvas2D stub ----------
class FakeImageData {
  data: Uint8ClampedArray
  width: number
  height: number
  constructor(data: Uint8ClampedArray, w: number, h: number) {
    this.data = data; this.width = w; this.height = h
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
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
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
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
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
    const a = this.globalAlpha
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const si = ((yy - y0) * sw + (xx - x0)) * 4
        const di = (yy * dw + xx) * 4
        const sa = src[si + 3] / 255
        if (this.globalCompositeOperation === 'destination-in') {
          const da0 = dst[di + 3] / 255
          dst[di + 3] = Math.round(da0 * sa * a * 255)
          continue
        }
        if (sa === 0) continue
        const ra = sa * a; const da = dst[di + 3] / 255; const inv = 1 - ra
        dst[di] = Math.round(src[si] * ra + dst[di] * inv * da)
        dst[di + 1] = Math.round(src[si + 1] * ra + dst[di + 1] * inv * da)
        dst[di + 2] = Math.round(src[si + 2] * ra + dst[di + 2] * inv * da)
        dst[di + 3] = Math.round((ra + da * inv) * 255)
      }
    }
  }
  getImageData(): FakeImageData {
    return new FakeImageData(this.canvas._data.slice(), this.canvas.width, this.canvas.height)
  }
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

// ---------- Tests ----------
stubDocument()

function fill(layer: any, hex: string) {
  const c = layer.canvas.getContext('2d')
  c.fillStyle = hex
  c.fillRect(0, 0, 4, 4)
}
function pixelAt(canvas: any, x: number, y: number): number {
  const d = canvas.getContext('2d').getImageData()
  return d.data[(y * d.width + x) * 4]
}

// Base drag: below = background, stack = the dragged layer, above = the top layer.
{
  const doc = engine.newDocument({ width: 4, height: 4, fill: 'white' })
  const mid = engine.addRasterLayer('Mid')!
  fill(mid, '#000000')
  const top = engine.addRasterLayer('Top')!
  fill(top, '#808080')
  const drag = buildLiveDrag(doc, mid.id)
  assert.ok(drag, 'buildLiveDrag returns a split for a visible raster layer')
  assert.strictEqual(drag!.layerId, mid.id, 'split targets the dragged layer')
  assert.strictEqual(pixelAt(drag!.below, 0, 0), 255, 'below holds the background only')
  assert.strictEqual(pixelAt(drag!.stack, 0, 0), 0, 'stack holds the dragged layer pixels')
  assert.strictEqual(pixelAt(drag!.above, 0, 0), 128, 'above holds the layers above the drag target')
  assert.strictEqual(drag!.clipMask, null, 'a plain base drag has no clip mask')
}

// Clipped-child drag: the child's pixels move; the base alpha is kept as a fixed
// clip mask applied at draw time.
{
  const doc = engine.newDocument({ width: 4, height: 4, fill: 'white' })
  const child = engine.addRasterLayer('Child')!
  fill(child, '#000000')
  engine.setLayerProps(child.id, { clipped: true }, { scope: 'global' })
  const drag = buildLiveDrag(doc, child.id)
  assert.ok(drag, 'buildLiveDrag returns a split for a clipped child')
  assert.strictEqual(pixelAt(drag!.stack, 0, 0), 0, 'stack holds the clipped child pixels')
  assert.ok(drag!.clipMask, 'a clipped child carries its clip-base alpha as a mask')
  assert.strictEqual(pixelAt(drag!.clipMask!, 0, 0), 255, 'the clip mask is the opaque base')
}

console.log('Live drag: below/stack/above split boundaries are correct; a clipped child carries its base as a fixed clip mask.')
