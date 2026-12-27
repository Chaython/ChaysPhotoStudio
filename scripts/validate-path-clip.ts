// Headless validation of convex pathfinder clipping in
// src/editor/engine/path-clip.ts — parity line 196 follow-through.
import assert from "node:assert/strict"
import { clipPolygonToConvex, intersectConvexPolygons } from "../src/editor/engine/path-clip"

function area(poly: Array<{ x: number; y: number }>): number {
  let sum = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum / 2)
}

// --- overlapping squares: exact 5x5 intersection ---
{
  const a = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  const b = [{ x: 5, y: 5 }, { x: 15, y: 5 }, { x: 15, y: 15 }, { x: 5, y: 15 }]
  const out = intersectConvexPolygons(a, b)
  assert.ok(out)
  assert.strictEqual(area(out!), 25, "5x5 overlap area")
  assert.strictEqual(out!.length, 4, "quad result")
}

// --- disjoint squares: empty ---
{
  const a = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]
  const b = [{ x: 5, y: 5 }, { x: 7, y: 5 }, { x: 7, y: 7 }, { x: 5, y: 7 }]
  const out = intersectConvexPolygons(a, b)
  assert.ok(out)
  assert.strictEqual(out!.length, 0, "no overlap")
}

// --- contained square: inner survives ---
{
  const outer = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  const inner = [{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 4 }]
  const out = intersectConvexPolygons(inner, outer)
  assert.ok(out)
  assert.strictEqual(area(out!), 4, "inner area kept")
}

// --- orientation normalization: CW clip still works ---
{
  const a = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  const cw = [{ x: 5, y: 15 }, { x: 15, y: 15 }, { x: 15, y: 5 }, { x: 5, y: 5 }]
  const out = intersectConvexPolygons(a, cw)
  assert.ok(out)
  assert.strictEqual(area(out!), 25, "CW clip normalized")
}

// --- triangle clipped by square ---
{
  const tri = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  const out = clipPolygonToConvex(tri, sq)
  assert.ok(out)
  assert.strictEqual(out!.length, 3, "triangle inside square keeps 3 vertices")
  assert.strictEqual(area(out!), 50, "half-square triangle area")
}

// --- guards ---
{
  const sq = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
  assert.strictEqual(clipPolygonToConvex([{ x: 0, y: 0 }, { x: 1, y: 1 }], sq), null, "degenerate subject")
  assert.strictEqual(clipPolygonToConvex(sq, [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }, { x: 2, y: 2 }]), null, "non-convex clip")
  assert.strictEqual(clipPolygonToConvex(sq, [{ x: 0, y: 0 }, { x: Number.NaN, y: 0 }, { x: 1, y: 1 }]), null, "NaN clip")
}

console.log("path clip: overlap/disjoint/containment, orientation, triangle clip and guards verified.")
