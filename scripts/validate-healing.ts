// Headless validation of the healing tools in src/editor/tools/healing.ts: the
// tool shapes and the non-primary-button / no-document guards run without an
// engine.
import assert from 'node:assert/strict'
import { healingBrushTool, spotHealingTool, patchTool } from '../src/editor/tools/healing'

const tools = [healingBrushTool, spotHealingTool, patchTool]
assert.deepStrictEqual(tools.map(t => t.id), ['healing-brush', 'spot-healing', 'patch'], 'the tool ids')
for (const tool of tools) {
  assert.strictEqual(tool.requiresLayer, true, tool.id + ' requires a layer')
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any stroke state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)
// A primary button with no document or layer returns before healing.
for (const tool of tools) tool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('healing: healing-brush/spot-healing/patch shapes and the non-primary-button / no-document guards verified.')