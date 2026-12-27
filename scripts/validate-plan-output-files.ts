// Headless validation of export-file consumption in
// src/editor/engine/plan-output-files.ts — parity row 237 follow-through.
import assert from "node:assert/strict"
import { planOutputFiles } from "../src/editor/engine/plan-output-files"
import type { WebExportPlan } from "../src/editor/web-assets"

function plan(slices: WebExportPlan["slices"]): WebExportPlan {
  return { fullName: "doc-full.png", htmlName: "doc-web.html", layoutName: "doc-layout.html", cssName: "doc-web.css", slices }
}

// --- full manifest with retina variants ---
{
  const p = plan([
    { filename: "doc-slice-01-a.png", format: "png", quality: 80, retinaFilename: "doc-slice-01-a@2x.png" },
    { filename: "doc-slice-02-b.jpg", format: "jpeg", quality: 70 },
  ])
  const files = planOutputFiles(p)
  assert.strictEqual(files.length, 7, "4 base + 2 slices + 1 retina")
  assert.deepStrictEqual(files.slice(0, 4).map(f => f.kind), ["full", "html", "layout", "css"], "base kinds in order")
  assert.strictEqual(files[4].kind, "slice", "slice after base")
  assert.strictEqual(files[5].kind, "slice-retina", "retina after its slice")
  assert.strictEqual(files[6].filename, "doc-slice-02-b.jpg", "second slice byte-exact")
  assert.strictEqual(files.filter(f => f.kind === "slice-retina").length, 1, "only one retina variant")
}

// --- no retina: no slice-retina entries ---
{
  const files = planOutputFiles(plan([{ filename: "doc-slice-01-a.png", format: "png", quality: 80 }]))
  assert.strictEqual(files.length, 5, "4 base + 1 slice")
  assert.strictEqual(files.filter(f => f.kind === "slice-retina").length, 0, "no retina entries")
}

// --- empty slices: base files only ---
{
  const files = planOutputFiles(plan([]))
  assert.strictEqual(files.length, 4, "base files only")
  assert.deepStrictEqual(files.map(f => f.filename), ["doc-full.png", "doc-web.html", "doc-layout.html", "doc-web.css"], "byte-exact pass-through")
}

console.log("plan output files: manifest order, retina variants, empty slices and pass-through verified.")
