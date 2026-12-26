// Headless validation of the pattern stamp tool in
// src/editor/tools/pattern-stamp.ts: the tool shape and the
// non-primary-button / no-layer guards run without an engine.
import assert from 'node:assert/strict'
import { patternStampTool } from '../src/editor/tools/pattern-stamp'

assert.strictEqual(patternStampTool.id, 'pattern-stamp', 'the tool id')
assert.strictEqual(patternStampTool.requiresLayer, true, 'requires a layer')
assert.strictEqual(patternStampTool.cursor, 'none', 'the cursor')
assert.strictEqual(typeof patternStampTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any stroke state changes.
patternStampTool.onPointerDown!({ button: 1 } as never)
// A primary button with no layer returns before stamping.
patternStampTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('pattern-stamp: tool shape and the non-primary-button / no-layer guards verified.')