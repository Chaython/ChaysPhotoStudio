// Headless validation of curved mesh cell control grids in
// src/editor/engine/mesh-curved-cells.ts — parity line 198 follow-through.
import assert from "node:assert/strict"
import { meshCellControlGrid, sampleMeshCell } from "../src/editor/engine/mesh-curved-cells"
import type { GradientMeshSpec } from "../src/editor/types"

// Build a mesh from rectangular (u, v) position functions.
function gridMesh(rows: number, columns: number, uOf: (r: number, c: number) => number, vOf: (r: number, c: number) => number): GradientMeshSpec {
  const nodes: GradientMeshSpec["nodes"] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    nodes.push({ u: uOf(r, c), v: vOf(r, c), color: "#000000", opacity: 1 })
  }
  return { rows, columns, nodes }
}

// --- 2x2 mesh: clamped neighbours give a bilinear-equivalent grid ---
{
  const m = gridMesh(2, 2, (r, c) => c, (r) => r)
  const grid = meshCellControlGrid(m, 0, 0)
  assert.ok(grid)
  assert.deepStrictEqual(grid![0][0], { x: 0, y: 0 }, "corner N00")
  assert.deepStrictEqual(grid![0][3], { x: 1, y: 0 }, "corner N01")
  assert.deepStrictEqual(grid![3][0], { x: 0, y: 1 }, "corner N10")
  assert.deepStrictEqual(grid![3][3], { x: 1, y: 1 }, "corner N11")
  const center = sampleMeshCell(m, 0, 0, 0.5, 0.5)
  assert.ok(center)
  assert.ok(Math.abs(center.x - 0.5) < 1e-9 && Math.abs(center.y - 0.5) < 1e-9, "bilinear center")
}

// --- corner identity on a 3x3 mesh ---
{
  const m = gridMesh(3, 3, (r, c) => c / 2, (r) => r / 2)
  for (const [u, v, expectU, expectV] of [[0, 0, 0, 0], [1, 0, 0.5, 0], [0, 1, 0, 0.5], [1, 1, 0.5, 0.5]] as const) {
    const p = sampleMeshCell(m, 0, 0, u, v)
    assert.ok(p)
    assert.ok(Math.abs(p.x - expectU) < 1e-9 && Math.abs(p.y - expectV) < 1e-9, `corner (${u},${v})`)
  }
}

// --- curved cell bows when a neighbour is pulled ---
{
  const curved = gridMesh(3, 3, (r, c) => c / 2, (r, c) => r / 2 + (r === 0 && c === 1 ? 0.25 : 0))
  const flat = gridMesh(3, 3, (r, c) => c / 2, (r) => r / 2)
  const bow = sampleMeshCell(curved, 0, 0, 0.5, 0)
  const straight = sampleMeshCell(flat, 0, 0, 0.5, 0)
  assert.ok(bow && straight)
  assert.ok(bow.y > straight.y + 0.01, "curved edge bows above the straight one")
}

// --- guards ---
{
  const m = gridMesh(3, 3, (r, c) => c, (r) => r)
  assert.strictEqual(meshCellControlGrid(m, 2, 0), null, "row out of cell range")
  assert.strictEqual(meshCellControlGrid(m, 0, 3), null, "column out of cell range")
  assert.strictEqual(meshCellControlGrid(m, -1, 0), null, "negative row")
  const bad = gridMesh(3, 3, (r, c) => c, (r) => r)
  bad.nodes.pop()
  assert.strictEqual(meshCellControlGrid(bad, 0, 0), null, "node count mismatch")
  assert.ok(sampleMeshCell(m, 0, 0, 0.5, 0.5), "valid cell samples")
}

console.log("mesh curved cells: corner identity, bilinear 2x2, curved bow and guards verified.")
