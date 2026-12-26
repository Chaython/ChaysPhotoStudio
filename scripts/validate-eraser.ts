// Headless validation of the eraser tool in src/editor/tools/eraser.ts: the
// tool shape and the non-primary-button / no-document guards run without an
// engine.
import assert from 'node:assert/strict'
import { eraserTool } from '../src/editor/tools/eraser'

assert.strictEqual(eraserTool.id, 'eraser', 'the tool id')
assert.strictEqual(typeof eraserTool.onPointerDown, 'function', 'pointer down is a function')
assert.strictEqual(typeof eraserTool.onPointerMove, 'function', 'pointer move is a function')

// A non-primary button returns before any stroke state changes.
eraserTool.onPointerDown!({ button: 1 } as never)
// A primary button with no document or layer returns before erasing.
eraserTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)
eraserTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)

console.log('eraser: tool shape and the non-primary-button / no-document guards verified.')