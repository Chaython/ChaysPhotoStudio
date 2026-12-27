// Headless validation of compound-path rasterization in
// src/editor/engine/compound-path-raster.ts — parity line 118 follow-through.
import assert from "node:assert/strict"
import { rasterizeCompoundPath } from "../src/editor/engine/compound-path-raster"

const outer = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }]
const hole = [{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 3 }, { x: 1, y: 3 }]
const at = (m: Uint8ClampedArray, w: number, x: number, y: number) => m[y * w + x]
const sum = (m: Uint8ClampedArray) => Array.from(m).reduce((a, b) => a + b, 0)

// --- ring: outer filled, inner hole empty ---
{
  const m = rasterizeCompoundPath([outer, hole], 4, 4)
  assert.strictEqual(at(m, 4, 2, 2), 0, "hole centre empty")
  assert.strictEqual(at(m, 4, 0, 0), 255, "ring corner filled")
  assert.strictEqual(at(m, 4, 3, 3), 255, "ring corner filled")
  // outer 4x4 = 16 px, hole 2x2 = 4 px -> ring 12 px
  assert.strictEqual(sum(m) / 255, 12, "ring area 12")
}

// --- single sub-path equals the plain polygon mask ---
{
  const m = rasterizeCompoundPath([outer], 4, 4)
  assert.strictEqual(sum(m) / 255, 16, "full square")
  assert.strictEqual(at(m, 4, 2, 2), 255)
}

// --- two disjoint squares union (no overlap) ---
{
  const far = [{ x: 4, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 4 }, { x: 4, y: 4 }]
  const m = rasterizeCompoundPath([outer, far], 8, 4)
  assert.strictEqual(at(m, 8, 0, 0), 255)
  assert.strictEqual(at(m, 8, 4, 0), 255)
  assert.strictEqual(at(m, 8, 2, 2), 255)
}

// --- guards ---
{
  assert.strictEqual(rasterizeCompoundPath([outer], 0, 4).length, 0, "non-positive width")
  assert.strictEqual(rasterizeCompoundPath([], 4, 4).length, 16, "empty compound -> zero mask")
  assert.strictEqual(sum(rasterizeCompoundPath([], 4, 4)), 0)
}

console.log("compound path raster: ring hole, single, union and guards verified.")
