// Headless validation of curved mesh cell colour sampling in
// src/editor/engine/mesh-cell-color.ts — parity line 198 follow-through.
import assert from "node:assert/strict"
import { sampleMeshCellColor, sampleCurvedMeshCell } from "../src/editor/engine/mesh-cell-color"
import type { GradientMeshSpec } from "../src/editor/types"

function coloredMesh(): GradientMeshSpec {
  const colors = ["#ff0000", "#00ff00", "#0000ff", "#ffffff"]
  const nodes: GradientMeshSpec["nodes"] = []
  for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
    nodes.push({ u: c / 2, v: r / 2, color: colors[r * 2 + c], opacity: 100 })
  }
  return { rows: 2, columns: 2, nodes }
}

// --- corners reproduce their node colour and opacity exactly ---
{
  const m = coloredMesh()
  for (const [u, v, expect] of [[0, 0, [255, 0, 0]], [1, 0, [0, 255, 0]], [0, 1, [0, 0, 255]], [1, 1, [255, 255, 255]]] as const) {
    const s = sampleMeshCellColor(m, 0, 0, u, v)
    assert.ok(s)
    assert.deepStrictEqual(s!.color, expect, `corner (${u},${v}) colour`)
    assert.strictEqual(s!.opacity, 100, `corner (${u},${v}) opacity`)
  }
}

// --- diagonal split: centre blends N01 and N10 evenly ---
{
  const s = sampleMeshCellColor(coloredMesh(), 0, 0, 0.5, 0.5)
  assert.ok(s)
  assert.deepStrictEqual(s!.color, [0, 128, 128], "green/blue 50-50 mix")
  const below = sampleMeshCellColor(coloredMesh(), 0, 0, 0.4, 0.4)
  assert.ok(below)
  assert.deepStrictEqual(below!.color, [51, 102, 102], "red 20 / green 40 / blue 40 mix")
}

// --- transparency: all-zero-opacity cell samples transparent ---
{
  const m = coloredMesh()
  for (const n of m.nodes) n.opacity = 0
  const s = sampleMeshCellColor(m, 0, 0, 0.5, 0.5)
  assert.ok(s)
  assert.strictEqual(s!.opacity, 0, "transparent cell")
  assert.deepStrictEqual(s!.color, [0, 0, 0], "transparent colour guard")
}

// --- full sample pairs position with colour ---
{
  const s = sampleCurvedMeshCell(coloredMesh(), 0, 0, 0.5, 0.5)
  assert.ok(s)
  assert.deepStrictEqual(s!.color, [0, 128, 128], "paired colour")
  assert.ok(s!.position && Number.isFinite(s!.position.x) && Number.isFinite(s!.position.y), "paired position")
}

// --- guards ---
{
  const m = coloredMesh()
  assert.strictEqual(sampleMeshCellColor(m, 1, 0, 0.5, 0.5), null, "row out of cell range")
  assert.strictEqual(sampleMeshCellColor(m, 0, 0, Number.NaN, 0.5), null, "non-finite u")
  assert.strictEqual(sampleCurvedMeshCell(m, 5, 0, 0.5, 0.5), null, "invalid cell null sample")
}

console.log("mesh cell colour: corner identity, diagonal split, transparency guard and pairing verified.")
