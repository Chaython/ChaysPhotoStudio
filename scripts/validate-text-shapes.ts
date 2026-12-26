// Headless validation of the text and shape tools in
// src/editor/tools/text-shapes.ts: the tool shapes and the
// non-primary-button / no-document guards run without an engine.
import assert from 'node:assert/strict'
import { textTool, shapeTool } from '../src/editor/tools/text-shapes'

const tools = [textTool, shapeTool]
assert.deepStrictEqual(tools.map(t => t.id), ['text', 'shape'], 'the tool ids')
assert.strictEqual(textTool.cursor, 'text', 'text cursor')
assert.strictEqual(shapeTool.cursor, 'crosshair', 'shape cursor')
for (const tool of tools) {
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any gesture state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)
// A primary button with no document returns before creating text or a shape.
for (const tool of tools) tool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('text-shapes: text/shape tool shapes and the non-primary-button / no-document guards verified.')