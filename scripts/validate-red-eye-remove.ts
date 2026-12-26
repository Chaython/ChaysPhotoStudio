// Headless validation of the red-eye and remove tools in
// src/editor/tools/red-eye.ts and src/editor/tools/remove.ts: the tool
// shapes and the non-primary-button / no-document guards run without an
// engine.
import assert from 'node:assert/strict'
import { redEyeTool } from '../src/editor/tools/red-eye'
import { removeTool } from '../src/editor/tools/remove'

assert.strictEqual(redEyeTool.id, 'red-eye', 'the red-eye tool id')
assert.strictEqual(redEyeTool.requiresLayer, true, 'red-eye requires a layer')
assert.strictEqual(redEyeTool.cursor, 'crosshair', 'the red-eye cursor')
assert.strictEqual(removeTool.id, 'remove', 'the remove tool id')
assert.strictEqual(removeTool.requiresLayer, false, 'remove does not require a layer')
assert.strictEqual(removeTool.cursor, 'none', 'the remove cursor')
for (const tool of [redEyeTool, removeTool]) {
  assert.strictEqual(typeof tool.onPointerDown, 'function', tool.id + ' pointer down')
}

// A non-primary button returns before any stroke state changes.
redEyeTool.onPointerDown!({ button: 1 } as never)
removeTool.onPointerDown!({ button: 1 } as never)
// A primary button with no document returns before retouching.
redEyeTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)
removeTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('red-eye-remove: tool shapes and the non-primary-button / no-document guards verified.')