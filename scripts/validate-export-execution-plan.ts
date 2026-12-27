// Headless validation of the export execution plan in
// src/editor/engine/export-execution-plan.ts — parity row 108 follow-through.
import assert from "node:assert/strict"
import { planExportExecution, resolveExportName } from "../src/editor/engine/export-execution-plan"

const now = new Date("2026-12-27T00:00:00Z")

// --- basic plan: name/ext placeholders, byte total ---
{
  const plan = planExportExecution(
    [{ name: "photo.jpg", size: 100 }, { name: "scan.png", size: 200 }],
    { format: "png", quality: 80, naming: { pattern: "{name}_out.{ext}" } },
    now,
  )
  assert.strictEqual(plan.steps.length, 2)
  assert.strictEqual(plan.steps[0].output, "photo_out.png")
  assert.strictEqual(plan.steps[1].output, "scan_out.png")
  assert.strictEqual(plan.totalBytes, 300)
  assert.strictEqual(plan.format, "png")
  assert.strictEqual(plan.quality, 80)
  assert.strictEqual(plan.steps[0].input, "photo.jpg")
}

// --- date/time placeholders ---
{
  const name = resolveExportName("{name}_{date}_{time}.{ext}", { name: "a.png", size: 1 }, "webp", now)
  assert.strictEqual(name, "a_20261227_00-00-00.webp")
}

// --- width/height placeholders ---
{
  const name = resolveExportName("{name}_{width}x{height}.{ext}", { name: "b.png", size: 1, width: 640, height: 480 }, "jpg", now)
  assert.strictEqual(name, "b_640x480.jpg")
  const missing = resolveExportName("{name}_{width}.{ext}", { name: "c.png", size: 1 }, "png", now)
  assert.strictEqual(missing, "c_0.png", "missing width defaults to 0")
}

// --- empty inputs ---
{
  const plan = planExportExecution([], { format: "png", quality: 50, naming: { pattern: "{name}.{ext}" } }, now)
  assert.strictEqual(plan.steps.length, 0)
  assert.strictEqual(plan.totalBytes, 0)
}

// --- determinism ---
{
  const inputs = [{ name: "x.png", size: 7 }]
  const config = { format: "webp", quality: 90, naming: { pattern: "{name}_{date}.{ext}" } }
  assert.deepStrictEqual(planExportExecution(inputs, config, now), planExportExecution(inputs, config, now))
}

console.log("export execution plan: name resolution, placeholders, totals, empty and determinism verified.")
