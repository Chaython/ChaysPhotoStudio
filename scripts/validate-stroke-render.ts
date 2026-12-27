// Headless validation of full stroke rendering in
// src/editor/engine/stroke-render.ts — parity line 200 follow-through.
import assert from "node:assert/strict"
import { renderStroke, renderStrokeFromProfile } from "../src/editor/engine/stroke-render"

function wedgeArea(poly: Array<{ x: number; y: number }>): number {
  let s = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    s += a.x * b.y - b.x * a.y
  }
  return Math.abs(s) / 2
}

// --- straight stroke, round caps: outline + two cap fans, bounds extend past ends ---
{
  const pts = [{ x: 0, y: 0, width: 4 }, { x: 10, y: 0, width: 4 }]
  const r = renderStroke(pts, { cap: "round", capSegments: 8 })
  assert.strictEqual(r.polygons.length, 3, "outline + two round caps")
  assert.ok(r.bounds)
  assert.ok(r.bounds!.x < 0 && r.bounds!.x + r.bounds!.w > 10, "caps extend past endpoints")
}

// --- butt caps add nothing ---
{
  const pts = [{ x: 0, y: 0, width: 4 }, { x: 10, y: 0, width: 4 }]
  const r = renderStroke(pts, { cap: "butt" })
  assert.strictEqual(r.polygons.length, 1, "outline only")
}

// --- miter wedge fills the outer corner of an L ---
{
  const pts = [{ x: 0, y: 0, width: 4 }, { x: 10, y: 0, width: 4 }, { x: 10, y: 10, width: 4 }]
  const r = renderStroke(pts, { cap: "butt" })
  assert.strictEqual(r.polygons.length, 3, "outline + two side wedges")
  for (const wedge of [r.polygons[1], r.polygons[2]]) {
    assert.strictEqual(wedge.length, 3, "wedge triangle")
    assert.ok(wedgeArea(wedge) > 0, "wedge has area (not degenerate)")
  }
  assert.ok(r.polygons.some(poly => poly.some(p => p.x > 11)), "wedge reaches the outer corner")
}

// --- reversal contributes no wedge ---
{
  const pts = [{ x: 0, y: 0, width: 4 }, { x: 10, y: 0, width: 4 }, { x: 0, y: 0, width: 4 }]
  const r = renderStroke(pts, { cap: "butt" })
  assert.strictEqual(r.polygons.length, 1, "reversal has no miter direction")
}

// --- width profile sampling drives widths ---
{
  const r = renderStrokeFromProfile(
    [{ x: 0, y: 0, t: 0 }, { x: 10, y: 0, t: 1 }],
    [{ t: 0, width: 2 }, { t: 1, width: 10 }],
    { cap: "butt" },
  )
  assert.strictEqual(r.polygons.length, 1, "profile stroke outline")
  assert.ok(r.bounds)
  assert.ok(r.bounds!.h >= 10, "wide end sets the bounds height")
}

// --- guards ---
{
  const r = renderStroke([{ x: 0, y: 0, width: 4 }], { cap: "round" })
  assert.strictEqual(r.polygons.length, 0, "single point renders nothing")
  assert.strictEqual(r.bounds, null, "no bounds without polygons")
}

console.log("stroke render: caps, miter wedges, reversal guard, profile widths and bounds verified.")
