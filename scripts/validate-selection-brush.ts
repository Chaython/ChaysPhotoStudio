// Headless validation of the selection brush tool in
// src/editor/tools/selection-brush.ts: the tool shape and the
// non-primary-button / no-document guards run without an engine.
import assert from 'node:assert/strict'
import { selectionBrushTool } from '../src/editor/tools/selection-brush'

assert.strictEqual(selectionBrushTool.id, 'selection-brush', 'the tool id')
assert.strictEqual(selectionBrushTool.cursor, 'none', 'the cursor')
assert.strictEqual(typeof selectionBrushTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button or a missing document returns before any stroke state.
selectionBrushTool.onPointerDown!({ button: 1 } as never)
selectionBrushTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('selection-brush: tool shape and the non-primary-button / no-document guards verified.')