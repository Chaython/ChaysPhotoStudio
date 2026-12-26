// Headless validation of the brush tool module in src/editor/tools/brush.ts:
// the recorded-stroke count, the document-guarded brush definition and the
// pencil tool guards run without an engine.
import assert from 'node:assert/strict'
import { recordedStrokeCount, defineBrushFromSelection, pencilTool } from '../src/editor/tools/brush'

assert.strictEqual(recordedStrokeCount(), 0, 'no strokes are recorded headlessly')
assert.strictEqual(defineBrushFromSelection(), null, 'defining a brush needs an open document')

assert.strictEqual(pencilTool.id, 'pencil', 'the tool id')
assert.strictEqual(typeof pencilTool.onPointerDown, 'function', 'pointer down is a function')

// A non-primary button returns before any stroke state changes.
pencilTool.onPointerDown!({ button: 1 } as never)
// A primary button with no document or layer returns before painting.
pencilTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('brush: recorded-stroke count, document-guarded definition and pencil tool guards verified.')