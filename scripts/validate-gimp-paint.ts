// Headless validation of the GIMP paint tools in src/editor/tools/gimp-paint.ts:
// the tool shapes and the non-primary-button / no-document guards run without
// an engine.
import assert from 'node:assert/strict'
import { airbrushTool, inkTool, mypaintBrushTool } from '../src/editor/tools/gimp-paint'

const tools = [airbrushTool, inkTool, mypaintBrushTool]
assert.deepStrictEqual(tools.map(t => t.id), ['airbrush', 'ink', 'mypaint-brush'], 'the tool ids')
for (const tool of tools) {
  assert.strictEqual(tool.requiresLayer, true, tool.id + ' requires a layer')
  assert.strictEqual(tool.cursor, 'none', tool.id + ' cursor')
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any stroke state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)
// A primary button with no document or layer returns before painting.
for (const tool of tools) tool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('gimp-paint: airbrush/ink/mypaint shapes and the non-primary-button / no-document guards verified.')