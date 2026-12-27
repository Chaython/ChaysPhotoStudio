// Headless validation of path-marker geometry in
// src/editor/engine/path-markers.ts — parity line 203 follow-through.
import assert from "node:assert/strict"
import { markerPolygon } from "../src/editor/engine/path-markers"

// --- arrow facing right ---
{
  const m = markerPolygon("arrow", 10, 10, 0, 4)
  assert.strictEqual(m.length, 3)
  assert.deepStrictEqual(m[0], { x: 10, y: 10 }, "tip at endpoint")
  assert.ok(Math.abs(m[1].x - 6) < 1e-9 && Math.abs(m[1].y - 12) < 1e-9, "base corner")
  assert.ok(Math.abs(m[2].x - 6) < 1e-9 && Math.abs(m[2].y - 8) < 1e-9, "base corner")
}

// --- arrow facing up (angle pi/2) ---
{
  const m = markerPolygon("arrow", 10, 10, Math.PI / 2, 4)
  assert.deepStrictEqual(m[0], { x: 10, y: 10 })
  assert.ok(Math.abs(m[1].x - 8) < 1e-9 && Math.abs(m[1].y - 6) < 1e-9)
  assert.ok(Math.abs(m[2].x - 12) < 1e-9 && Math.abs(m[2].y - 6) < 1e-9)
}

// --- diamond: tip, side, back, side ---
{
  const m = markerPolygon("diamond", 10, 10, 0, 4)
  assert.strictEqual(m.length, 4)
  assert.deepStrictEqual(m[0], { x: 10, y: 10 }, "tip")
  assert.ok(Math.abs(m[2].x - 6) < 1e-9 && Math.abs(m[2].y - 10) < 1e-9, "back point")
}

// --- circle: 12 points equidistant from the endpoint ---
{
  const m = markerPolygon("circle", 10, 10, 0, 4)
  assert.strictEqual(m.length, 12)
  for (const p of m) {
    const d = Math.hypot(p.x - 10, p.y - 10)
    assert.ok(Math.abs(d - 2) < 1e-9, "radius size/2")
  }
}

// --- guards ---
{
  assert.deepStrictEqual(markerPolygon("none", 0, 0, 0, 4), [], "none")
  assert.deepStrictEqual(markerPolygon("arrow", 0, 0, 0, 0), [], "zero size")
  assert.deepStrictEqual(markerPolygon("arrow", 0, 0, NaN, 4), [], "NaN angle")
}

console.log("path markers: arrow/diamond/circle geometry and guards verified.")
