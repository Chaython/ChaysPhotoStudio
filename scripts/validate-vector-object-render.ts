// Headless validation of vector-object appearance rendering in
// src/editor/engine/vector-object-render.ts — parity line 203 follow-through.
import assert from "node:assert/strict"
import { renderVectorObject } from "../src/editor/engine/vector-object-render"

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
const px = (buf: Uint8ClampedArray, w: number, x: number, y: number) => {
  const i = (y * w + x) * 4
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]
}

// --- fill only ---
{
  const buf = renderVectorObject(square, null, { fillColor: [255, 0, 0] }, 10, 10)
  assert.deepStrictEqual(px(buf, 10, 5, 5), [255, 0, 0, 255], "filled red")
  assert.deepStrictEqual(px(buf, 10, 5, 5).slice(0, 3), [255, 0, 0])
}

// --- stroke only ---
{
  const buf = renderVectorObject(null, [{ x: 0, y: 5 }, { x: 10, y: 5 }],
    { strokeColor: [0, 0, 0], strokeWidth: 2 }, 10, 10)
  assert.deepStrictEqual(px(buf, 10, 5, 5), [0, 0, 0, 255], "stroke on the line")
  assert.strictEqual(px(buf, 10, 5, 0)[3], 0, "above the line transparent")
}

// --- fill + stroke: stroke paints over fill ---
{
  const buf = renderVectorObject(square, [{ x: 0, y: 5 }, { x: 10, y: 5 }],
    { fillColor: [255, 0, 0], strokeColor: [0, 0, 0], strokeWidth: 2 }, 10, 10)
  assert.deepStrictEqual(px(buf, 10, 1, 1), [255, 0, 0, 255], "fill away from stroke")
  assert.deepStrictEqual(px(buf, 10, 5, 5), [0, 0, 0, 255], "stroke over fill")
}

// --- fill opacity ---
{
  const buf = renderVectorObject(square, null, { fillColor: [255, 0, 0], fillOpacity: 0.5 }, 10, 10)
  const [, , , a] = px(buf, 10, 5, 5)
  assert.ok(Math.abs(a - 127.5) <= 1, "half opacity alpha")
}

// --- guards ---
{
  assert.strictEqual(renderVectorObject(square, null, {}, 0, 10).length, 0, "non-positive width")
  const buf = renderVectorObject(null, null, { fillColor: [1, 2, 3] }, 4, 4)
  assert.strictEqual(buf[3], 0, "no geometry -> transparent")
}

console.log("vector object render: fill, stroke, stacking, opacity and guards verified.")
