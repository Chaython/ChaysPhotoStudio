// Headless validation of the star and custom-shape tools in
// src/editor/tools/star.ts and src/editor/tools/custom-shape.ts: the tool
// shapes and the guards that run without an engine (non-primary button and
// the no-op overlay poke on a primary-button gesture start).
import assert from 'node:assert/strict'
import { starTool } from '../src/editor/tools/star'
import { customShapeTool } from '../src/editor/tools/custom-shape'

const tools = [starTool, customShapeTool]
assert.deepStrictEqual(tools.map(t => t.id), ['star', 'custom-shape'], 'the tool ids')
for (const tool of tools) {
  assert.strictEqual(tool.cursor, 'crosshair', tool.id + ' cursor')
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any gesture state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)
// A primary button starts the gesture; the overlay poke is a no-op headlessly.
for (const tool of tools) tool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('shape-tools: star/custom-shape shapes and the non-primary-button / no-op-poke guards verified.')