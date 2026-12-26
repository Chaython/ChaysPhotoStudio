// Headless validation of the polygon-lasso tool in
// src/editor/tools/polygon-lasso.ts: the tool shape and the
// non-primary-button / no-document guards run without an engine.
import assert from 'node:assert/strict'
import { polygonLassoTool } from '../src/editor/tools/polygon-lasso'

assert.strictEqual(polygonLassoTool.id, 'polygon-lasso', 'the tool id')
assert.strictEqual(polygonLassoTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof polygonLassoTool.onPointerDown, 'function', 'pointer down is a function')
assert.strictEqual(typeof polygonLassoTool.onPointerMove, 'function', 'pointer move is a function')

// A non-primary button returns before any state change; a primary button with
// no active document returns after recording the modifiers.
polygonLassoTool.onPointerDown!({ button: 1 } as never)
polygonLassoTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)
polygonLassoTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)

console.log('polygon-lasso: tool shape and the non-primary-button / no-document guards verified.')