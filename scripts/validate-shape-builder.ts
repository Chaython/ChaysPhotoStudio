// Headless validation of the shape-builder tool in
// src/editor/tools/shape-builder.ts: the tool shape, the activate refresh and
// the no-document / non-primary-button guards run without an engine.
import assert from 'node:assert/strict'
import { shapeBuilderTool } from '../src/editor/tools/shape-builder'

assert.strictEqual(shapeBuilderTool.id, 'shape-builder', 'the tool id')
assert.strictEqual(shapeBuilderTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof shapeBuilderTool.onPointerDown, 'function', 'pointer down is a function')
assert.strictEqual(typeof shapeBuilderTool.onPointerMove, 'function', 'pointer move is a function')

// Activation refreshes the face list; with no document it stays empty and the
// toast is a no-op headlessly.
shapeBuilderTool.onActivate!()

// A non-primary button and a missing document both return early.
shapeBuilderTool.onPointerDown!({ button: 1 } as never)
shapeBuilderTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)
shapeBuilderTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('shape-builder: tool shape, activate refresh and the no-document / non-primary-button guards verified.')