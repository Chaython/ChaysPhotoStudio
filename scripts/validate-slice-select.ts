// Headless validation of the slice-select tool in src/editor/tools/slice-select.ts:
// the tool shape and the no-document / non-primary-button guards run without
// an engine.
import assert from 'node:assert/strict'
import { sliceSelectTool } from '../src/editor/tools/slice-select'

assert.strictEqual(sliceSelectTool.id, 'slice-select', 'the tool id')
assert.strictEqual(sliceSelectTool.cursor, 'default', 'the cursor')
assert.strictEqual(typeof sliceSelectTool.onPointerDown, 'function', 'pointer down is a function')
assert.strictEqual(typeof sliceSelectTool.onPointerMove, 'function', 'pointer move is a function')

// With no active document and a non-primary button, pointer down returns.
sliceSelectTool.onPointerDown!({ button: 1 } as never)
sliceSelectTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)
sliceSelectTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)

console.log('slice-select: tool shape and the no-document / non-primary-button guards verified.')