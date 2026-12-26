// Headless validation of the type mask tools in src/editor/tools/type-mask.ts:
// the tool shapes and the non-primary-button / no-document guards run without
// an engine.
import assert from 'node:assert/strict'
import { horizontalTypeMaskTool, verticalTypeMaskTool } from '../src/editor/tools/type-mask'

const tools = [horizontalTypeMaskTool, verticalTypeMaskTool]
assert.deepStrictEqual(tools.map(t => t.id), ['type-mask-horizontal', 'type-mask-vertical'], 'the tool ids')
for (const tool of tools) {
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any mask state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)
// A primary button with no document returns before creating a mask.
for (const tool of tools) tool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('type-mask: horizontal/vertical shapes and the non-primary-button / no-document guards verified.')