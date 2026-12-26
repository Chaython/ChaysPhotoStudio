// Headless validation of the crop-family tools in src/editor/tools/crop.ts:
// the tool shapes and the non-primary-button guard run without an engine
// (the primary-button paths touch the window/engine and are skipped).
import assert from 'node:assert/strict'
import { cropTool, eyedropperTool, handTool, rotateViewTool, zoomTool } from '../src/editor/tools/crop'

const tools = [cropTool, eyedropperTool, handTool, rotateViewTool, zoomTool]
assert.deepStrictEqual(tools.map(t => t.id), ['crop', 'eyedropper', 'hand', 'rotate-view', 'zoom'], 'the tool ids')
assert.deepStrictEqual(tools.map(t => t.cursor), ['crosshair', 'crosshair', 'grab', 'grab', 'zoom-in'], 'the cursors')
for (const tool of tools) {
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any gesture state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)

console.log('crop: crop/eyedropper/hand/rotate-view/zoom shapes and the non-primary-button guard verified.')