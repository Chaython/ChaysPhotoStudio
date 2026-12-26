// Headless validation of the path-select tool in src/editor/tools/path-select.ts:
// the tool shape and the non-primary-button guard run without an engine.
import assert from 'node:assert/strict'
import { pathSelectTool } from '../src/editor/tools/path-select'

assert.strictEqual(pathSelectTool.id, 'path-select', 'the tool id')
assert.strictEqual(pathSelectTool.cursor, 'default', 'the cursor')
assert.strictEqual(typeof pathSelectTool.onPointerDown, 'function', 'pointer down is a function')
assert.strictEqual(typeof pathSelectTool.onPointerMove, 'function', 'pointer move is a function')

// A non-primary button returns before any path hit test or engine poke.
pathSelectTool.onPointerDown!({ button: 1 } as never)
pathSelectTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)

console.log('path-select: tool shape and the non-primary-button guard verified.')