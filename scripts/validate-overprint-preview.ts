// Headless validation of compositeOverprintPlates in
// src/editor/engine/overprint-preview.ts — separations overprint preview
// (parity row 206). Pure data; no canvas.
import assert from "node:assert/strict"
import { compositeOverprintPlates } from "../src/editor/engine/overprint-preview"

function plates(list: number[]): { c: Uint8Array; m: Uint8Array; y: Uint8Array; k: Uint8Array } {
  return list.map(v => new Uint8Array(list.length).fill(v)) as unknown as { c: Uint8Array; m: Uint8Array; y: Uint8Array; k: Uint8Array }
}

// --- overprint pixels sum per channel, capped at 255 ---
{
  const base = { c: new Uint8Array([0]), m: new Uint8Array([255]), y: new Uint8Array([255]), k: new Uint8Array([0]) }
  const over = { c: new Uint8Array([255]), m: new Uint8Array([255]), y: new Uint8Array([0]), k: new Uint8Array([0]) }
  const r = compositeOverprintPlates(base, over, 1, new Uint8Array([1]))
  assert.deepStrictEqual([r.c[0], r.m[0], r.y[0], r.k[0]], [255, 255, 255, 0], "overprint sums and caps")
}

// --- knockout pixels replace the base ---
{
  const base = { c: new Uint8Array([9]), m: new Uint8Array([9]), y: new Uint8Array([9]), k: new Uint8Array([9]) }
  const over = { c: new Uint8Array([200]), m: new Uint8Array([0]), y: new Uint8Array([50]), k: new Uint8Array([0]) }
  const r = compositeOverprintPlates(base, over, 1, new Uint8Array([0]))
  assert.deepStrictEqual([r.c[0], r.m[0], r.y[0], r.k[0]], [200, 0, 50, 0], "knockout replaces the base")
}

// --- mixed mask per pixel ---
{
  const base = { c: new Uint8Array([0, 0]), m: new Uint8Array([100, 100]), y: new Uint8Array([0, 0]), k: new Uint8Array([0, 0]) }
  const over = { c: new Uint8Array([50, 50]), m: new Uint8Array([50, 50]), y: new Uint8Array([0, 0]), k: new Uint8Array([0, 0]) }
  const r = compositeOverprintPlates(base, over, 2, new Uint8Array([1, 0]))
  assert.deepStrictEqual([r.c[0], r.m[0]], [50, 150], "pixel 0 sums")
  assert.deepStrictEqual([r.c[1], r.m[1]], [50, 50], "pixel 1 knocks out")
}

// --- omitted mask means every pixel overprints ---
{
  const base = { c: new Uint8Array([10]), m: new Uint8Array([0]), y: new Uint8Array([0]), k: new Uint8Array([0]) }
  const over = { c: new Uint8Array([20]), m: new Uint8Array([0]), y: new Uint8Array([0]), k: new Uint8Array([0]) }
  const r = compositeOverprintPlates(base, over, 1)
  assert.strictEqual(r.c[0], 30, "default mask overprints")
}

// --- mask beyond its length knocks out ---
{
  const base = { c: new Uint8Array([0, 0]), m: new Uint8Array([0, 0]), y: new Uint8Array([0, 0]), k: new Uint8Array([0, 0]) }
  const over = { c: new Uint8Array([7, 7]), m: new Uint8Array([0, 0]), y: new Uint8Array([0, 0]), k: new Uint8Array([0, 0]) }
  const r = compositeOverprintPlates(base, over, 2, new Uint8Array([1]))
  assert.deepStrictEqual([r.c[0], r.c[1]], [7, 7], "pixel 0 overprints, pixel 1 (no mask) knocks out")
}

// --- empty guard ---
{
  const empty = { c: new Uint8Array(0), m: new Uint8Array(0), y: new Uint8Array(0), k: new Uint8Array(0) }
  const r = compositeOverprintPlates(empty, empty, 0)
  assert.strictEqual(r.c.length, 0, "empty count yields empty plates")
}

console.log("overprint preview: sum-cap, knockout replace, mixed mask, default mask, short mask and empty guard verified.")
