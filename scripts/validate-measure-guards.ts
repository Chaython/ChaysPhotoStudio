// Headless validation of the measurement guards in src/editor/tools/measure.ts:
// with no active document the measurement tools refuse instead of touching the
// engine state.
import assert from 'node:assert/strict'
import { saveCurrentMeasurement, hasCurrentMeasurement, clearCurrentMeasurement, refreshMeasurementReadout } from '../src/editor/tools/measure'

assert.strictEqual(saveCurrentMeasurement(), null, 'saving without a drawing refuses')
assert.strictEqual(hasCurrentMeasurement(), false, 'no measurement exists headlessly')

// clearCurrentMeasurement is a no-op with no segments to clear.
clearCurrentMeasurement()
assert.strictEqual(hasCurrentMeasurement(), false, 'clearing an empty measurement stays false')

// refreshMeasurementReadout publishes through window — browser-only.
assert.throws(() => refreshMeasurementReadout(), /window is not defined/, 'the readout publish needs a browser window')

console.log('measure: save refuses, clear is a no-op with no segments, and the readout publish needs a browser window.')