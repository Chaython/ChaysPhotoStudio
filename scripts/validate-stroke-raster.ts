// Headless validation of stroke rasterization in
// src/editor/engine/stroke-raster.ts — parity line 200 follow-through.
import assert from "node:assert/strict"
import { renderStroke } from "../src/editor/engine/stroke-render"
import { rasterizeStrokeMask } from "../src/editor/engine/stroke-raster"

// --- straight stroke with round caps: band filled, caps reach past ends ---
{
  const stroke = renderStroke(
    [{ x: 2, y: 10, width: 4 }, { x: 10, y: 10, width: 4 }],
    { cap: "round", capSegments: 16 },
  )
  const mask = rasterizeStrokeMask(stroke, 20, 20)
  assert.strictEqual(mask[10 * 20 + 10], 255, "band interior filled")
  assert.strictEqual(mask[5 * 20 + 10], 0, "above the band empty")
  assert.strictEqual(mask[10 * 20 + 11], 255, "round cap reaches past the end")
  assert.strictEqual(mask[10 * 20 + 13], 0, "past the cap empty")
}

// --- butt caps stop at the endpoint ---
{
  const stroke = renderStroke(
    [{ x: 2, y: 10, width: 4 }, { x: 10, y: 10, width: 4 }],
    { cap: "butt" },
  )
  const mask = rasterizeStrokeMask(stroke, 20, 20)
  assert.strictEqual(mask[10 * 20 + 9], 255, "last interior pixel filled")
  assert.strictEqual(mask[10 * 20 + 10], 0, "butt stops at the endpoint")
}

// --- miter wedge fills the outer corner region ---
{
  const stroke = renderStroke(
    [{ x: 3, y: 3, width: 4 }, { x: 13, y: 3, width: 4 }, { x: 13, y: 13, width: 4 }],
    { cap: "butt" },
  )
  const mask = rasterizeStrokeMask(stroke, 20, 20)
  assert.strictEqual(mask[1 * 20 + 14], 255, "wedge fills the corner pixel")
  assert.strictEqual(mask[0], 0, "far corner empty")
}

// --- guards ---
{
  const stroke = renderStroke([{ x: 0, y: 0, width: 4 }], { cap: "round" })
  assert.strictEqual(rasterizeStrokeMask(stroke, 20, 20).every(v => v === 0), true, "empty stroke zero mask")
  assert.strictEqual(rasterizeStrokeMask(stroke, 0, 20).length, 0, "zero width empty")
}

console.log("stroke raster: band/cap fills, butt stop, wedge corner and guards verified.")
