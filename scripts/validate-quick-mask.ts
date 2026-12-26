// Headless validation of the quick mask tool in src/editor/tools/quick-mask.ts:
// the tool shape and the non-primary-button / no-document guards run without
// an engine.
import assert from 'node:assert/strict'
import { quickMaskTool } from '../src/editor/tools/quick-mask'

assert.strictEqual(quickMaskTool.id, 'quick-mask', 'the tool id')
assert.strictEqual(quickMaskTool.cursor, 'none', 'the cursor')
assert.strictEqual(typeof quickMaskTool.onPointerDown, 'function', 'pointer down is a function')
assert.strictEqual(typeof quickMaskTool.onPointerMove, 'function', 'pointer move is a function')

// A non-primary button or a missing document returns before any stroke state.
quickMaskTool.onPointerDown!({ button: 1 } as never)
quickMaskTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)
quickMaskTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)

console.log('quick-mask: tool shape and the non-primary-button / no-document guards verified.')