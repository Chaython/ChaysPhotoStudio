// Headless validation of gradient-mesh node editing in
// src/editor/engine/mesh-node-edit.ts — parity line 198 follow-through.
import assert from "node:assert/strict"
import { moveGradientMeshNode, setGradientMeshNodeColor } from "../src/editor/engine/mesh-node-edit"
import type { GradientMeshSpec } from "../src/editor/types"

const mesh: GradientMeshSpec = {
  rows: 2, columns: 2,
  nodes: [
    { u: 0, v: 0, color: "#ff0000", opacity: 100 },
    { u: 1, v: 0, color: "#00ff00", opacity: 100 },
    { u: 0, v: 1, color: "#0000ff", opacity: 100 },
    { u: 1, v: 1, color: "#ffff00", opacity: 100 },
  ],
}

// --- move node ---
{
  const d = moveGradientMeshNode(mesh, 0, 0.5, 0.25)!
  assert.strictEqual(d.nodes[0].u, 0.5)
  assert.strictEqual(d.nodes[0].v, 0.25)
  assert.strictEqual(d.nodes[1].u, 1, "other node untouched")
  const clamped = moveGradientMeshNode(mesh, 0, 2, -1)!
  assert.strictEqual(clamped.nodes[0].u, 1, "u clamped to 1")
  assert.strictEqual(clamped.nodes[0].v, 0, "v clamped to 0")
  assert.strictEqual(moveGradientMeshNode(mesh, 9, 0, 0), null, "bad index")
  assert.strictEqual(moveGradientMeshNode(mesh, 0, NaN, 0), null, "NaN coord")
}

// --- set colour/opacity ---
{
  const d = setGradientMeshNodeColor(mesh, 1, "#ABCDEF", 150)!
  assert.strictEqual(d.nodes[1].color, "#abcdef", "lowercased")
  assert.strictEqual(d.nodes[1].opacity, 100, "opacity clamped to 100")
  const lo = setGradientMeshNodeColor(mesh, 1, "#123456", -10)!
  assert.strictEqual(lo.nodes[1].opacity, 0, "opacity clamped to 0")
  assert.strictEqual(setGradientMeshNodeColor(mesh, 1, "#xyz", 50), null, "bad colour")
  assert.strictEqual(setGradientMeshNodeColor(mesh, 1, "#123456", NaN), null, "NaN opacity")
}

// --- source never mutated ---
{
  const before = JSON.stringify(mesh)
  moveGradientMeshNode(mesh, 0, 0.5, 0.5); setGradientMeshNodeColor(mesh, 1, "#000000", 50)
  assert.strictEqual(JSON.stringify(mesh), before, "source unchanged")
}

console.log("mesh node edit: move/clamp, colour/opacity edit and guards verified.")
