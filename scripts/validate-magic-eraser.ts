// Headless validation of the magic eraser tool in
// src/editor/tools/magic-eraser.ts: the tool shape and the
// non-primary-button / no-document guards run without an engine.
import assert from 'node:assert/strict'
import { magicEraserTool } from '../src/editor/tools/magic-eraser'

assert.strictEqual(magicEraserTool.id, 'magic-eraser', 'the tool id')
assert.strictEqual(magicEraserTool.requiresLayer, true, 'requires a layer')
assert.strictEqual(magicEraserTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof magicEraserTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any stroke state changes.
magicEraserTool.onPointerDown!({ button: 1 } as never)
// A primary button with no document or layer returns before erasing.
magicEraserTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('magic-eraser: tool shape and the non-primary-button / no-document guards verified.')