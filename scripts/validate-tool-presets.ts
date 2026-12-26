// Headless validation of the shape/blend preset tables in
// src/editor/constants/tools.ts (SHAPE_PRESETS, BLEND_MODES, BLEND_GCO). Pure
// data; validate-tools.ts covers the separate TOOL_CYCLES/TOOL_DEFS.
import assert from 'node:assert/strict'
import { SHAPE_PRESETS, BLEND_MODES, BLEND_GCO } from '../src/editor/constants/tools'

// SHAPE_PRESETS is the shared shape gallery; the star preset carries sides/inset.
{
  assert.strictEqual(SHAPE_PRESETS.length, 23, 'shape preset count')
  assert.strictEqual(SHAPE_PRESETS[0].id, 'line', 'first shape is line')
  const star = SHAPE_PRESETS.find(s => s.id === 'star')
  assert.strictEqual(star?.sides, 5, 'star sides')
  assert.strictEqual(star?.starInset, 45, 'star inset')
}

// BLEND_MODES lists the blend modes with their canvas composite operations.
{
  assert.strictEqual(BLEND_MODES.length, 25, 'blend mode count')
  assert.strictEqual(BLEND_MODES[0].value, 'normal', 'first mode is normal')
  assert.strictEqual(BLEND_MODES.find(b => b.value === 'linear-dodge')?.gco, 'lighter', 'linear-dodge gco')
}

// BLEND_GCO is derived from BLEND_MODES; modes without a gco map to undefined.
assert.strictEqual(BLEND_GCO['normal'], 'source-over', 'normal gco')
assert.strictEqual(BLEND_GCO['linear-dodge'], 'lighter', 'linear-dodge gco')
assert.strictEqual(BLEND_GCO['subtract'], undefined, 'subtract has no gco')

console.log('tools: SHAPE_PRESETS gallery, BLEND_MODES list, and BLEND_GCO mapping verified.')