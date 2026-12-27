// Headless validation of polylineLength/pointAtDistance in
// src/editor/engine/polyline-arc.ts — arc-length sampling for stroke/text/spine
// rendering. Pure math; no canvas.
import assert from 'node:assert/strict'
import { polylineLength, pointAtDistance } from '../src/editor/engine/polyline-arc'

function P(x: number, y: number) { return { x, y } }

// --- total length of an L-shaped polyline (3 + 4) ---
{
  const pts = [P(0, 0), P(3, 0), P(3, 4)]
  assert.strictEqual(polylineLength(pts), 7, 'L-shape length is 7')
  assert.strictEqual(polylineLength([]), 0, 'empty polyline has zero length')
  assert.strictEqual(polylineLength([P(2, 3)]), 0, 'single point has zero length')
}

// --- point at distance 0 is the first point with the first segment angle ---
{
  const s = pointAtDistance([P(0, 0), P(3, 0), P(3, 4)], 0)
  assert.deepStrictEqual(s.point, P(0, 0), 'distance 0 is the start')
  assert.strictEqual(s.angle, 0, 'first segment runs along +x')
}

// --- point midway along the path ---
{
  const s = pointAtDistance([P(0, 0), P(3, 0), P(3, 4)], 5)
  assert.strictEqual(s.point.x, 3, 'x stays on the vertical leg')
  assert.strictEqual(s.point.y, 2, 'two units up the vertical leg')
  assert.ok(Math.abs(s.angle - Math.PI / 2) < 1e-9, 'vertical leg tangent is 90 degrees')
}

// --- distances beyond the path clamp to the end ---
{
  const s = pointAtDistance([P(0, 0), P(3, 0), P(3, 4)], 100)
  assert.deepStrictEqual(s.point, P(3, 4), 'overshoot clamps to the last point')
  const neg = pointAtDistance([P(0, 0), P(3, 0)], -5)
  assert.deepStrictEqual(neg.point, P(0, 0), 'negative distance clamps to the start')
}

// --- degenerate inputs ---
{
  assert.deepStrictEqual(pointAtDistance([], 3).point, P(0, 0), 'empty path samples the origin')
  assert.deepStrictEqual(pointAtDistance([P(4, 4)], 2).point, P(4, 4), 'single point ignores distance')
}

console.log('polyline arc: L-shape length, distance-0/midpoint sampling, end clamping and degenerate inputs verified.')
