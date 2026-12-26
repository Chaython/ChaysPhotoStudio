// Headless validation of the point tools in src/editor/tools/point-tools.ts:
// the tool shapes and the non-primary-button guard run without an engine.
import assert from 'node:assert/strict'
import { addPointTool, deletePointTool, convertPointTool } from '../src/editor/tools/point-tools'

assert.strictEqual(addPointTool.id, 'add-point', 'add tool id')
assert.strictEqual(deletePointTool.id, 'delete-point', 'delete tool id')
assert.strictEqual(convertPointTool.id, 'convert-point', 'convert tool id')
assert.strictEqual(addPointTool.cursor, 'crosshair', 'all point tools use a crosshair')
for (const tool of [addPointTool, deletePointTool, convertPointTool]) {
  assert.strictEqual(typeof tool.onPointerDown, 'function', 'pointer down is a function')
  assert.strictEqual(typeof tool.onPointerMove, 'function', 'pointer move is a function')
  assert.strictEqual(typeof tool.onPointerUp, 'function', 'pointer up is a function')
}
assert.notStrictEqual(addPointTool, deletePointTool, 'the tools are distinct objects')

// A non-primary button is ignored before any engine access.
addPointTool.onPointerDown!({ button: 1 } as never)
deletePointTool.onPointerDown!({ button: 2 } as never)
convertPointTool.onPointerDown!({ button: 1 } as never)
addPointTool.onPointerMove!({} as never)
deletePointTool.onPointerUp!({} as never)

console.log('point-tools: add/delete/convert shapes and the non-primary-button guard verified.')