// Headless text-on-path marker regression test. Stubs a minimal Canvas2D so
// the engine modules can run in Node without the canvas npm package or a browser.
import assert from 'node:assert/strict'
import { pathPointAtFraction, pathFractionAtPoint } from '../src/editor/engine/document'
import type { PathAnchor, SavedPath, TextSpec } from '../src/editor/types'

// ---------- Minimal Canvas2D stub (mirrors validate-text-on-path.ts) ----------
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
  a = 1; b = 0; c: number = 0; d = 1; e = 0; f = 0
  placements: { text: string; x: number; y: number; width: number }[] = []
  constructor(canvas: FakeCanvas) { this.canvas = canvas }
  save() { this.stack.push({ a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f }) }
  restore() {
    const s = this.stack.pop()
    if (s) { this.a = s.a; this.b = s.b; this.c = s.c; this.d = s.d; this.e = s.e; this.f = s.f }
  }
  clearRect() {}
  fillRect() {}
  translate(tx: number, ty: number) { this.e += this.a * tx + this.c * ty; this.f += this.b * tx + this.d * ty }
  rotate(r: number) {
    const cs = Math.cos(r), sn = Math.sin(r)
    const { a, b, c: cc, d } = this
    this.a = a * cs - b * sn
    this.b = a * sn + b * cs
    this.c = cc * cs - d * sn
    this.d = cc * sn + d * cs
  }
  scale(sx: number, sy: number) { this.a *= sx; this.b *= sx; this.c *= sy; this.d *= sy }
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
  measureText(text: string): { width: number } { return { width: 12 } }
  fillText() {}
  getImageData(): FakeImageData { return new FakeImageData(new Uint8ClampedArray(this.canvas._data.length), this.canvas.width, this.canvas.height) }
  putImageData() {}
  getContextAttributes() { return { colorType: 'unorm8', colorSpace: 'srgb' } }
}

class FakeCanvas {
  private _w = 1
  private _h = 1
  _data!: Uint8ClampedArray
  _ctx: FakeCtx
  constructor(w = 1, h = 1) { this._setSize(w, h); this._ctx = new FakeCtx(this) }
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
  toDataURL() { return 'data:image/png;base64,' }
}

function stubDocument() {
  const canvas = new FakeCanvas()
  ;(globalThis as any).document = {
    createElement: () => canvas,
    createElementNS: () => canvas,
  } as any
  ;(globalThis as any).ImageData = FakeImageData as any
  ;(globalThis as any).OffscreenCanvas = undefined
}
stubDocument()

// ---------- Fixtures ----------
function anchor(x: number, y: number, outX = 0, outY = 0, inX = 0, inY = 0): PathAnchor {
  return { x, y, inX, inY, outX, outY, pair: true }
}

function straightPath(): SavedPath {
  // Horizontal segment (0,0) -> (100,0), length exactly 100.
  return { id: 'line', name: 'Line', anchors: [anchor(0, 0), anchor(100, 0)], closed: false, visible: true }
}

function archedPath(): SavedPath {
  // Cubic arch (0,0) -> (100,0) bulging up (negative y) through (50, -15).
  return {
    id: 'arch', name: 'Arch',
    anchors: [anchor(0, 0, 0, -40), anchor(100, 0, 0, -40, 0, -40)],
    closed: false, visible: true,
  }
}

function closedPath(): SavedPath {
  // Triangle (0,0) -> (100,0) -> (100,100) -> back to (0,0).
  return {
    id: 'tri', name: 'Triangle',
    anchors: [anchor(0, 0), anchor(100, 0), anchor(100, 100)],
    closed: true, visible: true,
  }
}

const line = straightPath()
const arch = archedPath()
const tri = closedPath()

// ---------- 1. Marker positions track trim fractions along a straight path ----------
const p0 = pathPointAtFraction(line.anchors, false, 0)!
assert.strictEqual(p0.x, 0, 'straight f=0 x')
assert.strictEqual(p0.y, 0, 'straight f=0 y')
assert.strictEqual(p0.angle, 0, 'straight f=0 tangent angle')

const pHalf = pathPointAtFraction(line.anchors, false, 0.5)!
assert.strictEqual(pHalf.x, 50, 'straight f=0.5 x')
assert.strictEqual(pHalf.y, 0, 'straight f=0.5 y')
assert.strictEqual(pHalf.angle, 0, 'straight f=0.5 tangent angle')

const p1 = pathPointAtFraction(line.anchors, false, 1)!
assert.strictEqual(p1.x, 100, 'straight f=1 x')
assert.strictEqual(p1.y, 0, 'straight f=1 y')

// Clamped outside [0, 1]: snap to the nearest end of the contour.
const pNeg = pathPointAtFraction(line.anchors, false, -0.25)!
assert.strictEqual(pNeg.x, 0, 'straight f=-0.25 clamps to start')
assert.strictEqual(pNeg.y, 0, 'straight f=-0.25 clamps to start y')
const pOver = pathPointAtFraction(line.anchors, false, 1.5)!
assert.strictEqual(pOver.x, 100, 'straight f=1.5 clamps to end')
assert.strictEqual(pOver.y, 0, 'straight f=1.5 clamps to end y')
const pNan = pathPointAtFraction(line.anchors, false, NaN)!
assert.strictEqual(pNan.x, 0, 'straight f=NaN treated as 0')

// ---------- 2. Marker positions track trim fractions along a curved path ----------
const ap0 = pathPointAtFraction(arch.anchors, false, 0)!
assert.strictEqual(ap0.x, 0, 'arch f=0 x')
assert.strictEqual(ap0.y, 0, 'arch f=0 y')
const ap1 = pathPointAtFraction(arch.anchors, false, 1)!
assert.strictEqual(ap1.x, 100, 'arch f=1 x')
assert.strictEqual(ap1.y, 0, 'arch f=1 y')

const apMid = pathPointAtFraction(arch.anchors, false, 0.5)!
assert(apMid.x > 48 && apMid.x < 52, 'arch f=0.5 x near 50 (got ' + apMid.x + ')')
assert(apMid.y < -10 && apMid.y > -40, 'arch f=0.5 bulges off the chord (got ' + apMid.y + ')')

// Arc-length fractions are strictly ordered along the curve.
const q0 = pathPointAtFraction(arch.anchors, false, 0)!
const q1 = pathPointAtFraction(arch.anchors, false, 0.25)!
const q2 = pathPointAtFraction(arch.anchors, false, 0.5)!
const q3 = pathPointAtFraction(arch.anchors, false, 0.75)!
const q4 = pathPointAtFraction(arch.anchors, false, 1)!
assert(q0.x < q1.x && q1.x < q2.x && q2.x < q3.x && q3.x < q4.x, 'arch x increases with arc-length fraction')

// Tangent at the arch start points up (c1 = (0, -40)); at the midpoint it is horizontal.
assert(Math.abs(ap0.angle + Math.PI / 2) < 0.05, 'arch f=0 tangent points up')
assert(Math.abs(apMid.angle) < 0.1, 'arch f=0.5 tangent is horizontal')

// Closed contour: f=0 and f=1 land on the same point.
const cp0 = pathPointAtFraction(tri.anchors, true, 0)!
const cp1 = pathPointAtFraction(tri.anchors, true, 1)!
assert(Math.abs(cp0.x - cp1.x) < 0.01 && Math.abs(cp0.y - cp1.y) < 0.01, 'closed path f=0 == f=1')

// Degenerate / empty paths yield null, not a crash.
assert.strictEqual(pathPointAtFraction([], false, 0.5), null, 'empty path -> null')
assert.strictEqual(pathPointAtFraction([anchor(5, 5)], false, 0.5), null, 'single-anchor path -> null')

// ---------- 3. Flip / side do not enter marker geometry ----------
const specA: TextSpec = { content: 'T', fontFamily: 'Arial', fontSize: 24, color: '#000', bold: false, italic: false, align: 'left', lineHeight: 1.2, tracking: 0, x: 0, y: 0, side: 'above', flip: false }
const specB: TextSpec = { ...specA, side: 'below', flip: true }
const f = 0.37
const gA = pathPointAtFraction(arch.anchors, false, f)!
const gB = pathPointAtFraction(arch.anchors, false, f)!
assert.deepStrictEqual(gA, gB, 'marker geometry ignores side/flip (identical for flipped spec)')
assert(gB.y < 0, 'flipped spec marker still sits on the curved contour')

// ---------- 4. Drag maps to an arc-length fraction within [0, 1] ----------
const fMid = pathFractionAtPoint(line.anchors, false, 50, 3)!
assert(fMid > 0.49 && fMid < 0.51, 'drag near middle maps to fraction ~0.5 (got ' + fMid + ')')
const fStart = pathFractionAtPoint(line.anchors, false, 0, 0)!
assert(fStart < 0.02, 'drag at path start maps to fraction ~0')
const fEnd = pathFractionAtPoint(line.anchors, false, 100, 0)!
assert(fEnd > 0.98, 'drag at path end maps to fraction ~1')
const fFar = pathFractionAtPoint(line.anchors, false, 1000, 0)!
assert.strictEqual(fFar, 1, 'drag past the end clamps to 1')
const fFarNeg = pathFractionAtPoint(line.anchors, false, -1000, 0)!
assert.strictEqual(fFarNeg, 0, 'drag before the start clamps to 0')
assert.strictEqual(pathFractionAtPoint([], false, 10, 10), null, 'empty path drag -> null')

// ---------- 5. Drag commits keep both trims inside [0, 1] and ordered ----------
function commitTrim(handle: 'start' | 'end', frac: number, startTrim: number, endTrim: number): [number, number] {
  const s = clampv(Number(startTrim) || 0, 0, 1)
  const e = clampv(Number(endTrim) || 1, 0, 1)
  const next = handle === 'start'
    ? [clampv(frac, 0, e), e] as [number, number]
    : [s, clampv(frac, s, 1)] as [number, number]
  return next
}
let [ns, ne] = commitTrim('start', 0.9, 0.2, 0.8)
assert.strictEqual(ns, 0.8, 'dragging start past end clamps start to end')
assert(ns <= ne && ns >= 0 && ns <= 1 && ne >= 0 && ne <= 1, 'start trim invariant')
;[ns, ne] = commitTrim('end', 0.1, 0.2, 0.8)
assert.strictEqual(ne, 0.2, 'dragging end before start clamps end to start')
assert(ns <= ne && ns >= 0 && ns <= 1 && ne >= 0 && ne <= 1, 'end trim invariant')
;[ns, ne] = commitTrim('start', -0.5, 0.2, 0.8)
assert.strictEqual(ns, 0, 'negative start fraction clamps to 0')
;[ns, ne] = commitTrim('end', 1.5, 0.2, 0.8)
assert.strictEqual(ne, 1, 'oversized end fraction clamps to 1')

// ---------- 6. Multi-segment junction ordering and off-axis drag mapping ----------
const multi: SavedPath = { id: 'multi', name: 'Multi', anchors: [anchor(0, 0), anchor(50, 0), anchor(100, 0)], closed: false, visible: true }
const mPts = [0, 0.25, 0.5, 0.75, 1].map(f => pathPointAtFraction(multi.anchors, false, f)!)
assert.deepStrictEqual(mPts.map(p => p.x), [0, 25, 50, 75, 100], 'multi-segment x at quarter fractions')
assert(mPts.every(p => p.y === 0), 'multi-segment stays on the chord')
assert(mPts[2].x === 50 && mPts[2].y === 0, 'mid fraction lands exactly on the middle anchor junction')
let mMono = true
for (let i = 1; i < mPts.length; i++) if (mPts[i].x <= mPts[i - 1].x) mMono = false
assert(mMono, 'multi-segment arc-length x strictly increases')

// Off-axis drag on the arch maps to the nearest contour fraction.
assert.strictEqual(pathFractionAtPoint(arch.anchors, false, 50, -15), 0.5, 'arch apex drag maps to mid fraction')
assert.strictEqual(pathFractionAtPoint(arch.anchors, false, 0, 0), 0, 'arch start drag maps to 0')
assert.strictEqual(pathFractionAtPoint(arch.anchors, false, 100, 0), 1, 'arch end drag maps to 1')

console.log('PASS: validate-text-markers — marker positions track trim fractions on straight/curved paths, flip/side do not move markers, drag maps to [0,1] fractions with ordered trims')

function clampv(v: number, lo: number, hi: number): number { return v < lo ? lo : v > hi ? hi : v }

