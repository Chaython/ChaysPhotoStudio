// Headless validation of the tool-preset store in src/editor/tools/tool-presets.ts.
// With no window in Node, reads/writes are no-ops: listing is empty, export emits
// the envelope with no presets, save returns the built item, and import counts the
// valid entries it would persist.
import assert from 'node:assert/strict'
import { listToolPresets, saveToolPreset, exportToolPresets, importToolPresets, deleteToolPreset, renameToolPreset } from '../src/editor/tools/tool-presets'

// Storage unavailable -> empty listing, for any tool filter.
assert.deepStrictEqual(listToolPresets(), [], 'no presets headlessly')
assert.deepStrictEqual(listToolPresets('brush' as never), [], 'a tool filter is also empty')

// Export emits the versioned envelope with an empty preset list.
{
  const env = JSON.parse(exportToolPresets())
  assert.strictEqual(env.format, 'chays-photo-tool-presets', 'export format')
  assert.strictEqual(env.version, 1, 'export version')
  assert.deepStrictEqual(env.presets, [], 'export has no presets headlessly')
}

// Save builds a well-formed item (id/name/toolId/options) even though it is not persisted.
{
  const saved = saveToolPreset('brush' as never, 'My Preset', { size: 10 })
  assert.strictEqual(saved.name, 'My Preset', 'saved name')
  assert.strictEqual(saved.toolId, 'brush', 'saved toolId')
  assert.deepStrictEqual(saved.options, { size: 10 }, 'saved options')
  assert.ok(saved.id.startsWith('preset:'), 'saved id is namespaced')
}

// Import counts the valid entries it would persist and rejects malformed ones.
assert.strictEqual(importToolPresets(JSON.stringify({ presets: [{ name: 'A', toolId: 'brush', options: {} }, { name: 'B', toolId: 'pen', options: { x: 1 } }] })), 2, 'two valid presets import')
assert.strictEqual(importToolPresets(JSON.stringify({ presets: [{ name: 5 }] })), 0, 'malformed presets import as zero')

// The headless store guards delete and rename: both are no-ops that do not
// throw, and the store stays empty.
deleteToolPreset('missing')
renameToolPreset('missing', '  New  ')
renameToolPreset('missing', '   ')
assert.deepEqual(listToolPresets(), [], 'the headless store stays empty')
assert.deepEqual(JSON.parse(exportToolPresets()).presets, [], 'the export envelope stays empty')

console.log('tool-presets: headless store listing, export envelope, save item, import counts and the delete/rename no-op guards verified.')