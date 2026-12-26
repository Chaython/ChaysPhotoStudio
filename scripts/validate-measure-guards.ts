// Headless validation of the measurement guards in src/editor/tools/measure.ts:
// with no active document the measurement tools refuse instead of touching the
// engine state.
import assert from 'node:assert/strict'
import { saveCurrentMeasurement, hasCurrentMeasurement } from '../src/editor/tools/measure'

assert.strictEqual(saveCurrentMeasurement(), null, 'saving without a drawing refuses')
assert.strictEqual(hasCurrentMeasurement(), false, 'no measurement exists headlessly')

console.log('measure: saveCurrentMeasurement refuses and hasCurrentMeasurement reports false without an active document.')