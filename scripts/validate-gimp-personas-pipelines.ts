// Headless validation of the export personas, filter pipelines, pipeline
// categories and the Script-Fu scheme library in
// src/editor/plugins/gimp-export-personas.ts and gimp-filter-pipeline.ts.
import assert from 'node:assert/strict'
import { BUILT_IN_EXPORT_PERSONAS } from '../src/editor/plugins/gimp-export-personas'
import { BUILT_IN_PIPELINES, PIPELINE_CATEGORIES } from '../src/editor/plugins/gimp-filter-pipeline'
import { SCHEME_LIBRARY } from '../src/editor/plugins/gimp-script-fu'

// Export personas: unique ids and well-formed export settings.
assert.strictEqual(BUILT_IN_EXPORT_PERSONAS.length, 17, 'seventeen export personas')
const personaCategories = new Set(['web','print','social','archive','custom'])
const exportFormats = new Set(['png','jpg','jpeg','webp','avif','tiff','tif','psd','psb','gif','bmp','ico','pdf','svg','exr','hdr'])
const personaIds = new Set<string>()
for (const persona of BUILT_IN_EXPORT_PERSONAS) {
  assert.ok(persona.id && !personaIds.has(persona.id), persona.id + ' is a unique id')
  personaIds.add(persona.id)
  assert.ok(persona.name && persona.description && persona.icon, persona.id + ' has name/description/icon')
  assert.ok(personaCategories.has(persona.category), persona.id + ' has a valid category')
  assert.ok(exportFormats.has(persona.format), persona.id + ' has a valid format')
  assert.ok(persona.quality >= 0 && persona.quality <= 100, persona.id + ' quality is 0-100')
  if (persona.transformations !== undefined) assert.ok(Array.isArray(persona.transformations), persona.id + ' transformations are an array')
  if (persona.colorSpace !== undefined) {
    const cs = persona.colorSpace as unknown as Record<string, unknown>
    assert.ok(cs && typeof cs === 'object' && typeof cs.destination === 'string' && cs.destination, persona.id + ' has a color space with a destination')
  }
}

// Filter pipelines: unique pipeline ids with well-formed steps.
assert.strictEqual(BUILT_IN_PIPELINES.length, 8, 'eight built-in pipelines')
const pipelineIds = new Set<string>()
for (const pipeline of BUILT_IN_PIPELINES) {
  assert.ok(pipeline.id.startsWith('pipeline-'), pipeline.id + ' is pipeline-prefixed')
  assert.ok(!pipelineIds.has(pipeline.id), pipeline.id + ' is unique')
  pipelineIds.add(pipeline.id)
  assert.ok(pipeline.name && pipeline.description, pipeline.id + ' has name/description')
  assert.ok(pipeline.steps.length >= 1, pipeline.id + ' has at least one step')
  for (const step of pipeline.steps) {
    assert.ok(step.id && step.operation && step.label, pipeline.id + ' step has id/operation/label')
    assert.ok(step.params && typeof step.params === 'object', pipeline.id + ' step has params')
    assert.strictEqual(typeof step.enabled, 'boolean', pipeline.id + ' step enabled is a boolean')
  }
  assert.ok(pipeline.version >= 1, pipeline.id + ' version is at least 1')
  assert.ok(Number.isFinite(pipeline.created) && Number.isFinite(pipeline.modified), pipeline.id + ' timestamps are finite')
  assert.ok(pipeline.tags.every(t => typeof t === 'string' && t), pipeline.id + ' tags are strings')
}

// Pipeline categories are named, iconed groups (the artistic id repeats by design).
assert.ok(PIPELINE_CATEGORIES.length >= 7, 'pipeline categories exist')
for (const category of PIPELINE_CATEGORIES) {
  assert.ok(category.id && category.name && category.icon, 'category has id/name/icon')
}

// The Script-Fu scheme library carries the documented utility defines.
assert.ok(SCHEME_LIBRARY.includes('(define (script-fu-util-layer-copy layer)'), 'the library defines layer-copy')
assert.ok(SCHEME_LIBRARY.includes('(gimp-layer-copy'), 'the library calls gimp-layer-copy')
assert.ok(SCHEME_LIBRARY.includes('(define (script-fu-util-gaussian-blur'), 'the library defines gaussian-blur')

// Signature pinning: web-standard ships webp at quality 85.
const webStandard = BUILT_IN_EXPORT_PERSONAS.find(p => p.id === 'web-standard')
assert.ok(webStandard, 'the web-standard persona exists')
assert.strictEqual(webStandard?.format, 'webp', 'web-standard exports webp')
assert.strictEqual(webStandard?.quality, 85, 'web-standard ships quality 85')

console.log('gimp-personas-pipelines: export personas, filter pipelines, categories, the script-fu library and signature pinning verified.')