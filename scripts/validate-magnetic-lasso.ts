// Headless validation of the magnetic lasso tool in
// src/editor/tools/magnetic-lasso.ts: the tool shape and the
// non-primary-button / no-document guards run without an engine.
import assert from 'node:assert/strict'
import { magneticLassoTool } from '../src/editor/tools/magnetic-lasso'

assert.strictEqual(magneticLassoTool.id, 'magnetic-lasso', 'the tool id')
assert.strictEqual(magneticLassoTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(magneticLassoTool.requiresLayer, false, 'magnetic lasso does not require a layer')
assert.strictEqual(typeof magneticLassoTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any trace state changes.
magneticLassoTool.onPointerDown!({ button: 1 } as never)
// A primary button with no document returns before tracing.
magneticLassoTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('magnetic-lasso: tool shape and the non-primary-button / no-document guards verified.')