// Headless validation of the color-sampler tool in
// src/editor/tools/color-sampler.ts: the tool shape and the guards that run
// without an engine (non-primary button, no drag, Escape with no selection).
import assert from 'node:assert/strict'
import { colorSamplerTool } from '../src/editor/tools/color-sampler'

assert.strictEqual(colorSamplerTool.id, 'color-sampler', 'the tool id')
assert.strictEqual(colorSamplerTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof colorSamplerTool.onPointerDown, 'function', 'pointer down is a function')
assert.strictEqual(typeof colorSamplerTool.onPointerMove, 'function', 'pointer move is a function')

// A non-primary button returns before any sampler hit test.
colorSamplerTool.onPointerDown!({ button: 1 } as never)
// Without a drag, pointer move is a no-op and pointer up clears nothing.
colorSamplerTool.onPointerMove!({ button: 0, docX: 10, docY: 10 } as never)
colorSamplerTool.onPointerUp!({} as never)
// Escape with no selection and no drag is not handled.
assert.strictEqual(colorSamplerTool.onKeyDown!({ key: 'Escape' } as never), false, 'Escape without a selection is unhandled')

console.log('color-sampler: tool shape and the non-primary-button / no-drag / Escape guards verified.')