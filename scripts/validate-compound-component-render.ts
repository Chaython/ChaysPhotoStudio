// Headless validation of per-component appearance rendering in
// src/editor/engine/compound-component-render.ts — parity line 118 follow-through.
import assert from "node:assert/strict"
import { renderCompoundComponents } from "../src/editor/engine/compound-component-render"

const full = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]
const px = (buf: Uint8ClampedArray, w: number, x: number, y: number) => {
  const i = (y * w + x) * 4
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]
}
const near = (actual: number, expected: number, tol = 1) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${actual} ~= ${expected}`)

// --- draw order: second opaque component wins ---
{
  const buf = renderCompoundComponents([
    { points: full, color: [255, 0, 0], opacity: 1 },
    { points: full, color: [0, 0, 255], opacity: 1 },
  ], 2, 2)
  assert.deepStrictEqual(px(buf, 2, 0, 0), [0, 0, 255, 255], "blue on top")
}

// --- opacity over transparent ---
{
  const buf = renderCompoundComponents([{ points: full, color: [255, 0, 0], opacity: 0.5 }], 2, 2)
  const [r, g, b, a] = px(buf, 2, 1, 1)
  assert.strictEqual(r, 255, "red channel")
  assert.strictEqual(g, 0)
  assert.strictEqual(b, 0)
  near(a, 127.5, 1)
}

// --- semi-transparent top over opaque bottom blends ---
{
  const buf = renderCompoundComponents([
    { points: full, color: [255, 0, 0], opacity: 1 },
    { points: full, color: [0, 0, 255], opacity: 0.5 },
  ], 2, 2)
  const [r, g, b, a] = px(buf, 2, 0, 0)
  near(r, 127.5, 1)
  assert.strictEqual(g, 0)
  near(b, 127.5, 1)
  assert.strictEqual(a, 255, "opaque result")
}

// --- guards ---
{
  assert.strictEqual(renderCompoundComponents([full as never], 0, 2).length, 0, "non-positive width")
  const buf = renderCompoundComponents([{ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], color: [1, 2, 3] }], 2, 2)
  assert.strictEqual(buf[3], 0, "degenerate component skipped")
}

console.log("component render: order, opacity, blend and guards verified.")
