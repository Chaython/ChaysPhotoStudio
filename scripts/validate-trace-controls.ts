// Headless validation of palette-trace control resolution in
// src/editor/image-ops/trace-controls.ts — parity line 118 follow-through.
import assert from "node:assert/strict"
import { resolvePaletteTraceControls } from "../src/editor/image-ops/trace-controls"

// --- defaults ---
{
  const c = resolvePaletteTraceControls()
  assert.strictEqual(c.levels, 4)
  assert.strictEqual(c.maxColors, 16)
  assert.strictEqual(c.alphaThreshold, 8)
  assert.strictEqual(c.minArea, 0)
  assert.strictEqual(c.maxPaths, 0)
}

// --- clamping ---
{
  const c = resolvePaletteTraceControls({ levels: 100, maxColors: 1000, alphaThreshold: 300 })
  assert.strictEqual(c.levels, 16, "levels clamped to 16")
  assert.strictEqual(c.maxColors, 256, "maxColors clamped to 256")
  assert.strictEqual(c.alphaThreshold, 255, "alphaThreshold clamped to 255")
  const lo = resolvePaletteTraceControls({ levels: 1, maxColors: 0, alphaThreshold: -5 })
  assert.strictEqual(lo.levels, 2, "levels clamped to 2")
  assert.strictEqual(lo.maxColors, 1, "maxColors clamped to 1")
  assert.strictEqual(lo.alphaThreshold, 0, "alphaThreshold clamped to 0")
}

// --- rounding + invalid fallback ---
{
  const c = resolvePaletteTraceControls({ levels: 4.7, minArea: -3, maxPaths: NaN })
  assert.strictEqual(c.levels, 5, "levels rounded")
  assert.strictEqual(c.minArea, 0, "negative minArea floored to 0")
  assert.strictEqual(c.maxPaths, 0, "NaN maxPaths -> 0")
  const d = resolvePaletteTraceControls({ levels: undefined, maxColors: undefined })
  assert.strictEqual(d.levels, 4, "undefined levels -> default")
  assert.strictEqual(d.maxColors, 16, "undefined maxColors -> default")
}

// --- explicit valid passthrough ---
{
  const c = resolvePaletteTraceControls({ levels: 8, maxColors: 32, smoothness: 0.5 })
  assert.strictEqual(c.levels, 8)
  assert.strictEqual(c.maxColors, 32)
  assert.strictEqual(c.smoothness, 0.5)
}

console.log("trace controls: defaults, clamping, rounding, invalid fallback and passthrough verified.")
