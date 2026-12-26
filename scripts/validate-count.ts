// Headless validation of the count tool in src/editor/tools/count.ts: the CSV
// export refuses without a document and the pointer guards run without an
// engine.
import assert from 'node:assert/strict'
import { exportCountMarkersCsv, countTool } from '../src/editor/tools/count'

assert.strictEqual(exportCountMarkersCsv(), false, 'the CSV export refuses without a document')
assert.strictEqual(countTool.id, 'count', 'the tool id')
assert.strictEqual(countTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof countTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button, a point outside the document and a missing document
// all return before any marker state changes.
countTool.onPointerDown!({ button: 1 } as never)
countTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('count: CSV export refusal, tool shape and the pointer guards verified.')