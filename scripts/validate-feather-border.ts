// Headless validation of the GIMP "Selected area continue outside image"
// feather border-continuation option (src/editor/engine/selection.ts).
//
// - borderContinuation off (default): feather edge-replicates / clamps at the
//   canvas border — bitwise identical to the historical behaviour.
// - borderContinuation on + selection touches the canvas border: the feather
//   blur samples mirrored edge content past the canvas edge, so the feather
//   continues outward instead of clamping flat.
// - borderContinuation on + interior selection: no padding is added, so the
//   result is bitwise identical to off (non-border case unchanged).
//
// Usage: node --import ./scripts/runner.mjs scripts/validate-feather-border.ts
import assert from 'node:assert/strict'
import { type SelectionState } from '../src/editor/types'
import { modifySelection } from '../src/editor/engine/selection'
import { createCanvas, ctx2d } from '../src/editor/utils/canvas'

// ---------- minimal headless canvas ----------
class FakeImageData {
  data: Uint8ClampedArray
  width: number
  height: number
  constructor(dataOrWidth: Uint8ClampedArray | number, w?: number, h?: number) {
    if (typeof dataOrWidth === 'number') {
      this.width = dataOrWidth
      this.height = w ?? 1
      this.data = new Uint8ClampedArray(this.width * this.height * 4)
    } else {
      this.data = dataOrWidth
      this.width = w ?? 1
      this.height = h ?? 1
    }
  }
}

class FakeCtx {
  canvas: FakeCanvas
  constructor(canvas: FakeCanvas) { this.canvas = canvas }
  getImageData(_x: number, _y: number, w: number, h: number): FakeImageData {
    const d = this.canvas._data!
    return new FakeImageData(new Uint8ClampedArray(d.slice(0, w * h * 4)), w, h)
  }
  putImageData(img: FakeImageData) {
    this.canvas._data = new Uint8ClampedArray(img.data)
  }
  drawImage(_src: FakeCanvas, _dx: number, _dy: number) { /* cloneCanvas only needs size + context */ }
  getContextAttributes() { return { colorType: 'unorm8', colorSpace: 'srgb' } }
}

class FakeCanvas {
  _w = 1
  _h = 1
  _data!: Uint8ClampedArray
  _ctx: FakeCtx
  constructor(w = 1, h = 1) { this._setSize(w, h); this._ctx = new FakeCtx(this) }
  _setSize(w: number, h: number) {
    this._w = Math.max(1, Math.floor(w))
    this._h = Math.max(1, Math.floor(h))
    this._data = new Uint8ClampedArray(this._w * this._h * 4)
    this._ctx = new FakeCtx(this)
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
    configurable: true,
    writable: true,
    value: { createElement: () => new FakeCanvas(1, 1) },
  })
  Object.defineProperty(globalThis, 'ImageData', {
    configurable: true,
    writable: true,
    value: FakeImageData,
  })
}
stubDocument()

function maskAlpha(w: number, h: number, filled: [number, number][]): FakeCanvas {
  const c = createCanvas(w, h) as unknown as FakeCanvas
  const ctx = ctx2d(c as unknown as HTMLCanvasElement) as unknown as FakeCtx
  const d = ctx.getImageData(0, 0, w, h)
  for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 0; d.data[i + 3] = 0 }
  for (const [x, y] of filled) {
    const i = (y * w + x) * 4
    d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; d.data[i + 3] = 255
  }
  ctx.putImageData(d)
  return c
}

function selState(w: number, h: number, filled: [number, number][]): SelectionState {
  const mask = maskAlpha(w, h, filled)
  let minX = w, minY = h, maxX = -1, maxY = -1
  for (const [x, y] of filled) {
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
  }
  return {
    mask: mask as unknown as HTMLCanvasElement,
    bounds: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
    _v: 1, _paths: null, _pathsV: -1,
  }
}

function readMask(sel: SelectionState): number[] {
  const ctx = ctx2d(sel.mask) as unknown as FakeCtx
  const d = ctx.getImageData(0, 0, sel.mask.width, sel.mask.height)
  const out: number[] = []
  for (let i = 3; i < d.data.length; i += 4) out.push(d.data[i])
  return out
}

function requireSel(sel: SelectionState | null): SelectionState {
  assert.ok(sel, 'modifySelection returned null unexpectedly')
  return sel
}

const W = 24, H = 24
const RADIUS = 2
// gaussian blur support = ceil(sigma*4)+2 = 10. Canvas 24x24 lets an interior
// selection sit clear of all borders so no padding is added.

// Border-touching selection: 4x4 block at the top-left corner (touches top+left).
const borderSel = selState(W, H, [[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[0,2],[1,2],[2,2],[3,2],[0,3],[1,3],[2,3],[3,3]])
// Interior selection: 4x4 block at (10,10)-(13,13), clear of every border.
const interiorSel = selState(W, H, [
  [10,10],[11,10],[12,10],[13,10],
  [10,11],[11,11],[12,11],[13,11],
  [10,12],[11,12],[12,12],[13,12],
  [10,13],[11,13],[12,13],[13,13],
])

// --- 1. Default (off): border-touching selection clamps at the edge ----------
const off = requireSel(modifySelection(borderSel, 'feather', RADIUS))
const offAlpha = readMask(off)

// --- 2. Continuation on: border-touching selection feathers outward ----------
const on = requireSel(modifySelection(borderSel, 'feather', RADIUS, { borderContinuation: true }))
const onAlpha = readMask(on)

// The continuation result must differ from the clamped default (feather
// continues outward instead of clamping flat at the border).
let differs = false
for (let i = 0; i < offAlpha.length; i++) { if (offAlpha[i] !== onAlpha[i]) { differs = true; break } }
assert.ok(differs, 'border continuation changes the feather result vs clamped default')

// Corner-adjacent fade pixel: continuation fades outward (mirrored samples are
// lower), so it clamps to a value <= the replicate-clamped default.
assert.ok(onAlpha[4] <= offAlpha[4], 'continuation fades the border edge outward rather than clamping it flat')

// --- 3. Interior selection: continuation on == off (no padding added) -------
const offInt = requireSel(modifySelection(interiorSel, 'feather', RADIUS))
const onInt = requireSel(modifySelection(interiorSel, 'feather', RADIUS, { borderContinuation: true }))
assert.deepEqual(readMask(offInt), readMask(onInt), 'interior selection unaffected by border continuation')

// --- 4. Non-feather ops ignore borderContinuation ---------------------------
const growOff = requireSel(modifySelection(borderSel, 'grow', RADIUS))
const growOn = requireSel(modifySelection(borderSel, 'grow', RADIUS, { borderContinuation: true }))
assert.deepEqual(readMask(growOff), readMask(growOn), 'grow ignores borderContinuation')

// --- 5. Contract and smooth also ignore borderContinuation ----------------
const withBorder = { borderContinuation: true }
const borderOff = requireSel(modifySelection(borderSel, 'border', RADIUS))
const borderOn = requireSel(modifySelection(borderSel, 'border', RADIUS, withBorder))
assert.deepEqual(readMask(borderOff), readMask(borderOn), 'border ignores borderContinuation')
const smoothOff = requireSel(modifySelection(borderSel, 'smooth', RADIUS))
const smoothOn = requireSel(modifySelection(borderSel, 'smooth', RADIUS, withBorder))
assert.deepEqual(readMask(smoothOff), readMask(smoothOn), 'smooth ignores borderContinuation')

console.log('Feather border-continuation: off clamps at the border, on feathers outward, interior and grow/border/smooth unchanged')
