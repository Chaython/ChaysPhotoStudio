// Headless validation of the measurement guards in src/editor/tools/measure.ts:
// with no active document the measurement tools refuse instead of touching the
// engine state.
import assert from 'node:assert/strict'
import { saveCurrentMeasurement, hasCurrentMeasurement, clearCurrentMeasurement, refreshMeasurementReadout, measureTool } from '../src/editor/tools/measure'

assert.strictEqual(saveCurrentMeasurement(), null, 'saving without a drawing refuses')
assert.strictEqual(hasCurrentMeasurement(), false, 'no measurement exists headlessly')

// clearCurrentMeasurement is a no-op with no segments to clear.
clearCurrentMeasurement()
assert.strictEqual(hasCurrentMeasurement(), false, 'clearing an empty measurement stays false')

// refreshMeasurementReadout publishes through window — browser-only.
assert.throws(() => refreshMeasurementReadout(), /window is not defined/, 'the readout publish needs a browser window')

// The measure tool shape and its headless guards.
assert.strictEqual(measureTool.id, 'measure', 'the tool id')
assert.strictEqual(measureTool.cursor, 'crosshair', 'the cursor')
assert.strictEqual(typeof measureTool.onPointerDown, 'function', 'pointer down is a function')
// A non-primary button returns before any measurement state changes.
measureTool.onPointerDown!({ button: 1 } as never)
// A primary button with no document returns before measuring.
measureTool.onPointerDown!({ button: 0, docX: 10, docY: 10 } as never)

console.log('measure: save refuses, clear is a no-op with no segments, the readout publish needs a browser window, and the tool guards verified.')