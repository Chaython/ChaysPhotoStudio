// Headless validation of the pure guides/rulers geometry helpers in
// src/editor/engine/guides.ts: docToScreen (doc->screen), hitGuide (nearest
// guide within a screen threshold), snapToGuides (snap a doc point to nearby
// guides), and gridStep (fixed or zoom-adaptive grid step). All pure.
import assert from 'node:assert/strict'
import { docToScreen, hitGuide, snapToGuides, gridStep, RULER_W, drawGuides, drawPixelGrid, drawGrid, drawRulers } from '../src/editor/engine/guides'
import type { Guide, ViewportState } from '../src/editor/types'

function view(zoom: number, panX = 0, panY = 0): ViewportState { return { zoom, panX, panY } }
function doc(guides: Guide[]): any { return { guides } }

// docToScreen: screen = pan + doc * zoom.
{
  const p = docToScreen(view(2, 10, 20), 5, 5)
  assert.strictEqual(p.x, 20, 'doc x 5 at zoom 2 pan 10 -> screen 20')
  assert.strictEqual(p.y, 30, 'doc y 5 at zoom 2 pan 20 -> screen 30')
}

// hitGuide: the nearest guide within the threshold wins; far/empty -> null.
{
  const guides: Guide[] = [
    { id: 'h', orientation: 'h', pos: 50 },
    { id: 'v', orientation: 'v', pos: 30 },
  ]
  const d = doc(guides)
  const v = view(1)
  assert.strictEqual(hitGuide(d, v, 10, 50, 5)?.id, 'h', 'a point on the horizontal guide hits it')
  assert.strictEqual(hitGuide(d, v, 30, 10, 5)?.id, 'v', 'a point on the vertical guide hits it')
  assert.strictEqual(hitGuide(d, v, 500, 500, 5), null, 'a far point hits nothing')
  assert.strictEqual(hitGuide(doc([]), v, 0, 0, 5), null, 'an empty guide list hits nothing')
}

// snapToGuides: a doc point within the screen threshold snaps to each guide axis.
{
  const guides: Guide[] = [
    { id: 'gv', orientation: 'v', pos: 40 },
    { id: 'gh', orientation: 'h', pos: 60 },
  ]
  const d = doc(guides)
  const v = view(1)
  const near = snapToGuides(d, v, 42, 61, 6)
  assert.strictEqual(near.x, 40, 'x snaps to the vertical guide at 40')
  assert.strictEqual(near.y, 60, 'y snaps to the horizontal guide at 60')
  assert.ok(near.snappedX && near.snappedY, 'both axes report snapping')
  const far = snapToGuides(d, v, 100, 100, 6)
  assert.strictEqual(far.x, 100, 'a far point keeps its x')
  assert.ok(!far.snappedX && !far.snappedY, 'a far point snaps nothing')
}

// gridStep: a positive gridSize is used as-is; otherwise the first step whose
// screen size reaches 64 px, falling back to the largest step at low zoom.
{
  assert.strictEqual(gridStep(view(1), 25), 25, 'a fixed gridSize is used directly')
  assert.strictEqual(gridStep(view(1), 0), 64, 'at zoom 1 the first >=64px step is 64')
  assert.strictEqual(gridStep(view(0.5), 0), 200, 'at zoom 0.5 the first >=64px step is 200')
  assert.strictEqual(gridStep(view(0.05), 0), 1000, 'at very low zoom the largest step wins')
}

// hitGuide: the nearest guide within the threshold wins; the boundary (d == threshold) hits.
{
  const two: Guide[] = [{ id: 'a', orientation: 'h', pos: 50 }, { id: 'b', orientation: 'h', pos: 60 }]
  assert.strictEqual(hitGuide(doc(two), view(1), 10, 52, 5)?.id, 'a', 'nearest of two guides wins (pos 50)')
  assert.strictEqual(hitGuide(doc(two), view(1), 10, 58, 5)?.id, 'b', 'nearest of two guides wins (pos 60)')
  const one: Guide[] = [{ id: 'c', orientation: 'h', pos: 50 }]
  assert.strictEqual(hitGuide(doc(one), view(1), 10, 55, 5)?.id, 'c', 'a point exactly at the threshold hits')
  assert.strictEqual(hitGuide(doc(one), view(1), 10, 56, 5), null, 'a point beyond the threshold misses')
  // zoom-aware screen distance: an h guide at pos 50 sits at screen y = 50 * zoom.
  assert.strictEqual(hitGuide(doc(one), view(2), 0, 100, 5)?.id, 'c', 'zoom 2 places the guide at screen y 100')
}

// snapToGuides: the doc threshold is screenThreshold / zoom, and the nearest guide wins.
{
  const v40: Guide[] = [{ id: 'v', orientation: 'v', pos: 40 }]
  // zoom 2 -> thresholdDoc = 6 / 2 = 3: x=42 (d 2) snaps, x=44 (d 4) does not.
  assert.strictEqual(snapToGuides(doc(v40), view(2), 42, 0, 6).x, 40, 'zoom 2 snaps a point within the doc threshold')
  assert.strictEqual(snapToGuides(doc(v40), view(2), 44, 0, 6).x, 44, 'zoom 2 keeps a point beyond the doc threshold')
  const two: Guide[] = [{ id: 'p', orientation: 'v', pos: 40 }, { id: 'q', orientation: 'v', pos: 50 }]
  assert.strictEqual(snapToGuides(doc(two), view(1), 42, 0, 6).x, 40, 'the nearest same-axis guide wins')
}

// The ruler strip is a fixed 18 px wide in screen space.
assert.strictEqual(RULER_W, 18, 'ruler strip width')

// ---- the overlay draw functions over a fake recording context ----
type Call = { op: string; args: unknown[] }
function fakeCtx() {
  const calls: Call[] = []
  const ctx: any = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    save: () => calls.push({ op: 'save', args: [] }),
    restore: () => calls.push({ op: 'restore', args: [] }),
    translate: (...a: number[]) => calls.push({ op: 'translate', args: a }),
    rotate: (...a: number[]) => calls.push({ op: 'rotate', args: a }),
    beginPath: () => calls.push({ op: 'beginPath', args: [] }),
    moveTo: (x: number, y: number) => calls.push({ op: 'moveTo', args: [x, y] }),
    lineTo: (x: number, y: number) => calls.push({ op: 'lineTo', args: [x, y] }),
    stroke: () => calls.push({ op: 'stroke', args: [] }),
    fillRect: (...a: number[]) => calls.push({ op: 'fillRect', args: a }),
    rect: (...a: number[]) => calls.push({ op: 'rect', args: a }),
    clip: () => calls.push({ op: 'clip', args: [] }),
    setLineDash: (a: number[]) => calls.push({ op: 'setLineDash', args: [a] }),
    fillText: (t: string, x: number, y: number) => calls.push({ op: 'fillText', args: [t, x, y] }),
    measureText: (t: string) => ({ width: String(t).length * 5 }),
  }
  return { ctx, calls }
}
function docOf(width: number, height: number, guides: Guide[]): any {
  return { width, height, guides }
}

// drawGuides: no guides draws nothing; one h + one v guide stroke at
// screen coords pan + pos*zoom + 0.5.
{
  const empty = fakeCtx()
  drawGuides(empty.ctx, docOf(10, 10, []), view(2), 100, 100)
  assert.strictEqual(empty.calls.length, 0, 'no guides draws nothing')
  const both = fakeCtx()
  drawGuides(both.ctx, docOf(10, 10, [{ id: 'a', orientation: 'h', pos: 100 }, { id: 'b', orientation: 'v', pos: 50 }]), view(2), 100, 100)
  const moves = both.calls.filter(c => c.op === 'moveTo')
  assert.strictEqual(moves.length, 2, 'one moveTo per guide')
  assert.deepStrictEqual(moves[0].args, [RULER_W, 0 + 100 * 2 + 0.5], 'horizontal guide screen y')
  assert.deepStrictEqual(moves[1].args, [0 + 50 * 2 + 0.5, RULER_W], 'vertical guide screen x')
  assert.strictEqual(both.calls.filter(c => c.op === 'stroke').length, 2, 'two strokes')
}

// drawPixelGrid: zoom below 4 and the 2400-px visible cap both draw nothing;
// a 10x10 doc at zoom 4 draws 6 columns + 6 rows of hairlines.
{
  const low = fakeCtx()
  drawPixelGrid(low.ctx, docOf(10, 10, []), view(2), 100, 100)
  assert.strictEqual(low.calls.length, 0, 'zoom below 4 draws nothing')
  const capped = fakeCtx()
  drawPixelGrid(capped.ctx, docOf(3000, 3000, []), view(4), 10000, 10000)
  assert.strictEqual(capped.calls.length, 0, 'the 2400-px cap draws nothing')
  const fine = fakeCtx()
  drawPixelGrid(fine.ctx, docOf(10, 10, []), view(4), 100, 100)
  assert.strictEqual(fine.calls.filter(c => c.op === 'moveTo').length, 12, '6 columns + 6 rows in one path')
  assert.strictEqual(fine.calls.filter(c => c.op === 'stroke').length, 1, 'one stroke for the whole grid')
}

// drawGrid: a doc smaller than the ruler strips draws nothing; a normal view
// clips to the doc rect and strokes grid lines.
{
  const tiny = fakeCtx()
  drawGrid(tiny.ctx, docOf(1, 1, []), view(1), 100, 100, null)
  assert.strictEqual(tiny.calls.length, 0, 'a degenerate doc draws nothing')
  const normal = fakeCtx()
  drawGrid(normal.ctx, docOf(200, 200, []), view(1), 400, 400, null)
  assert.ok(normal.calls.some(c => c.op === 'clip'), 'the grid clips to the doc rect')
  assert.ok(normal.calls.filter(c => c.op === 'stroke').length > 0, 'grid lines are stroked')
}

// drawRulers: a too-small canvas draws nothing; a normal canvas saves first,
// labels the corner square with the unit, and strokes tick marks.
{
  const tiny = fakeCtx()
  drawRulers(tiny.ctx, docOf(10, 10, []), view(1), 20, 20, null)
  assert.strictEqual(tiny.calls.length, 0, 'a tiny canvas draws no rulers')
  const normal = fakeCtx()
  drawRulers(normal.ctx, docOf(100, 100, []), view(1), 200, 200, { x: 100, y: 100 })
  assert.deepStrictEqual(normal.calls[0], { op: 'save', args: [] }, 'rulers save first')
  const firstText = normal.calls.find(c => c.op === 'fillText')!
  assert.deepStrictEqual(firstText.args, ['px', RULER_W / 2, RULER_W / 2 + 1], 'corner unit symbol')
  assert.ok(normal.calls.filter(c => c.op === 'stroke').length > 0, 'tick marks are stroked')
}

console.log('guides: docToScreen, hitGuide, snapToGuides, gridStep, RULER_W and the guide/pixel-grid/grid/ruler draw functions verified.')
