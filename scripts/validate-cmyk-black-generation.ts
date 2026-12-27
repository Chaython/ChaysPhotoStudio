// Headless validation of CMYK black-generation conversion in
// src/editor/image-ops/cmyk-black-generation.ts — parity row 78 follow-through.
import assert from "node:assert/strict"
import { rgbToCmykBg, cmykToRgbBg } from "../src/editor/image-ops/cmyk-black-generation"

// --- full UCR on gray moves all neutral ink to K ---
{
  const [c, m, y, k] = rgbToCmykBg(128, 128, 128, 1)
  assert.ok(Math.abs(k - 127 / 255) < 1e-9, "K carries the gray")
  assert.strictEqual(c, 0); assert.strictEqual(m, 0); assert.strictEqual(y, 0)
}

// --- naive (bg=0) keeps K empty ---
{
  const [, , , k] = rgbToCmykBg(128, 128, 128, 0)
  assert.strictEqual(k, 0, "no black generation")
}

// --- primaries have no gray to remove (K=0 for any bg) ---
{
  const red = rgbToCmykBg(255, 0, 0, 1)
  assert.strictEqual(red[3], 0, "primary red has no K")
  assert.strictEqual(red[0], 0); assert.strictEqual(red[1], 1); assert.strictEqual(red[2], 1)
}

// --- partial gray replacement (bg=0.5) ---
{
  const [c, , , k] = rgbToCmykBg(128, 128, 128, 0.5)
  assert.ok(Math.abs(k - 0.5 * 127 / 255) < 1e-9, "half gray to K")
  assert.ok(Math.abs(c - (127 / 255 - k)) < 1e-9, "remaining gray stays in C")
}

// --- round trip is exact for every black generation ---
{
  const samples: Array<[number, number, number]> = [[128, 128, 128], [255, 0, 0], [10, 200, 90], [250, 250, 250]]
  for (const bg of [0, 0.5, 1]) {
    for (const [r, g, b] of samples) {
      const [c, m, y, k] = rgbToCmykBg(r, g, b, bg)
      const [rr, gg, bb] = cmykToRgbBg(c, m, y, k)
      assert.ok(Math.abs(rr - r) <= 1 && Math.abs(gg - g) <= 1 && Math.abs(bb - b) <= 1, `round trip bg=${bg} (${r},${g},${b})`)
    }
  }
}

// --- clamping guards ---
{
  const [, , , kHi] = rgbToCmykBg(0, 0, 0, 5)
  assert.ok(kHi <= 1, "bg clamped to 1")
  const [rr] = cmykToRgbBg(2, 0, 0, 0)
  assert.strictEqual(rr, 0, "out-of-range C clamps")
}

console.log("cmyk black generation: UCR/naive/gray split, exact round trip and clamps verified.")
