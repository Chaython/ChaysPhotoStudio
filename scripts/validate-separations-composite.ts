// Headless validation of compositeCmykPlates in src/editor/engine/separations.ts
// — separations preview compositing (inverse of extractCmykPlates). Pure math.
import assert from "node:assert/strict"
import { extractCmykPlates, compositeCmykPlates } from "../src/editor/engine/separations"

function solid(w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r; buf[i * 4 + 1] = g; buf[i * 4 + 2] = b; buf[i * 4 + 3] = 255
  }
  return buf
}

// --- primaries, white and black round trip exactly ---
for (const [r, g, b] of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255], [0, 0, 0]]) {
  const src = solid(1, 1, r, g, b)
  const back = compositeCmykPlates(extractCmykPlates(src, 1), 1)
  assert.strictEqual(back[0], r, `r round trip ${r}`)
  assert.strictEqual(back[1], g, `g round trip ${g}`)
  assert.strictEqual(back[2], b, `b round trip ${b}`)
  assert.strictEqual(back[3], 255, "alpha is opaque")
}

// --- mid-tone round trips within display rounding tolerance ---
{
  const src = solid(2, 2, 128, 64, 192)
  const back = compositeCmykPlates(extractCmykPlates(src, 4), 4)
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(back[i * 4] - 128) <= 6, "mid-tone r within tolerance")
    assert.ok(Math.abs(back[i * 4 + 1] - 64) <= 6, "mid-tone g within tolerance")
    assert.ok(Math.abs(back[i * 4 + 2] - 192) <= 6, "mid-tone b within tolerance")
  }
}

// --- empty guard ---
{
  const empty = compositeCmykPlates({ c: new Uint8Array(0), m: new Uint8Array(0), y: new Uint8Array(0), k: new Uint8Array(0) }, 0)
  assert.strictEqual(empty.length, 0, "empty count yields empty buffer")
}

console.log("separations composite: exact primary/white/black round trip, mid-tone tolerance, opaque alpha and empty guard verified.")
