// Headless validation of sampleCubicPatch in src/editor/engine/bezier-patch.ts
// — curved patch interpolation (parity line 198). Pure math; no canvas.
import assert from "node:assert/strict"
import { sampleCubicPatch, type PatchPoint } from "../src/editor/engine/bezier-patch"

function pt(x: number, y: number): PatchPoint { return { x, y } }

// --- identity grid: corners exact, center bilinear ---
{
  const grid = [0, 1, 2, 3].map(y => [0, 1, 2, 3].map(x => pt(x, y)))
  assert.deepStrictEqual(sampleCubicPatch(grid, 0, 0), pt(0, 0), "corner (0,0)")
  assert.deepStrictEqual(sampleCubicPatch(grid, 1, 1), pt(3, 3), "corner (1,1)")
  assert.deepStrictEqual(sampleCubicPatch(grid, 0, 1), pt(0, 3), "corner (u=0,v=1)")
  assert.deepStrictEqual(sampleCubicPatch(grid, 1, 0), pt(3, 0), "corner (u=1,v=0)")
  const mid = sampleCubicPatch(grid, 0.5, 0.5)
  assert.ok(Math.abs(mid.x - 1.5) < 1e-9 && Math.abs(mid.y - 1.5) < 1e-9, "center is bilinear")
}

// --- constant grid: every sample is the constant ---
{
  const grid = [0, 1, 2, 3].map(() => [0, 1, 2, 3].map(() => pt(5, 7)))
  const c = sampleCubicPatch(grid, 0.3, 0.8)
  assert.ok(Math.abs(c.x - 5) < 1e-9 && Math.abs(c.y - 7) < 1e-9, "constant patch")
}

// --- curved row bends away from the chord ---
{
  // row 0: (0,0) (1,3) (2,3) (3,0) — a parabola-like arc above the chord
  const grid = [
    [pt(0, 0), pt(1, 3), pt(2, 3), pt(3, 0)],
    [pt(0, 0), pt(1, 3), pt(2, 3), pt(3, 0)],
    [pt(0, 0), pt(1, 3), pt(2, 3), pt(3, 0)],
    [pt(0, 0), pt(1, 3), pt(2, 3), pt(3, 0)],
  ]
  const mid = sampleCubicPatch(grid, 0.5, 0)
  assert.ok(Math.abs(mid.x - 1.5) < 1e-9, "curved x stays linear")
  assert.ok(Math.abs(mid.y - 2.25) < 1e-9, "curved y bends to 9t(1-t) = 2.25")
}

// --- clamping keeps samples inside the patch ---
{
  const grid = [0, 1, 2, 3].map(y => [0, 1, 2, 3].map(x => pt(x, y)))
  assert.deepStrictEqual(sampleCubicPatch(grid, -1, 0), pt(0, 0), "u clamped low")
  assert.deepStrictEqual(sampleCubicPatch(grid, 2, 1.5), pt(3, 3), "u/v clamped high")
}

console.log("bezier patch: corner identity, bilinear center, constant grid, curved bend and clamping verified.")
