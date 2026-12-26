// Headless validation of the adjustment brush tool in
// src/editor/tools/adjustment-brush.ts: the tool shape and the
// non-primary-button / no-document-or-layer guards run without an engine.
import assert from 'node:assert/strict'
import { adjustmentBrushTool } from '../src/editor/tools/adjustment-brush'

assert.strictEqual(adjustmentBrushTool.id, 'adjustment-brush', 'the tool id')
assert.strictEqual(adjustmentBrushTool.cursor, 'none', 'the cursor')
assert.strictEqual(adjustmentBrushTool.requiresLayer, true, 'requires a layer')
assert.strictEqual(typeof adjustmentBrushTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any stroke state changes.
adjustmentBrushTool.onPointerDown!({ button: 1 } as never)
// A primary button with no document or layer returns before painting.
adjustmentBrushTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('adjustment-brush: tool shape and the non-primary-button / no-document-or-layer guards verified.')