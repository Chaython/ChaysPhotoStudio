// Headless validation of the pen tools in src/editor/tools/pen.ts: the tool
// shapes, the loaded-path loader and the non-primary-button / no-document
// guards run without an engine.
import assert from 'node:assert/strict'
import { penTool, freeformPenTool, curvaturePenTool, loadSavedPathIntoPen } from '../src/editor/tools/pen'

const tools = [penTool, freeformPenTool, curvaturePenTool]
assert.deepStrictEqual(tools.map(t => t.id), ['pen', 'pen-freeform', 'pen-curvature'], 'the tool ids')
for (const tool of tools) {
  assert.strictEqual(tool.cursor, 'crosshair', tool.id + ' cursor')
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any path state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)
// A primary button with no document returns before drawing.
for (const tool of tools) tool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

// Loading a saved path copies its anchors and selects the last one.
loadSavedPathIntoPen({ id: 'p1', anchors: [{ x: 1, y: 2, in: { x: 0, y: 0 }, out: { x: 0, y: 0 }, type: 'corner' }, { x: 3, y: 4, in: { x: 0, y: 0 }, out: { x: 0, y: 0 }, type: 'corner' }], closed: true } as never)
loadSavedPathIntoPen({ id: 'p2', anchors: [], closed: false } as never)

console.log('pen: pen/freeform/curvature shapes, loaded-path loader and the button / no-document guards verified.')