// Headless validation of Bézier segment clipping in
// src/editor/engine/bezier-clip.ts — parity line 196 follow-through.
import assert from "node:assert/strict"
import { clipBezierSegmentToConvex, type BezierSegment } from "../src/editor/engine/bezier-clip"

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]

function straight(x0: number, x1: number, y = 0): BezierSegment {
  return { p0: { x: x0, y }, p1: { x: x0 + (x1 - x0) / 3, y }, p2: { x: x0 + 2 * (x1 - x0) / 3, y }, p3: { x: x1, y } }
}

// --- fully inside: segment preserved ---
{
  const out = clipBezierSegmentToConvex(straight(0, 10), square)
  assert.ok(out)
  assert.strictEqual(out!.length, 1, "inside segment kept once")
  assert.ok(Math.abs(out![0].p0.x) < 1e-9 && Math.abs(out![0].p3.x - 10) < 1e-9, "endpoints preserved")
}

// --- crossing both vertical edges: middle run kept ---
{
  const out = clipBezierSegmentToConvex(straight(-5, 15), square)
  assert.ok(out)
  assert.strictEqual(out!.length, 1, "one inside run")
  assert.ok(Math.abs(out![0].p0.x) < 1e-6, "run starts at x=0")
  assert.ok(Math.abs(out![0].p3.x - 10) < 1e-6, "run ends at x=10")
  assert.ok(Math.abs(out![0].p1.x - 10 / 3) < 0.01, "linear control points preserved")
}

// --- fully outside: nothing kept ---
{
  const out = clipBezierSegmentToConvex(straight(20, 30), square)
  assert.ok(out)
  assert.strictEqual(out!.length, 0, "outside segment dropped")
}

// --- partial crossing: run from the edge to the end ---
{
  const out = clipBezierSegmentToConvex(straight(-5, 5), square)
  assert.ok(out)
  assert.strictEqual(out!.length, 1, "one inside run")
  assert.ok(Math.abs(out![0].p0.x) < 1e-6 && Math.abs(out![0].p3.x - 5) < 1e-6, "run spans edge to end")
}

// --- curved bow: all kept points inside the square ---
{
  const bow: BezierSegment = { p0: { x: -5, y: 5 }, p1: { x: 2, y: 9 }, p2: { x: 8, y: 1 }, p3: { x: 15, y: 5 } }
  const out = clipBezierSegmentToConvex(bow, square)
  assert.ok(out)
  assert.ok(out!.length >= 1, "bow has an inside run")
  for (const seg of out!) {
    for (let i = 0; i <= 16; i++) {
      const t = i / 16
      const mt = 1 - t
      const x = mt ** 3 * seg.p0.x + 3 * mt ** 2 * t * seg.p1.x + 3 * mt * t ** 2 * seg.p2.x + t ** 3 * seg.p3.x
      const y = mt ** 3 * seg.p0.y + 3 * mt ** 2 * t * seg.p1.y + 3 * mt * t ** 2 * seg.p2.y + t ** 3 * seg.p3.y
      assert.ok(x >= -1e-6 && x <= 10 + 1e-6, `x inside at t=${t}`)
      assert.ok(y >= -1e-6 && y <= 10 + 1e-6, `y inside at t=${t}`)
    }
  }
}

// --- guards ---
{
  const seg = straight(0, 10)
  assert.strictEqual(clipBezierSegmentToConvex(seg, [{ x: 0, y: 0 }, { x: 1, y: 1 }]), null, "fewer than 3 clip points")
  assert.strictEqual(clipBezierSegmentToConvex(seg, [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }, { x: 2, y: 2 }]), null, "non-convex clip")
  assert.strictEqual(clipBezierSegmentToConvex(seg, [{ x: 0, y: 0 }, { x: Number.NaN, y: 0 }, { x: 1, y: 1 }]), null, "NaN clip")
}

console.log("bezier clip: inside/crossing/outside runs, curved bow and guards verified.")
