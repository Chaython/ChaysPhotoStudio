// Headless validation of trace corner controls in
// src/editor/image-ops/trace-corner-controls.ts — parity row 102 follow-through.
import assert from "node:assert/strict"
import { classifyCornerControls } from "../src/editor/image-ops/trace-corner-controls"

// --- closed square: every vertex is a 90-degree corner ---
{
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  const controls = classifyCornerControls(sq, 80, true)
  assert.ok(controls)
  assert.strictEqual(controls!.length, 4)
  for (const c of controls!) {
    assert.ok(c.isCorner, `corner at ${c.index}`)
    assert.ok(Math.abs(c.turnDegrees - 90) < 1e-9, `90-degree turn at ${c.index}`)
  }
}

// --- straight line: no corners, zero turns ---
{
  const line = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 15, y: 0 }]
  const controls = classifyCornerControls(line, 80, false)
  assert.ok(controls)
  assert.ok(controls!.every(c => !c.isCorner), "no corners on a straight run")
  assert.strictEqual(controls![1].turnDegrees, 0)
  assert.strictEqual(controls![2].turnDegrees, 0)
}

// --- open path with one bend: only the middle vertex is a corner ---
{
  const bend = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]
  const controls = classifyCornerControls(bend, 45, false)
  assert.ok(controls)
  assert.strictEqual(controls!.filter(c => c.isCorner).length, 1, "single corner")
  assert.strictEqual(controls![1].index, 1)
}

// --- threshold sensitivity ---
{
  const bend = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]
  assert.ok(classifyCornerControls(bend, 95, false)!.every(c => !c.isCorner), "95-degree threshold rejects 90-degree turn")
  assert.ok(classifyCornerControls(bend, 85, false)!.some(c => c.isCorner), "85-degree threshold accepts it")
}

// --- guards ---
{
  assert.strictEqual(classifyCornerControls([{ x: 0, y: 0 }, { x: 1, y: 1 }]), null, "too few points")
  assert.strictEqual(classifyCornerControls([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }]), null, "zero-length segment")
  assert.strictEqual(classifyCornerControls([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }], Number.NaN), null, "NaN threshold")
}

console.log("trace corner controls: square/line/bend classification, threshold and guards verified.")
