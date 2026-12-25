// Headless Canvas Size anchor-integrality regression test.
// Replicates the resizeCanvas anchor decision from src/editor/engine/engine.ts
// and asserts it for all 9 anchors x odd/even grow/shrink deltas, then drives
// the real Engine.resizeCanvas so layer offsets/positions stay integral.
// Fake pixel canvas so engine.ts imports headlessly (no GUI, native canvas or browser).
class FakeCanvas {
  width = 0
  height = 0
  getContext() {
    return {
      drawImage: () => undefined,
      save: () => undefined, restore: () => undefined,
      createImageData: () => ({ data: new Uint8ClampedArray(0), width: 0, height: 0 }),
      putImageData: () => undefined,
      getImageData: () => ({ data: new Uint8ClampedArray(0), width: 0, height: 0 }),
    }
  }
}
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { createElement: () => new FakeCanvas() },
})

import assert from 'node:assert/strict'
import { Engine } from '../src/editor/engine/engine'
import type { Layer, PsDocument } from '../src/editor/types'

// --- replicated anchor-math decision (must match engine.ts resizeCanvas) ---
type Side = 'start' | 'center' | 'end'
// Canvas Size keeps every registration shift integral: for odd deltas the start
// (left/top) side receives Math.floor(delta / 2) and the far side receives the
// remainder, so both per-side shifts are whole pixels and always sum to delta.
function sideShift(delta: number, side: Side): number {
  if (side === 'start') return 0
  if (side === 'end') return delta
  return Math.floor(delta / 2) // center: start side floor(delta/2); far side gets the remainder
}
function anchorShift(dw: number, dh: number, anchor: string) {
  const xSide: Side = anchor.includes('left') ? 'start' : anchor.includes('right') ? 'end' : 'center'
  const ySide: Side = anchor.includes('top') ? 'start' : anchor.includes('bottom') ? 'end' : 'center'
  return { dx: sideShift(dw, xSide), dy: sideShift(dh, ySide) }
}

const ANCHORS = [
  'center', 'top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right',
] as const
const DELTAS = [1, 2, -1, -3] // odd/even x grow/shrink

for (const anchor of ANCHORS) {
  for (const dw of DELTAS) {
    for (const dh of DELTAS) {
      const { dx, dy } = anchorShift(dw, dh, anchor)
      assert.ok(Number.isInteger(dx), `${anchor}: dx ${dx} must be integral for dw=${dw}`)
      assert.ok(Number.isInteger(dy), `${anchor}: dy ${dy} must be integral for dh=${dh}`)
      assert.ok(Number.isInteger(dw - dx), `${anchor}: far-x shift must be integral for dw=${dw}`)
      assert.ok(Number.isInteger(dh - dy), `${anchor}: far-y shift must be integral for dh=${dh}`)
      assert.equal(dx + (dw - dx), dw, `${anchor}: x per-side shifts must sum to delta`)
      assert.equal(dy + (dh - dy), dh, `${anchor}: y per-side shifts must sum to delta`)
      if (anchor.includes('left')) assert.equal(dx, 0, `${anchor}: left anchor pins x`)
      if (anchor.includes('right')) assert.equal(dx, dw, `${anchor}: right anchor shifts by full delta`)
      if (anchor.includes('top')) assert.equal(dy, 0, `${anchor}: top anchor pins y`)
      if (anchor.includes('bottom')) assert.equal(dy, dh, `${anchor}: bottom anchor shifts by full delta`)
      if (!anchor.includes('left') && !anchor.includes('right')) {
        assert.equal(dx, Math.floor(dw / 2), `${anchor}: center x is floor(delta/2)`)
      }
      if (!anchor.includes('top') && !anchor.includes('bottom')) {
        assert.equal(dy, Math.floor(dh / 2), `${anchor}: center y is floor(delta/2)`)
      }
    }
  }
}
console.log('Anchor math: 9 anchors x odd/even grow/shrink deltas integral and sum-to-delta')

// --- real Engine end-to-end: offsets/positions stay integral on odd deltas ---
const canvas = new FakeCanvas()
canvas.width = 100
canvas.height = 100
const layer: Layer = {
  id: 'l1', name: 'Layer 1', kind: 'raster', visible: true, opacity: 100, blendMode: 'normal',
  locked: false, clipped: false, canvas, offsetX: 10, offsetY: 20,
  transform: {
    x: 5, y: 8, flipX: false, flipY: false,
    quad: [{ x: 1, y: 2 }, { x: 11, y: 2 }, { x: 11, y: 22 }, { x: 1, y: 22 }],
  },
  text: { x: 3, y: 7, content: 'hi', fontFamily: 'sans-serif', fontSize: 12, align: 'left' },
  shape: { x: 4, y: 9, shape: 'rect', size: { w: 5, h: 5 }, pathAnchors: [{ x: 1, y: 1 }] },
  maskEnabled: true, vectorMask: null, adjustment: null, smartFilters: [], blendIf: null, fx: null,
  _v: 1, _mv: 1,
} as unknown as Layer
const doc: PsDocument = {
  id: 'doc1', name: 'Test', width: 100, height: 100, activeLayerId: 'l1', selectedLayerIds: ['l1'],
  layers: [layer],
  guides: [
    { id: 'g-in', orientation: 'v', pos: 50 },
    { id: 'g-edge', orientation: 'h', pos: 5 },
    { id: 'g-zero', orientation: 'v', pos: 0 },
    { id: 'g-max', orientation: 'h', pos: 100 },
  ],
  savedChannels: [],
  colorSamplers: [
    { id: 's-in', x: 30, y: 40 },
    { id: 's-zero', x: 0, y: 0 },
  ],
  frames: [{ id: 'f1', name: 'Frame 1', delayMs: 100, layers: { l1: { x: 2, y: 3, visible: true } } }],
  artboards: [{ id: 'a1', name: 'Artboard 1', x: 0, y: 0, width: 10, height: 10 }],
  activeArtboardId: 'a1',
  history: { states: [], index: -1 },
  _stroke: null, _strokeLayerId: null, _strokeErase: false, _strokeOpacity: 1, _strokeBlendMode: 'normal',
  _strokeBbox: null, _strokeV: 0, dirty: false,
} as unknown as PsDocument

const engine = new Engine()
engine.docs.push(doc)
engine.setActiveDocument(doc.id)

let expectedOffsetX = 10
let expectedOffsetY = 20
let expectedTx = 5
let expectedTy = 8
let expectedTextX = 3
let expectedTextY = 7
let expectedShapeX = 4
let expectedShapeY = 9
let expectedFrameX = 2
let expectedFrameY = 3
let expectedBoardX = 0
let expectedBoardY = 0

for (const anchor of ANCHORS) {
  for (const dw of [1, -1]) {
    const dh = dw
    const beforeW = doc.width
    const beforeH = doc.height
    engine.resizeCanvas({ w: beforeW + dw, h: beforeH + dh, anchor })
    const shift = anchorShift(dw, dh, anchor)
    expectedOffsetX += shift.dx
    expectedOffsetY += shift.dy
    expectedTx += shift.dx
    expectedTy += shift.dy
    expectedTextX += shift.dx
    expectedTextY += shift.dy
    expectedShapeX += shift.dx
    expectedShapeY += shift.dy
    expectedFrameX += shift.dx
    expectedFrameY += shift.dy
    expectedBoardX += shift.dx
    expectedBoardY += shift.dy
    assert.equal(doc.width, beforeW + dw, `${anchor}: width`)
    assert.equal(doc.height, beforeH + dh, `${anchor}: height`)
    assert.ok(Number.isInteger(layer.offsetX) && Number.isInteger(layer.offsetY), `${anchor}: layer offsets integral`)
    assert.equal(layer.offsetX, expectedOffsetX, `${anchor}: layer offsetX`)
    assert.equal(layer.offsetY, expectedOffsetY, `${anchor}: layer offsetY`)
    assert.ok(Number.isInteger(layer.transform!.x) && Number.isInteger(layer.transform!.y), `${anchor}: transform integral`)
    assert.equal(layer.transform!.x, expectedTx, `${anchor}: transform x`)
    assert.equal(layer.transform!.y, expectedTy, `${anchor}: transform y`)
    assert.ok(Number.isInteger(layer.text!.x) && Number.isInteger(layer.text!.y), `${anchor}: text position integral`)
    assert.equal(layer.text!.x, expectedTextX, `${anchor}: text x`)
    assert.equal(layer.text!.y, expectedTextY, `${anchor}: text y`)
    assert.ok(Number.isInteger(layer.shape!.x) && Number.isInteger(layer.shape!.y), `${anchor}: shape position integral`)
    assert.equal(layer.shape!.x, expectedShapeX, `${anchor}: shape x`)
    assert.equal(layer.shape!.y, expectedShapeY, `${anchor}: shape y`)
    const frameEntry = doc.frames![0].layers['l1']
    assert.ok(Number.isInteger(frameEntry.x) && Number.isInteger(frameEntry.y), `${anchor}: frame position integral`)
    assert.equal(frameEntry.x, expectedFrameX, `${anchor}: frame x`)
    const board = doc.artboards![0]
    assert.ok(Number.isInteger(board.x) && Number.isInteger(board.y), `${anchor}: artboard position integral`)
    assert.equal(board.x, expectedBoardX, `${anchor}: artboard x`)
  }
}

// Guides/color samplers that fall outside the new bounds are dropped; in-bounds
// ones translate by integral amounts. (Drop policy documented as intentional:
// Photoshop keep/drop behavior is unverified; only our policy is documented here.)
const guidesById = new Map(doc.guides!.map(g => [g.id, g]))
assert.equal(doc.guides!.length, 3, 'out-of-bounds guide at pos 0 dropped on shrink; in-bounds guides kept')
assert.ok(!guidesById.has('g-zero'), 'guide at pos 0 shifted outside new bounds is dropped')
assert.equal(guidesById.get('g-in')!.pos, 47)
assert.equal(guidesById.get('g-edge')!.pos, 2)
assert.equal(guidesById.get('g-max')!.pos, 97)
for (const g of doc.guides!) assert.ok(Number.isInteger(g.pos), 'guide positions integral')

const samplersById = new Map(doc.colorSamplers!.map(s => [s.id, s]))
assert.equal(doc.colorSamplers!.length, 1, 'out-of-bounds sampler at (0,0) dropped on shrink; in-bounds sampler kept')
assert.ok(!samplersById.has('s-zero'), 'sampler shifted outside new bounds is dropped')
assert.deepEqual([samplersById.get('s-in')!.x, samplersById.get('s-in')!.y], [27, 37])
for (const s of doc.colorSamplers!) {
  assert.ok(Number.isInteger(s.x) && Number.isInteger(s.y), 'sampler positions integral')
}

console.log('Canvas Size: anchor shifts integral; out-of-bounds guides/samplers dropped')
