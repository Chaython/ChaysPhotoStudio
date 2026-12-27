// Headless validation of buildWebExportPlanWithMetadata in
// src/editor/engine/web-plan-metadata.ts — per-slice output wiring (parity
// row 237). Pure data; no canvas.
import assert from 'node:assert/strict'
import { buildWebExportPlanWithMetadata } from '../src/editor/engine/web-plan-metadata'
import { buildWebExportPlan } from '../src/editor/web-assets'
import type { OptimizationMetadata } from '../src/editor/engine/web-optimization-metadata'

const regions = [
  { id: 'ra', kind: 'slice', name: 'hero', x: 0, y: 0, width: 100, height: 50 },
  { id: 'rb', kind: 'slice', name: 'logo', x: 100, y: 0, width: 40, height: 20 },
]

// --- metadata overrides the matched slice only ---
{
  const metadata: OptimizationMetadata = {
    version: 1,
    slices: [{ id: 'rb', name: 'logo', x: 100, y: 0, width: 40, height: 20, format: 'jpeg', quality: 60 }],
  }
  const plan = buildWebExportPlanWithMetadata('art', regions, 140, 50, 'png', 90, metadata)
  assert.strictEqual(plan.slices.length, 2, 'both slices planned')
  assert.strictEqual(plan.slices[0]!.format, 'png', 'unmatched slice keeps global format')
  assert.strictEqual(plan.slices[0]!.quality, 90, 'unmatched slice keeps global quality')
  assert.strictEqual(plan.slices[1]!.format, 'jpeg', 'matched slice takes metadata format')
  assert.strictEqual(plan.slices[1]!.quality, 60, 'matched slice takes metadata quality')
  assert.ok(plan.slices[1]!.filename.endsWith('.jpg'), 'matched slice gets jpg extension')
}

// --- null metadata matches the plain plan builder ---
{
  const withMeta = buildWebExportPlanWithMetadata('art', regions, 140, 50, 'png', 90, null)
  const plain = buildWebExportPlan('art', regions, 140, 50, 'png', 90)
  assert.deepStrictEqual(withMeta.slices, plain.slices, 'null metadata equals plain plan')
}

// --- region overrides still apply when metadata is absent ---
{
  const regional = [
    { id: 'rc', kind: 'slice', name: 'icon', x: 0, y: 0, width: 16, height: 16, format: 'webp', quality: 70 },
  ]
  const plan = buildWebExportPlanWithMetadata('art', regional, 16, 16, 'png', 90, null)
  assert.strictEqual(plan.slices[0]!.format, 'webp', 'region format survives without metadata')
  assert.strictEqual(plan.slices[0]!.quality, 70, 'region quality survives without metadata')
}

// --- retina flag stays orthogonal ---
{
  const metadata: OptimizationMetadata = {
    version: 1,
    slices: [{ id: 'ra', name: 'hero', x: 0, y: 0, width: 100, height: 50, format: 'webp', quality: 50 }],
  }
  const plan = buildWebExportPlanWithMetadata('art', regions, 140, 50, 'png', 90, metadata, true)
  assert.strictEqual(plan.slices[0]!.format, 'webp', 'retina slice format overridden')
  assert.ok(plan.slices[0]!.retinaFilename?.endsWith('@2x.webp'), 'retina filename uses overridden format')
}

console.log('web plan metadata: id-matched overrides, plain-plan equivalence, region fallback and retina orthogonality verified.')
