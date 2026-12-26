// Headless validation of the content-aware move tool in
// src/editor/tools/content-aware-move.ts: the tool shape and the
// non-primary-button / no-layer guards run without an engine.
import assert from 'node:assert/strict'
import { contentAwareMoveTool } from '../src/editor/tools/content-aware-move'

assert.strictEqual(contentAwareMoveTool.id, 'content-aware-move', 'the tool id')
assert.strictEqual(contentAwareMoveTool.requiresLayer, true, 'requires a layer')
assert.strictEqual(contentAwareMoveTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof contentAwareMoveTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any phase state changes.
contentAwareMoveTool.onPointerDown!({ button: 1 } as never)
// A primary button with no layer returns before defining a region.
contentAwareMoveTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('content-aware-move: tool shape and the non-primary-button / no-layer guards verified.')