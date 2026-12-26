// Headless validation of the filter-pipeline helpers in
// src/editor/plugins/gimp-filter-pipeline.ts (createPipelineFromSteps,
// clonePipeline, exportPipeline, importPipeline). IDs/timestamps use
// Date.now(), so identity assertions avoid exact ids and id inequality.
import assert from 'node:assert/strict'
import { createPipelineFromSteps, clonePipeline, exportPipeline, importPipeline } from '../src/editor/plugins/gimp-filter-pipeline'

const steps = [{ operation: 'gegl:blur', label: 'Blur', params: { r: 5 }, enabled: true }]

// createPipelineFromSteps assigns a pipeline- prefixed id, numbers the steps,
// and stamps version 1 / a 'custom' tag / an empty description.
{
  const p = createPipelineFromSteps('MyPipe', steps)
  assert.ok(p.id.startsWith('pipeline-'), 'id is pipeline- prefixed')
  assert.strictEqual(p.name, 'MyPipe', 'name preserved')
  assert.strictEqual(p.steps[0].id, 'step-1', 'steps are numbered from 1')
  assert.strictEqual(p.version, 1, 'version 1')
  assert.deepStrictEqual(p.tags, ['custom'], 'custom tag')
  assert.strictEqual(p.description, '', 'empty description')
}

// clonePipeline renames and re-numbers the steps into a new object. (The id is
// Date.now()-based and can collide with the source within the same millisecond,
// so identity is asserted by object reference, not id.)
{
  const p = createPipelineFromSteps('MyPipe', steps)
  const c = clonePipeline(p, 'Clone')
  assert.notStrictEqual(c, p, 'clone is a distinct object')
  assert.strictEqual(c.name, 'Clone', 'clone takes the new name')
  assert.strictEqual(c.steps[0].id, 'step-1', 'clone re-numbers steps')
  assert.strictEqual(c.steps[0].operation, 'gegl:blur', 'clone keeps step data')
}

// exportPipeline pretty-prints the pipeline as JSON.
{
  const json = exportPipeline(createPipelineFromSteps('MyPipe', steps))
  assert.ok(json.includes('gegl:blur'), 'export includes the operation')
  assert.ok(json.includes('\n  '), 'export is pretty-printed')
}

// importPipeline round-trips a valid export and rejects malformed input.
{
  const p = createPipelineFromSteps('MyPipe', steps)
  const back = importPipeline(exportPipeline(p))
  assert.strictEqual(back.name, 'MyPipe', 'round-tripped name')
  assert.strictEqual(back.steps.length, 1, 'round-tripped step count')
  assert.throws(() => importPipeline('{"bad":1}'), /Invalid pipeline format/, 'malformed input throws')
}

console.log('filter-pipeline: createPipelineFromSteps defaults, clonePipeline rename/re-number, exportPipeline pretty JSON, and importPipeline round-trip + validation verified.')