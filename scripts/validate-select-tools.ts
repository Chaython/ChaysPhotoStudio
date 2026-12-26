// Headless validation of the selection tools in src/editor/tools/select-tools.ts:
// the tool shapes and the guards that run without an engine (non-primary
// button and quick select's missing document).
import assert from 'node:assert/strict'
import { objectSelectTool, quickSelectTool } from '../src/editor/tools/select-tools'

assert.strictEqual(objectSelectTool.id, 'object-select', 'object select id')
assert.strictEqual(quickSelectTool.id, 'quick-select', 'quick select id')
assert.strictEqual(objectSelectTool.cursor, 'crosshair', 'object select cursor')
assert.strictEqual(quickSelectTool.cursor, 'none', 'quick select cursor')
for (const tool of [objectSelectTool, quickSelectTool]) {
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any gesture state changes.
objectSelectTool.onPointerDown!({ button: 1 } as never)
quickSelectTool.onPointerDown!({ button: 1 } as never)
// Quick select also requires an active document.
quickSelectTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('select-tools: object/quick select shapes and the non-primary-button / no-document guards verified.')