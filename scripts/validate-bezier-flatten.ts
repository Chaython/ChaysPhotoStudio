// Headless validation of flattenCubicBezier/flattenQuadraticBezier in
// src/editor/engine/bezier-flatten.ts — vector curve flattening. Pure Bernstein
// sampling; no canvas.
import assert from 'node:assert/strict'
import {
  flattenCubicBezier,
  flattenQuadraticBezier,
  cubicBezierPoint,
  quadraticBezierPoint,
  type Point,
} from '../src/editor/engine/bezier-flatten'

function P(x: number, y: number): Point {
  return { x, y }
}

// --- straight cubic (collinear controls) flattens to a straight line ---
{
  const pts = flattenCubicBezier(P(0, 0), P(1, 0), P(2, 0), P(3, 0), 4)
  assert.strictEqual(pts.length, 5, 'segments+1 points')
  assert.deepStrictEqual(pts[0], P(0, 0), 'first point is p0')
  assert.deepStrictEqual(pts[4], P(3, 0), 'last point is p3')
  assert.strictEqual(pts[2].x, 1.5, 'midpoint is halfway along the line')
  assert.strictEqual(pts[2].y, 0, 'straight curve stays on y=0')
}

// --- endpoint evaluation matches the flatten endpoints ---
{
  const p0 = P(2, -1), p3 = P(-4, 6)
  assert.deepStrictEqual(cubicBezierPoint(p0, P(0,0), P(0,0), p3, 0), p0, 't=0 is p0')
  assert.deepStrictEqual(cubicBezierPoint(p0, P(0,0), P(0,0), p3, 1), p3, 't=1 is p3')
}

// --- quadratic bulges toward its control point ---
{
  const mid = quadraticBezierPoint(P(0, 0), P(1, 2), P(2, 0), 0.5)
  assert.strictEqual(mid.x, 1, 'x midpoint is the control x')
  assert.strictEqual(mid.y, 1, 'y midpoint is half the control height')
  const flat = flattenQuadraticBezier(P(0, 0), P(1, 2), P(2, 0), 2)
  assert.strictEqual(flat.length, 3, 'quadratic flatten yields segments+1 points')
  assert.deepStrictEqual(flat[0], P(0, 0), 'quadratic starts at p0')
  assert.deepStrictEqual(flat[2], P(2, 0), 'quadratic ends at p2')
}

// --- segment counts clamp to at least 1 ---
{
  assert.strictEqual(flattenCubicBezier(P(0,0), P(1,0), P(2,0), P(3,0), 0).length, 2, 'zero segments clamp to one segment')
  assert.strictEqual(flattenQuadraticBezier(P(0,0), P(1,1), P(2,0), -3).length, 2, 'negative segments clamp to one segment')
}

console.log('bezier flatten: straight-cubic collinearity, endpoints, quadratic bulge and segment clamping verified.')
