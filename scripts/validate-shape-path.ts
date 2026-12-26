// Headless validation of traceShapePath in src/editor/engine/shape-path.ts:
// the vector geometry for every ShapeSpec kind, traced onto a fake recording
// CanvasRenderingContext2D (type-only import; no DOM needed).
import assert from 'node:assert/strict'
import { traceShapePath } from '../src/editor/engine/shape-path'
import type { ShapeSpec, PathAnchor } from '../src/editor/types'

type Call = { op: string; args: unknown[] }
function fakeCtx() {
  const calls: Call[] = []
  const ctx: any = {
    beginPath: () => calls.push({ op: 'beginPath', args: [] }),
    moveTo: (...a: number[]) => calls.push({ op: 'moveTo', args: a }),
    lineTo: (...a: number[]) => calls.push({ op: 'lineTo', args: a }),
    bezierCurveTo: (...a: number[]) => calls.push({ op: 'bezierCurveTo', args: a }),
    closePath: () => calls.push({ op: 'closePath', args: [] }),
    roundRect: (...a: unknown[]) => calls.push({ op: 'roundRect', args: a }),
    ellipse: (...a: number[]) => calls.push({ op: 'ellipse', args: a }),
    arcTo: (...a: number[]) => calls.push({ op: 'arcTo', args: a }),
    rect: (...a: number[]) => calls.push({ op: 'rect', args: a }),
  }
  return { ctx, calls }
}

function spec(partial: Partial<ShapeSpec> & { shape: ShapeSpec['shape'] }): ShapeSpec {
  return {
    x: 10, y: 20, w: 40, h: 30, radius: 8, fill: null, stroke: null, strokeWidth: 1,
    sides: 5, starInset: 45, ...partial,
  }
}
function anchor(x: number, y: number, outX = 0, outY = 0, inX = 0, inY = 0): PathAnchor {
  return { x, y, inX, inY, outX, outY, pair: false }
}

// The default kind is a plain rectangle.
{
  const { ctx, calls } = fakeCtx()
  traceShapePath(ctx, spec({ shape: 'rect' }))
  assert.deepStrictEqual(calls.map(c => c.op), ['beginPath', 'rect'], 'rect is beginPath + rect')
  assert.deepStrictEqual(calls[1].args, [10, 20, 40, 30], 'rect geometry')
}

// A line is two points; an ellipse is centred with half-size radii.
{
  const line = fakeCtx()
  traceShapePath(line.ctx, spec({ shape: 'line' }))
  assert.deepStrictEqual(line.calls.map(c => c.op), ['beginPath', 'moveTo', 'lineTo'], 'line path ops')
  assert.deepStrictEqual(line.calls[2].args, [50, 50], 'line end point')
  const ellipse = fakeCtx()
  traceShapePath(ellipse.ctx, spec({ shape: 'ellipse' }))
  assert.deepStrictEqual(ellipse.calls[1].args, [30, 35, 20, 15, 0, 0, Math.PI * 2], 'ellipse centre/radii')
}

// Polygons: triangle has 3 points, a 6-sided polygon 6, a 5-point star 10.
{
  const tri = fakeCtx()
  traceShapePath(tri.ctx, spec({ shape: 'triangle' }))
  assert.strictEqual(tri.calls.filter(c => c.op === 'lineTo').length, 2, 'triangle has 2 lineTo')
  assert.ok(tri.calls.some(c => c.op === 'closePath'), 'triangle closes')
  const hex = fakeCtx()
  traceShapePath(hex.ctx, spec({ shape: 'polygon', sides: 6 }))
  assert.strictEqual(hex.calls.filter(c => c.op === 'lineTo').length, 5, 'hexagon has 5 lineTo')
  const star = fakeCtx()
  traceShapePath(star.ctx, spec({ shape: 'star', sides: 5, starInset: 40 }))
  assert.strictEqual(star.calls.filter(c => c.op === 'lineTo').length, 9, 'a 5-point star has 9 lineTo')
}

// Rounded rect: one moveTo, four arcTo, close; the radius is clamped.
{
  const { ctx, calls } = fakeCtx()
  traceShapePath(ctx, spec({ shape: 'rounded-rect', radius: 8 }))
  assert.deepStrictEqual(calls.map(c => c.op), ['beginPath', 'moveTo', 'arcTo', 'arcTo', 'arcTo', 'arcTo', 'closePath'], 'rounded-rect ops')
  assert.deepStrictEqual(calls[1].args, [18, 20], 'rounded-rect starts after the radius')
}

// A closed Bezier path: moveTo, one bezier per anchor pair, a closing bezier,
// then closePath. An open path omits the closing curve and closePath.
{
  const anchors = [anchor(0, 0, 5, 0), anchor(10, 0, 0, 0, -5, 0), anchor(10, 10)]
  const closed = fakeCtx()
  traceShapePath(closed.ctx, spec({ shape: 'path', pathAnchors: anchors, pathClosed: true }))
  assert.deepStrictEqual(closed.calls.map(c => c.op), ['beginPath', 'moveTo', 'bezierCurveTo', 'bezierCurveTo', 'bezierCurveTo', 'closePath'], 'closed path ops')
  assert.deepStrictEqual(closed.calls[2].args, [5, 0, 5, 0, 10, 0], 'first bezier uses out/in handles')
  const open = fakeCtx()
  traceShapePath(open.ctx, spec({ shape: 'path', pathAnchors: anchors, pathClosed: false }))
  assert.ok(!open.calls.some(c => c.op === 'closePath'), 'an open path does not close')
  const bare = fakeCtx()
  traceShapePath(bare.ctx, spec({ shape: 'path' }))
  assert.deepStrictEqual(bare.calls.map(c => c.op), ['beginPath', 'rect'], 'a path without anchors falls back to rect')
}

// The curve kind and the diamond polygon.
{
  const curve = fakeCtx()
  traceShapePath(curve.ctx, spec({ shape: 'curve' }))
  assert.deepStrictEqual(curve.calls.map(c => c.op), ['beginPath', 'moveTo', 'bezierCurveTo', 'bezierCurveTo'], 'curve ops')
  assert.deepStrictEqual(curve.calls[1].args, [10, 50], 'curve starts at the bottom-left')
  const diamond = fakeCtx()
  traceShapePath(diamond.ctx, spec({ shape: 'diamond' }))
  assert.strictEqual(diamond.calls.filter(c => c.op === 'lineTo').length, 3, 'diamond has 3 lineTo')
}

console.log('shape-path: rect/line/ellipse/polygon/star/rounded-rect/path/curve/diamond geometry verified on a fake ctx2d.')