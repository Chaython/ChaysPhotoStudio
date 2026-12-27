// Headless validation of Fireworks page HTML output in
// src/editor/engine/fireworks-page-html.ts — parity row 107 follow-through.
import assert from "node:assert/strict"
import { buildFireworksPageHtml } from "../src/editor/engine/fireworks-page-html"
import { buildFireworksOutputPlan, type FireworksOutputPlan } from "../src/editor/engine/fireworks-output-plan"

function twoStatePlan(): FireworksOutputPlan {
  const plan = buildFireworksOutputPlan([{
    name: "Home",
    states: [
      { name: "Default", slices: [{ name: "hero", x: 0, y: 0, width: 640, height: 200, format: "jpeg", quality: 80 }] },
      { name: "Rollover", slices: [{ name: "hero-over", x: 0, y: 0, width: 640, height: 200, format: "png", quality: 90 }] },
    ],
  }]
  )
  assert.ok(plan)
  return plan!
}

// --- page HTML structure: title, states, positioned slices ---
{
  const html = buildFireworksPageHtml(twoStatePlan(), 0)
  assert.ok(html)
  assert.ok(html!.includes("<title>Home</title>"), "page title")
  assert.ok(html!.includes("data-state=\"Default\""), "first state")
  assert.ok(html!.includes("data-state=\"Rollover\" hidden"), "later state hidden")
  assert.ok(html!.includes("src=\"hero.jpg\""), "jpeg slice src with jpg ext")
  assert.ok(html!.includes("src=\"hero-over.png\""), "png slice src")
  assert.ok(html!.includes("left:0px;top:0px;width:640px;height:200px"), "position styles")
}

// --- escaping: hostile slice names are escaped ---
{
  const plan = buildFireworksOutputPlan([{
    name: "<b>Page</b>",
    states: [{ name: "S", slices: [{ name: "<script>x</script>", x: 0, y: 0, width: 10, height: 10, format: "png", quality: 90 }] }],
  }])
  assert.ok(plan)
  const html = buildFireworksPageHtml(plan!, 0)
  assert.ok(html)
  assert.ok(!html!.includes("<script>"), "script tag escaped")
  assert.ok(html!.includes("&lt;script&gt;"), "escaped entities present")
  assert.ok(html!.includes("&lt;b&gt;Page&lt;/b&gt;"), "title escaped")
}

// --- guards ---
{
  const plan = twoStatePlan()
  assert.strictEqual(buildFireworksPageHtml(plan, 1), null, "out of range page")
  assert.strictEqual(buildFireworksPageHtml(plan, -1), null, "negative page")
  assert.strictEqual(buildFireworksPageHtml(plan, 0.5), null, "non-integer page")
}

console.log("fireworks page html: state stacks, slice positioning, escaping and guards verified.")
