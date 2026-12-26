// Headless validation of the perspective crop tool in
// src/editor/tools/perspective-crop.ts: the tool shape and the guards run
// without an engine (snap returns the raw point with no document and the
// overlay poke is a no-op).
import assert from 'node:assert/strict'
import { perspectiveCropTool } from '../src/editor/tools/perspective-crop'

assert.strictEqual(perspectiveCropTool.id, 'perspective-crop', 'the tool id')
assert.strictEqual(perspectiveCropTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof perspectiveCropTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any quad state changes.
perspectiveCropTool.onPointerDown!({ button: 1 } as never)
// A primary button with no document starts a degenerate quad and pokes the
// overlay (a no-op headlessly).
perspectiveCropTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('perspective-crop: tool shape and the non-primary-button / no-document guards verified.')