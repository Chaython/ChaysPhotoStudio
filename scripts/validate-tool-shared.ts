// Headless validation of the pure helpers in src/editor/tools/shared.ts
// (combineMode, ema, symmetricPoints, brushSettingsFrom). The module's
// store/engine imports load headlessly; these functions are pure.
import assert from 'node:assert/strict'
import { combineMode, ema, symmetricPoints, brushSettingsFrom, walkDabs, walkDabsEach, symmetricPointsInto, newDrag, pointerDoc, getBgColor } from '../src/editor/tools/shared'

// combineMode maps shift/alt modifiers to a selection-combine mode.
assert.strictEqual(combineMode({ shift: true, alt: true }), 'intersect', 'shift+alt intersects')
assert.strictEqual(combineMode({ shift: true, alt: false }), 'add', 'shift adds')
assert.strictEqual(combineMode({ shift: false, alt: true }), 'subtract', 'alt subtracts')
assert.strictEqual(combineMode({ shift: false, alt: false }, 'add'), 'add', 'no modifier keeps the base mode')

// ema is a clamped-alpha exponential moving average.
assert.strictEqual(ema(0, 10, 0.5), 5, 'ema midpoint')
assert.strictEqual(ema(10, 0, 0.5), 5, 'ema converges toward the target')
assert.strictEqual(ema(0, 10, 2), 10, 'alpha clamps high to 1')
assert.strictEqual(ema(0, 10, -1), 0, 'alpha clamps low to 0')

// symmetricPoints mirrors a point per the symmetry mode.
assert.deepStrictEqual(symmetricPoints(10, 20, { mode: 'mirror-x', count: 6, w: 100, h: 100 }), [{ x: 10, y: 20 }, { x: 90, y: 20 }], 'mirror-x reflects across x')
assert.deepStrictEqual(symmetricPoints(10, 20, { mode: 'mirror-y', count: 6, w: 100, h: 100 }), [{ x: 10, y: 20 }, { x: 10, y: 80 }], 'mirror-y reflects across y')
assert.deepStrictEqual(symmetricPoints(10, 20, { mode: 'point', count: 6, w: 100, h: 100 }), [{ x: 10, y: 20 }, { x: 90, y: 20 }, { x: 10, y: 80 }, { x: 90, y: 80 }], 'point reflects both axes')
assert.strictEqual(symmetricPoints(10, 20, { mode: 'off', count: 6, w: 100, h: 100 }).length, 1, 'off emits only the source point')
assert.strictEqual(symmetricPoints(60, 50, { mode: 'mandala', count: 6, w: 100, h: 100 }).length, 12, 'mandala with 6 sectors emits 12 points')

// brushSettingsFrom applies defaults and scales spacing to 0..1.
assert.deepStrictEqual(brushSettingsFrom({ size: 40, hardness: 80, opacity: 100, flow: 100, spacing: 15 }, '#ff0000'), { size: 40, hardness: 80, opacity: 100, flow: 100, spacing: 0.15, color: '#ff0000' }, 'brushSettingsFrom explicit')
{
  const d = brushSettingsFrom({})
  assert.strictEqual(d.size, 40, 'default size')
  assert.strictEqual(d.spacing, 0.15, 'default spacing scaled')
  assert.strictEqual(d.color, undefined, 'no color without one')
}

// Dab spacing along a stroke and the incremental symmetry-point writer.
{
  const pts = walkDabs(0, 0, 10, 0, 2)
  assert.strictEqual(pts.length, 5, 'walkDabs spaces five dabs across 10px at 2px spacing')
  assert.deepStrictEqual(pts[0], { x: 2, y: 0 }, 'first dab is one step along')
  assert.deepStrictEqual(pts[pts.length - 1], { x: 10, y: 0 }, 'last dab lands on the endpoint')
  assert.deepStrictEqual(walkDabs(0, 0, 0, 0, 2), [], 'a zero-length stroke produces no dabs')
  const mirror: { x: number; y: number }[] = []
  assert.strictEqual(symmetricPointsInto(5, 5, { mode: 'mirror-x', w: 20, h: 20 } as never, mirror), 2, 'mirror-x writes two points')
  assert.deepStrictEqual(mirror, [{ x: 5, y: 5 }, { x: 15, y: 5 }], 'mirror-x reflects across the centre')
  const off: { x: number; y: number }[] = []
  assert.strictEqual(symmetricPointsInto(5, 5, { mode: 'off' } as never, off), 1, 'off writes only the source point')
}

// Fresh drag state, pointer->doc mapping, and the store-backed background colour.
assert.deepStrictEqual(newDrag(), { startX: 0, startY: 0, lastX: 0, lastY: 0, active: false }, 'newDrag starts idle at the origin')
assert.deepStrictEqual(pointerDoc({ docX: 3, docY: 7 } as never), { x: 3, y: 7 }, 'pointerDoc maps doc coordinates')
assert.strictEqual(getBgColor(), '#000000', 'default background colour')

// The incremental dab walker visits points and reports the capped count.
{
  const seen: { x: number; y: number }[] = []
  const res = walkDabsEach(0, 0, 10, 0, 2, (x, y) => seen.push({ x, y }))
  assert.strictEqual(res.count, 5, 'walkDabsEach visits five dabs across 10px at 2px spacing')
  assert.deepStrictEqual(seen[seen.length - 1], { x: 10, y: 0 }, 'the last visit lands on the endpoint')
  assert.strictEqual(res.lastX, 10, 'lastX is the endpoint')
  const zero = walkDabsEach(4, 4, 4, 4, 2, () => { throw new Error('must not visit') })
  assert.strictEqual(zero.count, 0, 'a zero-length stroke visits nothing')
  assert.deepStrictEqual({ x: zero.lastX, y: zero.lastY }, { x: 4, y: 4 }, 'a zero-length stroke keeps the start')
  let cappedCount = 0
  const capped = walkDabsEach(0, 0, 1000, 0, 1, () => { cappedCount++ })
  assert.strictEqual(capped.count, 256, 'the per-event dab cap is 256')
  assert.strictEqual(cappedCount, 256, 'the cap bounds the visits')
  assert.strictEqual(capped.lastX, 1000, 'a capped walk still ends on the endpoint')
}

// walkDabsEach: a stroke shorter than one spacing step (ideal <= 0) visits nothing and keeps the start.
{
  const short = walkDabsEach(0, 0, 1, 0, 2, () => { throw new Error('must not visit') })
  assert.strictEqual(short.count, 0, 'a sub-step stroke visits nothing')
  assert.deepStrictEqual({ x: short.lastX, y: short.lastY }, { x: 0, y: 0 }, 'a sub-step stroke keeps the start')
}

// symmetricPointsInto mirror-y and point modes mirror symmetricPoints exactly.
{
  const my: { x: number; y: number }[] = []
  assert.strictEqual(symmetricPointsInto(5, 5, { mode: 'mirror-y', w: 20, h: 20 } as never, my), 2, 'mirror-y writes two points')
  assert.deepStrictEqual(my, [{ x: 5, y: 5 }, { x: 5, y: 15 }], 'mirror-y reflects across the horizontal centre')
  const pt: { x: number; y: number }[] = []
  assert.strictEqual(symmetricPointsInto(5, 5, { mode: 'point', w: 20, h: 20 } as never, pt), 4, 'point writes four points')
  assert.deepStrictEqual(pt, [{ x: 5, y: 5 }, { x: 15, y: 5 }, { x: 5, y: 15 }, { x: 15, y: 15 }], 'point reflects both axes')
}

console.log('tool-shared: combineMode modifier mapping, ema clamped average, symmetricPoints mirror/point/mandala, walkDabs/walkDabsEach geometry (incl. the 256-dab cap), symmetricPointsInto, drag/pointer helpers and brushSettingsFrom defaults/spacing verified.')