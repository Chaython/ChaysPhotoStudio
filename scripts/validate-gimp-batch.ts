// Headless validation of the batch constants in src/editor/plugins/gimp-batch.ts:
// BUILT_IN_OPERATIONS (the operation palette) and BATCH_PRESETS (saved job presets).
import assert from 'node:assert/strict'
import { BUILT_IN_OPERATIONS, BATCH_PRESETS } from '../src/editor/plugins/gimp-batch'

// The palette lists nine operations, pipeline first (enabled), the rest disabled.
assert.strictEqual(BUILT_IN_OPERATIONS.length, 9, 'nine built-in operations')
assert.deepStrictEqual(
  BUILT_IN_OPERATIONS.map(o => o.type),
  ['pipeline', 'resize', 'crop', 'rotate', 'color-space', 'metadata', 'layer-effects', 'rename', 'watermark'],
  'operation types in palette order')
assert.strictEqual(BUILT_IN_OPERATIONS[0].enabled, true, 'the pipeline operation is enabled by default')
assert.ok(BUILT_IN_OPERATIONS.slice(1).every(o => o.enabled === false), 'the remaining operations start disabled')
assert.strictEqual(BUILT_IN_OPERATIONS[0].params.pipelineId, 'pipeline-vintage-photo', 'pipeline references a real pipeline id')
assert.deepStrictEqual(
  [BUILT_IN_OPERATIONS[1].params.width, BUILT_IN_OPERATIONS[1].params.height, BUILT_IN_OPERATIONS[1].params.maintainAspect, BUILT_IN_OPERATIONS[1].params.method],
  [1920, 1080, true, 'lanczos'],
  'resize defaults')
assert.ok(BUILT_IN_OPERATIONS.every(o => typeof o.type === 'string' && typeof o.enabled === 'boolean' && o.params && typeof o.params === 'object'), 'every operation is well-formed')

// Four saved presets, each with a name, a non-empty operation list and a format.
assert.deepStrictEqual(Object.keys(BATCH_PRESETS), ['web-optimize', 'print-prepare', 'social-media', 'thumbnail-batch'], 'preset keys')
for (const [key, preset] of Object.entries(BATCH_PRESETS)) {
  assert.ok(preset.name && preset.name.length > 0, key + ' has a name')
  assert.ok(Array.isArray(preset.operations) && preset.operations.length > 0, key + ' has operations')
  assert.ok(preset.operations!.every(o => typeof o.type === 'string' && typeof o.enabled === 'boolean'), key + ' operations are well-formed')
  assert.ok(preset.outputFormat, key + ' has an output format')
}
assert.strictEqual(BATCH_PRESETS['web-optimize'].outputFormat, 'webp', 'web-optimize outputs webp')
assert.strictEqual(BATCH_PRESETS['web-optimize'].outputQuality, 85, 'web-optimize quality')
assert.ok(BATCH_PRESETS['web-optimize'].namingPattern?.includes('{name}'), 'web-optimize naming uses the name placeholder')

console.log('gimp-batch: BUILT_IN_OPERATIONS palette shape/defaults and BATCH_PRESETS structure verified.')