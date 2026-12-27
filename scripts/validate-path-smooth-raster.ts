// Headless validation of editable-path smoothing rasterization in
// src/editor/engine/path-smooth-raster.ts — parity line 182 follow-through.
import assert from "node:assert/strict"
import { rasterizeSmoothedPath } from "../src/editor/engine/path-smooth-raster"
import type { PathAnchor } from "../src/editor/types"

function anchor(x: number, y: number): PathAnchor {
  return { x, y, inX: 0, inY: 0, outX: 0, outY: 0, pair: false } as PathAnchor
}

const square = [anchor(2, 2), anchor(8, 2), anchor(8, 8), anchor(2, 8)]

// --- plain rasterization: square filled, outside empty ---
{
  const mask = rasterizeSmoothedPath(square, 10, 10)
  assert.strictEqual(mask.length, 100, "10x10 mask")
  assert.strictEqual(mask[5 * 10 + 5], 255, "center filled")
  assert.strictEqual(mask[0], 0, "corner outside")
}

// --- smoothing cuts corners (filled-area reduction) ---
{
  const plain = rasterizeSmoothedPath(square, 10, 10)
  const smooth = rasterizeSmoothedPath(square, 10, 10, { smoothIterations: 1, segments: 1 })
  const sum = (m: Uint8ClampedArray) => Array.from(m).reduce((a, b) => a + b, 0)
  assert.ok(sum(smooth) < sum(plain), "corner cuts reduce filled area")
  assert.strictEqual(smooth[5 * 10 + 5], 255, "center stays filled")
}

// --- feather softens edges ---
{
  const feathered = rasterizeSmoothedPath(square, 10, 10, { featherRadius: 2 })
  const intermediate = Array.from(feathered).filter(v => v > 0 && v < 255).length
  assert.ok(intermediate > 0, "feather produces intermediate alpha")
  assert.ok(feathered[5 * 10 + 5] > 0, "center stays partially opaque")
}

// --- guards ---
{
  const empty = rasterizeSmoothedPath([], 10, 10)
  assert.strictEqual(empty.length, 100)
  assert.ok(empty.every(v => v === 0), "no anchors -> zero mask")
  assert.strictEqual(rasterizeSmoothedPath(square, 0, 10).length, 0, "zero width -> empty buffer")
  const nan = rasterizeSmoothedPath([anchor(Number.NaN, 0), anchor(1, 0), anchor(1, 1)], 4, 4)
  assert.ok(nan.every(v => v === 0), "NaN anchor -> zero mask")
}

console.log("path smooth raster: fill, corner cut, feather and guards verified.")
