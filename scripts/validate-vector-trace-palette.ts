// Headless validation of palette raster tracing in
// src/editor/image-ops/vector-trace-palette.ts — parity row 102 follow-through.
import assert from "node:assert/strict"
import { traceRasterToPalette } from "../src/editor/image-ops/vector-trace-palette"

function image(w: number, h: number, fill: (x: number, y: number) => [number, number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a] = fill(x, y)
    const i = (y * w + x) * 4
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a
  }
  return { width: w, height: h, data }
}

// --- two-colour image: blue field with a red square ---
{
  const img = image(8, 8, (x, y) => (x >= 2 && x <= 5 && y >= 2 && y <= 5) ? [255, 0, 0, 255] : [0, 0, 255, 255])
  const res = traceRasterToPalette(img)
  assert.strictEqual(res.palette.length, 2, "two palette entries")
  assert.strictEqual(res.palette[0].count, 48, "blue field most frequent")
  assert.deepStrictEqual(res.palette[0].color, [32, 32, 224], "blue bin centre")
  assert.strictEqual(res.palette[0].paths.length, 2, "field outer contour plus square hole")
  assert.strictEqual(res.palette[0].paths.filter(p => p.isHole).length, 1, "exactly one hole")
  assert.strictEqual(res.palette[1].count, 16, "red square count")
  assert.deepStrictEqual(res.palette[1].color, [224, 32, 32], "red bin centre")
  assert.strictEqual(res.palette[1].paths.length, 1, "square traced once")
  assert.strictEqual(res.palette[1].paths[0].isHole, false, "square is not a hole")
  assert.ok(Math.abs(res.palette[1].paths[0].area) >= 8, "square area retained")
}

// --- levels cap the palette ---
{
  const img = image(6, 6, (x, y) => {
    if (x < 2 && y < 2) return [255, 0, 0, 255]
    if (x >= 4 && y < 2) return [0, 255, 0, 255]
    if (x < 2 && y >= 4) return [0, 0, 255, 255]
    return [255, 255, 255, 255]
  })
  const res = traceRasterToPalette(img, { levels: 2 })
  assert.strictEqual(res.palette.length, 4, "levels=2 caps distinct bins")
}

// --- maxColors keeps the most frequent ---
{
  const img = image(8, 8, (x, y) => {
    if (x < 4) return [255, 0, 0, 255]
    if (y < 4) return [0, 255, 0, 255]
    if (x >= 4 && y >= 4 && x < 6 && y < 6) return [0, 0, 255, 255]
    return [255, 255, 0, 255]
  })
  const res = traceRasterToPalette(img, { maxColors: 2 })
  assert.strictEqual(res.palette.length, 2, "maxColors caps entries")
  assert.ok(res.palette[0].count >= res.palette[1].count, "frequency order")
}

// --- transparent pixels are excluded ---
{
  const img = image(8, 8, (x, y) => (x < 4) ? [0, 0, 255, 0] : (x >= 4 && x <= 7 && y >= 2 && y <= 5) ? [255, 0, 0, 255] : [0, 0, 255, 255])
  const res = traceRasterToPalette(img)
  const total = res.palette.reduce((sum, e) => sum + e.count, 0)
  assert.strictEqual(total, 32, "only opaque pixels counted")
}

// --- fully transparent image yields no entries ---
{
  const img = image(4, 4, () => [0, 0, 0, 0])
  const res = traceRasterToPalette(img)
  assert.strictEqual(res.palette.length, 0, "no opaque pixels")
}

// --- guards ---
{
  assert.throws(() => traceRasterToPalette({ width: 0, height: 4, data: new Uint8ClampedArray(16) }), /non-empty/)
  assert.throws(() => traceRasterToPalette({ width: 4, height: 4, data: new Uint8ClampedArray(15) }), /length/)
}

// --- determinism ---
{
  const img = image(8, 8, (x, y) => (x >= 2 && x <= 5 && y >= 2 && y <= 5) ? [255, 0, 0, 255] : [0, 0, 255, 255])
  assert.deepStrictEqual(traceRasterToPalette(img), traceRasterToPalette(img), "deterministic output")
}

console.log("palette trace: per-colour regions, caps, transparency, guards and determinism verified.")
