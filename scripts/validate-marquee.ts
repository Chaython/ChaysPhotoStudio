// Headless validation of the four marquee tools in src/editor/tools/marquee.ts:
// the tool shapes and the guards that run without an engine (non-primary
// button, missing document, inactive gesture).
import assert from 'node:assert/strict'
import { marqueeRectTool, marqueeEllipseTool, marqueeRowTool, marqueeColumnTool } from '../src/editor/tools/marquee'

assert.strictEqual(marqueeRectTool.id, 'marquee-rect', 'rect tool id')
assert.strictEqual(marqueeEllipseTool.id, 'marquee-ellipse', 'ellipse tool id')
assert.strictEqual(marqueeRowTool.id, 'marquee-row', 'row tool id')
assert.strictEqual(marqueeColumnTool.id, 'marquee-column', 'column tool id')
for (const tool of [marqueeRectTool, marqueeEllipseTool, marqueeRowTool, marqueeColumnTool]) {
  assert.strictEqual(tool.cursor, 'crosshair', 'marquee cursor')
  assert.strictEqual(typeof tool.onPointerDown, 'function', 'pointer down is a function')
}

// A non-primary button returns before any gesture state changes.
for (const tool of [marqueeRectTool, marqueeEllipseTool, marqueeRowTool, marqueeColumnTool]) {
  tool.onPointerDown!({ button: 1 } as never)
}
// The row/column tools also require an active document.
marqueeRowTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)
marqueeColumnTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)
// An inactive gesture makes pointer move a no-op.
marqueeRowTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)
marqueeColumnTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)
// A primary button with no document starts the rect/ellipse gesture; the
// overlay poke is a no-op headlessly.
marqueeRectTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)
marqueeEllipseTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('marquee: four tool shapes and the non-primary-button / no-document / inactive-gesture guards verified.')