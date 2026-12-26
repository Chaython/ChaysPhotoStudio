// Headless validation of MEASUREMENT_PRESETS in
// src/editor/plugins/gimp-measurement-tools.ts — a pure unit/dpi/decimals table
// for the measurement tools. createMeasurementUI is UI-bound and skipped.
import assert from 'node:assert/strict'
import { MEASUREMENT_PRESETS } from '../src/editor/plugins/gimp-measurement-tools'

assert.deepStrictEqual(Object.keys(MEASUREMENT_PRESETS), ['print', 'web', 'print-cm', 'architecture', 'engineering'], 'preset keys')
{
  assert.deepStrictEqual(MEASUREMENT_PRESETS['print'], { unit: 'mm', dpi: 300, decimals: 2 }, 'print preset')
  assert.deepStrictEqual(MEASUREMENT_PRESETS['web'], { unit: 'px', dpi: 72, decimals: 0 }, 'web preset')
  assert.deepStrictEqual(MEASUREMENT_PRESETS['engineering'], { unit: 'in', dpi: 300, decimals: 4 }, 'engineering preset')
  assert.deepStrictEqual(MEASUREMENT_PRESETS['print-cm'], { unit: 'cm', dpi: 300, decimals: 1 }, 'print-cm preset')
  assert.deepStrictEqual(MEASUREMENT_PRESETS['architecture'], { unit: 'mm', dpi: 300, decimals: 3 }, 'architecture preset')
}

console.log('measurement-tools: MEASUREMENT_PRESETS unit/dpi/decimals table verified.')