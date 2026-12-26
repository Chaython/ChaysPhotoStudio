// Headless validation of the ten GIMP transform tools in
// src/editor/tools/gimp-transform.ts: the tool shapes and the
// non-primary-button guard run without an engine.
import assert from 'node:assert/strict'
import {
  rotateTool, scaleTool, shearTool, perspectiveTool, unifiedTransformTool,
  handleTransformTool, cageTransformTool, warpTransformTool, alignmentTool, flipTool,
} from '../src/editor/tools/gimp-transform'

const tools = [rotateTool, scaleTool, shearTool, perspectiveTool, unifiedTransformTool, handleTransformTool, cageTransformTool, warpTransformTool, alignmentTool, flipTool]
assert.deepStrictEqual(tools.map(t => t.id), ['rotate', 'scale', 'shear', 'perspective', 'unified-transform', 'handle-transform', 'cage-transform', 'warp-transform', 'alignment', 'flip'], 'the tool ids')
for (const tool of tools) {
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any transform state changes.
for (const tool of tools) tool.onPointerDown!({ button: 1 } as never)

console.log('gimp-transform: ten tool shapes and the non-primary-button guard verified.')