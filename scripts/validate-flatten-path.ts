// Headless validation of editable-path flattening in
// src/editor/engine/flatten-path.ts — parity line 196 follow-through.
import assert from "node:assert/strict"
import { flattenPathAnchors } from "../src/editor/engine/flatten-path"

function anchor(x: number, y: number, outX = 0, outY = 0, inX = 0, inY = 0) {
  return { x, y, inX, inY, outX, outY, pair: false }
}

// --- straight path: handles zero, points stay collinear ---
{
  const pts = flattenPathAnchors([anchor(0, 0), anchor(10, 0)], false, 4)
  assert.strictEqual(pts.length, 5, "two anchors, 4 segments")
  assert.deepStrictEqual(pts[0], { x: 0, y: 0 }, "starts at first anchor")
  assert.deepStrictEqual(pts[4], { x: 10, y: 0 }, "ends at last anchor")
  assert.ok(pts.every(p => p.y === 0), "straight line stays flat")
}

// --- curved segment: handles bend the polyline off the chord ---
{
  const pts = flattenPathAnchors([anchor(0, 0, 0, 10), anchor(10, 0, 0, -10)], false, 4)
  const mid = pts[2]
  assert.ok(mid.y > 0, "curve bows above the chord")
  assert.ok(pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)), "finite points")
}

// --- closed path wraps back to the first anchor ---
{
  const tri = [anchor(0, 0), anchor(10, 0), anchor(5, 10)]
  const pts = flattenPathAnchors(tri, true, 2)
  assert.strictEqual(pts.length, 7, "3 segments x 2 + start")
  const last = pts[pts.length - 1]
  assert.ok(Math.abs(last.x - 0) < 1e-9 && Math.abs(last.y - 0) < 1e-9, "closes at first anchor")
}

// --- guards ---
{
  assert.strictEqual(flattenPathAnchors([anchor(0, 0)], false, 4).length, 0, "single anchor empty")
  assert.strictEqual(flattenPathAnchors([], true, 4).length, 0, "empty anchors")
  assert.strictEqual(flattenPathAnchors([anchor(0, 0), anchor(Number.NaN, 1)], false, 4).length, 0, "non-finite empty")
  assert.strictEqual(flattenPathAnchors([anchor(0, 0), anchor(1, 1)], false, 0).length, 2, "segment count clamps to 1")
}

console.log("flatten path: collinear straight, bowed curve, closed wrap and guards verified.")
