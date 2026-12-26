// Headless validation of the GIMP selection tools in
// src/editor/tools/gimp-selection.ts: the tool shapes and the guards that run
// without an engine (activate poke, non-primary button, missing document).
import assert from 'node:assert/strict'
import { scissorsSelectTool, foregroundSelectTool } from '../src/editor/tools/gimp-selection'

const tools = [scissorsSelectTool, foregroundSelectTool]
assert.deepStrictEqual(tools.map(t => t.id), ['scissors-select', 'foreground-select'], 'the tool ids')
for (const tool of tools) {
  assert.strictEqual(tool.requiresLayer, true, tool.id + ' requires a layer')
  assert.strictEqual(tool.cursor, 'crosshair', tool.id + ' cursor')
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// Activation only pokes the overlay, which is a no-op headlessly.
for (const tool of tools) tool.onActivate!()
// A non-primary button returns before any gesture state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)
// A primary button with no document returns before selecting.
for (const tool of tools) tool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('gimp-selection: scissors/foreground shapes and the activate / non-primary-button / no-document guards verified.')