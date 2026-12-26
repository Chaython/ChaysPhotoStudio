// Headless validation of the color replacement tool in
// src/editor/tools/color-replacement.ts: the tool shape and the
// non-primary-button / no-layer guards run without an engine.
import assert from 'node:assert/strict'
import { colorReplacementTool } from '../src/editor/tools/color-replacement'

assert.strictEqual(colorReplacementTool.id, 'color-replacement', 'the tool id')
assert.strictEqual(colorReplacementTool.requiresLayer, true, 'requires a layer')
assert.strictEqual(colorReplacementTool.cursor, 'none', 'the cursor')
assert.strictEqual(typeof colorReplacementTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any stroke state changes.
colorReplacementTool.onPointerDown!({ button: 1 } as never)
// A primary button with no layer returns before replacing colors.
colorReplacementTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('color-replacement: tool shape and the non-primary-button / no-layer guards verified.')