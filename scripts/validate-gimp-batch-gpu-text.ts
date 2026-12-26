// Headless validation of the batch, GPU and text-tool preset tables in
// src/editor/plugins/gimp-batch.ts, gimp-gpu.ts and gimp-text-tools.ts.
import assert from 'node:assert/strict'
import { BUILT_IN_OPERATIONS, BATCH_PRESETS } from '../src/editor/plugins/gimp-batch'
import { GPU_PIPELINES } from '../src/editor/plugins/gimp-gpu'
import { TEXT_ON_PATH_PRESETS, TEXT_WARP_PRESETS } from '../src/editor/plugins/gimp-text-tools'

// Batch operations stay inside the operation union with boolean enable flags.
const operationTypes = new Set(['pipeline','resize','crop','rotate','color-space','metadata','layer-effects','rename','watermark'])
assert.ok(BUILT_IN_OPERATIONS.length >= 1, 'built-in operations exist')
for (const operation of BUILT_IN_OPERATIONS) {
  assert.ok(operationTypes.has(operation.type), 'built-in operation type is valid')
  assert.ok(operation.params && typeof operation.params === 'object', 'built-in operation has params')
  assert.strictEqual(typeof operation.enabled, 'boolean', 'built-in operation enabled is a boolean')
}

// Batch presets: named jobs with well-formed operation lists.
assert.strictEqual(Object.keys(BATCH_PRESETS).length, 4, 'four batch presets')
const outputFormats = new Set(['png','jpg','webp','tiff','avif'])
for (const [key, preset] of Object.entries(BATCH_PRESETS)) {
  assert.ok(preset.name, key + ' has a name')
  assert.ok(preset.operations && preset.operations.length >= 1, key + ' has operations')
  for (const operation of preset.operations!) {
    assert.ok(operationTypes.has(operation.type), key + ' operation type is valid')
    assert.strictEqual(typeof operation.enabled, 'boolean', key + ' operation enabled is a boolean')
  }
  if (preset.outputFormat !== undefined) assert.ok(outputFormats.has(preset.outputFormat), key + ' output format is valid')
  if (preset.outputQuality !== undefined) assert.ok(preset.outputQuality >= 0 && preset.outputQuality <= 100, key + ' output quality is 0-100')
}

// GPU pipelines: every pipeline is a non-empty list of uniform filter steps.
assert.strictEqual(Object.keys(GPU_PIPELINES).length, 6, 'six GPU pipelines')
for (const [key, steps] of Object.entries(GPU_PIPELINES)) {
  assert.ok(steps.length >= 1, key + ' has at least one step')
  for (const step of steps) {
    assert.ok(typeof step.filter === 'string' && step.filter, key + ' step has a filter name')
    assert.ok(step.params && typeof step.params === 'object', key + ' step has params')
    for (const [paramKey, value] of Object.entries(step.params)) {
      assert.ok(paramKey.startsWith('u_'), key + ' param ' + paramKey + ' is uniform-prefixed')
      assert.ok(value === null || Array.isArray(value) || ['number','string','boolean'].includes(typeof value), key + ' param value is JSON-like')
    }
  }
}

// Text-on-path presets: named placements on circle/arc/wave/spiral paths.
assert.ok(TEXT_ON_PATH_PRESETS.length >= 6, 'text-on-path presets exist')
const pathKinds = new Set(['circle','arc','wave','spiral'])
const sides = new Set(['left','right','both'])
for (const preset of TEXT_ON_PATH_PRESETS) {
  assert.ok(preset.name, 'text-on-path preset has a name')
  assert.ok(pathKinds.has(preset.path), 'text-on-path path is valid')
  assert.ok(sides.has(preset.side), 'text-on-path side is valid')
  assert.ok(preset.offset >= 0 && preset.startOffset >= 0, 'text-on-path offsets are non-negative')
}

// Text warp presets: bend/distortion stay inside -100..100.
assert.strictEqual(Object.keys(TEXT_WARP_PRESETS).length, 13, 'thirteen warp presets')
const warpTypes = new Set(['arc','arch','bulge','shell','flag','wave','fish','rise','squeeze','twist','custom'])
const orientations = new Set(['horizontal','vertical'])
for (const [key, warp] of Object.entries(TEXT_WARP_PRESETS)) {
  assert.ok(warpTypes.has(warp.type), key + ' has a valid warp type')
  assert.ok(warp.bend >= -100 && warp.bend <= 100, key + ' bend is -100..100')
  assert.ok(warp.horizontalDistortion >= -100 && warp.horizontalDistortion <= 100, key + ' horizontalDistortion is -100..100')
  assert.ok(warp.verticalDistortion >= -100 && warp.verticalDistortion <= 100, key + ' verticalDistortion is -100..100')
  assert.ok(orientations.has(warp.orientation), key + ' orientation is valid')
}

// Signature pinning: web-optimize opens with a 1920px resize; the first
// text-on-path preset is Circle Top on a circle; the arc warp bends 50
// and arc-lower mirrors it at -50.
const webOptimize = BATCH_PRESETS['web-optimize']
assert.strictEqual(webOptimize.name, 'Web Optimize', 'the web-optimize preset keeps its name')
const firstOp = webOptimize.operations?.[0]
assert.strictEqual(firstOp?.type, 'resize', 'web-optimize opens with a resize')
assert.strictEqual(firstOp?.params?.width, 1920, 'web-optimize resizes to 1920 wide')
assert.strictEqual(TEXT_ON_PATH_PRESETS[0].name, 'Circle Top', 'the first path preset is Circle Top')
assert.strictEqual(TEXT_ON_PATH_PRESETS[0].path, 'circle', 'Circle Top runs on a circle')
assert.strictEqual(TEXT_WARP_PRESETS['arc'].bend, 50, 'the arc warp bends 50')
assert.strictEqual(TEXT_WARP_PRESETS['arc-lower'].bend, -50, 'arc-lower mirrors the arc bend')

console.log('gimp-batch-gpu-text: batch operations/presets, GPU uniform steps, text path/warp presets and signature pinning verified.')