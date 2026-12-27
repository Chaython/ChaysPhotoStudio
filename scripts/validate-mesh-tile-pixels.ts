// Headless validation of the pure mesh pixel tile renderer in
// src/editor/engine/mesh-tile-pixels.ts — parity row 198 follow-through.
import assert from "node:assert/strict"
import { renderMeshTilePixels } from "../src/editor/engine/mesh-tile-pixels"
import type { GradientMeshSpec } from "../src/editor/types"

function mesh(nodes: Array<{ u: number; v: number; color: string; opacity: number }>): GradientMeshSpec {
  return { rows: 2, columns: 2, nodes }
}

// --- solid-color mesh: every pixel carries the node colour at full alpha ---
{
  const m = mesh([{ u: 0, v: 0, color: "#ff0000", opacity: 100 }, { u: 1, v: 0, color: "#ff0000", opacity: 100 },
    { u: 0, v: 1, color: "#ff0000", opacity: 100 }, { u: 1, v: 1, color: "#ff0000", opacity: 100 }])
  const buf = renderMeshTilePixels(m, { x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 4, height: 4 })
  assert.ok(buf)
  assert.strictEqual(buf!.length, 64, "4x4 RGBA buffer")
  for (let i = 0; i < 16; i++) {
    assert.strictEqual(buf![i * 4], 255, `r at ${i}`)
    assert.strictEqual(buf![i * 4 + 1], 0, `g at ${i}`)
    assert.strictEqual(buf![i * 4 + 2], 0, `b at ${i}`)
    assert.strictEqual(buf![i * 4 + 3], 255, `alpha at ${i}`)
  }
}

// --- opacity scales alpha ---
{
  const m = mesh([{ u: 0, v: 0, color: "#00ff00", opacity: 50 }, { u: 1, v: 0, color: "#00ff00", opacity: 50 },
    { u: 0, v: 1, color: "#00ff00", opacity: 50 }, { u: 1, v: 1, color: "#00ff00", opacity: 50 }])
  const buf = renderMeshTilePixels(m, { x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 2, height: 2 })
  assert.ok(buf)
  assert.strictEqual(buf![3], 128, "half opacity -> 128 alpha")
}

// --- transparent mesh renders fully transparent ---
{
  const m = mesh([{ u: 0, v: 0, color: "#0000ff", opacity: 0 }, { u: 1, v: 0, color: "#0000ff", opacity: 0 },
    { u: 0, v: 1, color: "#0000ff", opacity: 0 }, { u: 1, v: 1, color: "#0000ff", opacity: 0 }])
  const buf = renderMeshTilePixels(m, { x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 2, height: 2 })
  assert.ok(buf)
  assert.strictEqual(buf![3], 0, "transparent alpha")
}

// --- guards ---
{
  const m = mesh([{ u: 0, v: 0, color: "#ff0000", opacity: 100 }, { u: 1, v: 0, color: "#ff0000", opacity: 100 },
    { u: 0, v: 1, color: "#ff0000", opacity: 100 }, { u: 1, v: 1, color: "#ff0000", opacity: 100 }])
  assert.strictEqual(renderMeshTilePixels(m, { x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 0, height: 4 }), null, "zero-width tile")
  assert.strictEqual(renderMeshTilePixels(m, { x: 0, y: 0, width: 0, height: 10 }, { x: 0, y: 0, width: 4, height: 4 }), null, "zero-width frame")
  assert.strictEqual(renderMeshTilePixels({ rows: 2, columns: 2, nodes: [] }, { x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 4, height: 4 }), null, "invalid mesh")
}

console.log("mesh tile pixels: solid/opacity/transparent rendering and guards verified.")
