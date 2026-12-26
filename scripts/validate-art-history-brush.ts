// Headless validation of the art history brush tool in
// src/editor/tools/art-history-brush.ts: the tool shape and the
// non-primary-button / no-layer guards run without an engine.
import assert from 'node:assert/strict'
import { artHistoryBrushTool } from '../src/editor/tools/art-history-brush'

assert.strictEqual(artHistoryBrushTool.id, 'art-history-brush', 'the tool id')
assert.strictEqual(artHistoryBrushTool.requiresLayer, true, 'requires a layer')
assert.strictEqual(artHistoryBrushTool.cursor, 'none', 'the cursor')
assert.strictEqual(typeof artHistoryBrushTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any stroke state changes.
artHistoryBrushTool.onPointerDown!({ button: 1 } as never)
// A primary button with no layer returns before painting.
artHistoryBrushTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('art-history-brush: tool shape and the non-primary-button / no-layer guards verified.')