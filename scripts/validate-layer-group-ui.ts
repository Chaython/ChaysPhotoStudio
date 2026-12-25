// Headless validation of the layer-group UI wiring: the engine helpers the
// Layers panel calls for groups (createGroup / moveLayersIntoGroup /
// moveLayersOutOfGroup), plus the parent-group relationship the panel reads
// to render expandable group rows. Stubs a minimal Canvas2D so the engine can
// run in Node without the `canvas` npm package or a browser.
import assert from 'node:assert/strict'
import { engine } from '../src/editor/engine/engine'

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
  putImageData(img: FakeImageData) {
    this.canvas._data = new Uint8ClampedArray(img.data)
  }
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

// Fresh document with a Background layer.
const doc = engine.newDocument({ width: 4, height: 4, fill: 'transparent' })
const bg = doc.layers[0]
assert.strictEqual(doc.layers.length, 1, 'new document starts with one layer')
assert.strictEqual(engine.activeDoc?.id, doc.id, 'new doc becomes active')

// Add two raster layers on top.
const a = engine.addRasterLayer('Layer A')!
const b = engine.addRasterLayer('Layer B')!
assert.strictEqual(doc.layers.length, 3, 'two raster layers added')
assert.strictEqual(doc.layers[1].id, a.id, 'Layer A is second')
assert.strictEqual(doc.layers[2].id, b.id, 'Layer B is third')

// No group yet: every layer is top-level.
const groupOf = (id: string) => doc.layers.find(g => g.kind === 'group' && g.children?.includes(id))?.id ?? null
assert.strictEqual(groupOf(a.id), null, 'Layer A is top-level before grouping')
assert.strictEqual(groupOf(b.id), null, 'Layer B is top-level before grouping')

// --- createGroup ---
const group = engine.createGroup('My Group')!
assert.ok(group, 'createGroup returns a group layer')
assert.strictEqual(group.kind, 'group', 'created layer is a group')
assert.deepStrictEqual(group.children ?? [], [], 'new group starts empty')
assert.strictEqual(groupOf(group.id), null, 'group itself is top-level')

// --- moveLayersIntoGroup ---
const intoA = engine.moveLayersIntoGroup(group.id, [a.id, b.id], { scope: 'global' })
assert.strictEqual(intoA, true, 'moveLayersIntoGroup returns true')
assert.deepStrictEqual(group.children, [a.id, b.id], 'children are A then B in stacking order')
assert.strictEqual(groupOf(a.id), group.id, 'Layer A now parented to group')
assert.strictEqual(groupOf(b.id), group.id, 'Layer B now parented to group')
assert.strictEqual(group.children.includes(group.id), false, 'group is not its own child')

// Dropping onto an already-grouped target is idempotent-ish: already-present
// children are skipped (returns false when nothing new to add).
const intoAgain = engine.moveLayersIntoGroup(group.id, [a.id], { scope: 'global' })
assert.strictEqual(intoAgain, false, 're-adding an already-grouped layer is a no-op')

// --- moveLayersOutOfGroup ---
const outA = engine.moveLayersOutOfGroup(group.id, [a.id], { scope: 'global' })
assert.strictEqual(outA, true, 'moveLayersOutOfGroup returns true')
assert.deepStrictEqual(group.children, [b.id], 'only B remains in the group')
assert.strictEqual(groupOf(a.id), null, 'Layer A is back at top level')
assert.strictEqual(groupOf(b.id), group.id, 'Layer B still parented to group')

// Removing a layer that is not a child is a no-op (returns false).
const outGhost = engine.moveLayersOutOfGroup(group.id, [a.id], { scope: 'global' })
assert.strictEqual(outGhost, false, 'moving a non-child out is a no-op')

// Empty group: compositeGroup returns null (nothing visible) — UI should not
// crash rendering an empty group row. Verified structurally:
const empty = engine.createGroup('Empty Group')!
assert.deepStrictEqual(empty.children ?? [], [], 'empty group has no children')

// Locked group rejects moves both directions.
const locked = engine.createGroup('Locked')!
engine.setLayerProps(locked.id, { locked: true }, { scope: 'global' })
const intoLocked = engine.moveLayersIntoGroup(locked.id, [b.id], { scope: 'global' })
assert.strictEqual(intoLocked, false, 'cannot move into a locked group')
const outLocked = engine.moveLayersOutOfGroup(locked.id, [b.id], { scope: 'global' })
assert.strictEqual(outLocked, false, 'cannot move out of a locked group')

// A group cannot be nested inside itself (isAncestorOf guard).
const self = engine.moveLayersIntoGroup(group.id, [group.id], { scope: 'global' })
assert.strictEqual(self, false, 'cannot move a group into itself')

console.log(
  'Layer-group UI validation passes: createGroup, moveLayersIntoGroup, ' +
  'moveLayersOutOfGroup, parent-group relationship, idempotent re-add, ' +
  'locked-group rejection, and self-nesting guard all behave per engine contract.'
)
