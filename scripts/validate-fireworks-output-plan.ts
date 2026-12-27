// Headless validation of the Fireworks multi-page/state/slice output plan in
// src/editor/engine/fireworks-output-plan.ts — parity row 107 follow-through.
import assert from "node:assert/strict"
import { buildFireworksOutputPlan, fireworksOutputSummary } from "../src/editor/engine/fireworks-output-plan"

function validPages() {
  return [{
    name: "Home",
    states: [{ name: "Rollover", slices: [{ name: "hero", x: 0, y: 0, width: 640, height: 200, format: "jpeg", quality: 80 }] }],
  }]
}

// --- valid tree normalizes and summarizes ---
{
  const plan = buildFireworksOutputPlan(validPages())
  assert.ok(plan)
  assert.strictEqual(plan!.pages.length, 1, "one page")
  assert.strictEqual(plan!.pages[0].states[0].slices[0].name, "hero", "slice kept")
  assert.deepStrictEqual(fireworksOutputSummary(plan!), { pageCount: 1, stateCount: 1, sliceCount: 1 }, "summary")
}

// --- multi-page/multi-state counts ---
{
  const pages = validPages()
  pages.push({ name: "About", states: [{ name: "Default", slices: [{ name: "banner", x: 0, y: 0, width: 100, height: 50, format: "png", quality: 90 }] }] })
  const plan = buildFireworksOutputPlan(pages)
  assert.ok(plan)
  assert.deepStrictEqual(fireworksOutputSummary(plan!), { pageCount: 2, stateCount: 2, sliceCount: 2 }, "two pages")
}

// --- malformed rejections ---
{
  assert.strictEqual(buildFireworksOutputPlan([]), null, "empty pages")
  assert.strictEqual(buildFireworksOutputPlan(null), null, "non-array")
  const badName = validPages(); badName[0].name = "  "
  assert.strictEqual(buildFireworksOutputPlan(badName), null, "empty page name")
  const badFormat = validPages(); (badFormat[0].states[0].slices[0] as Record<string, unknown>).format = "tiff"
  assert.strictEqual(buildFireworksOutputPlan(badFormat), null, "unknown format")
  const badQuality = validPages(); (badQuality[0].states[0].slices[0] as Record<string, unknown>).quality = 0
  assert.strictEqual(buildFireworksOutputPlan(badQuality), null, "quality below range")
  const badBounds = validPages(); (badBounds[0].states[0].slices[0] as Record<string, unknown>).x = -1
  assert.strictEqual(buildFireworksOutputPlan(badBounds), null, "negative bound")
}

console.log("fireworks output plan: normalization, summary counts and malformed rejections verified.")
