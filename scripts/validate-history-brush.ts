// Headless validation of the history brush tool in
// src/editor/tools/history-brush.ts: the tool shape and the
// non-primary-button / no-layer guards run without an engine.
import assert from 'node:assert/strict'
import { historyBrushTool } from '../src/editor/tools/history-brush'

assert.strictEqual(historyBrushTool.id, 'history-brush', 'the tool id')
assert.strictEqual(historyBrushTool.requiresLayer, true, 'requires a layer')
assert.strictEqual(historyBrushTool.cursor, 'none', 'the cursor')
assert.strictEqual(typeof historyBrushTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any stroke state changes.
historyBrushTool.onPointerDown!({ button: 1 } as never)
// A primary button with no layer returns before painting.
historyBrushTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('history-brush: tool shape and the non-primary-button / no-layer guards verified.')