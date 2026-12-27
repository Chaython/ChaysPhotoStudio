// Headless validation of inspectPlatePreflight in
// src/editor/engine/print-preflight.ts — print preflight (parity rows
// 206/224). Pure data; no canvas.
import assert from "node:assert/strict"
import { inspectPlatePreflight } from "../src/editor/engine/print-preflight"

function plates(c: number, m: number, y: number, k: number, n: number) {
  return {
    c: new Uint8Array(n).fill(c),
    m: new Uint8Array(n).fill(m),
    y: new Uint8Array(n).fill(y),
    k: new Uint8Array(n).fill(k),
  }
}

// --- white plates: zero coverage, no over-limit ---
{
  const r = inspectPlatePreflight(plates(0, 0, 0, 0, 4), 4)
  assert.strictEqual(r.overLimitCount, 0, "white plates stay under any limit")
  assert.strictEqual(r.maxCoverage, 0, "white coverage is zero")
  assert.strictEqual(r.hasOverLimit, false, "no over-limit flag")
}

// --- full black plates: 400% total, over a 300% cap ---
{
  const r = inspectPlatePreflight(plates(255, 255, 255, 255, 3), 3)
  assert.ok(Math.abs(r.coverage[0] - 400) < 1e-6, "full plates sum to 400%")
  assert.strictEqual(r.overLimitCount, 3, "all pixels over the 300% cap")
  assert.strictEqual(r.maxCoverage, 400, "max coverage is 400")
  assert.strictEqual(r.hasOverLimit, true, "over-limit flag set")
}

// --- single-plate mid coverage stays under the cap ---
{
  const r = inspectPlatePreflight(plates(128, 0, 0, 0, 2), 2)
  assert.ok(r.coverage[0] > 49 && r.coverage[0] < 51, "half plate is ~50%")
  assert.strictEqual(r.overLimitCount, 0, "50% stays under 300%")
}

// --- custom limit is respected strictly (exceeding, not meeting) ---
{
  const r = inspectPlatePreflight(plates(255, 255, 255, 255, 1), 1, 400)
  assert.strictEqual(r.overLimitCount, 0, "400% does not exceed a 400% cap")
  const r2 = inspectPlatePreflight(plates(255, 255, 255, 255, 1), 1, 399)
  assert.strictEqual(r2.overLimitCount, 1, "400% exceeds a 399% cap")
}

// --- empty guard ---
{
  const r = inspectPlatePreflight(plates(0, 0, 0, 0, 0), 0)
  assert.strictEqual(r.coverage.length, 0, "empty count yields empty coverage")
  assert.strictEqual(r.overLimitCount, 0, "no over-limit pixels")
}

console.log("plate preflight: zero/full coverage sums, cap counting, strict limit and empty guard verified.")
