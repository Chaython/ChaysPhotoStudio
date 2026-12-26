// Headless validation of the shape/blend preset tables in
// src/editor/constants/tools.ts (SHAPE_PRESETS, BLEND_MODES, BLEND_GCO). Pure
// data; validate-tools.ts covers the separate TOOL_CYCLES/TOOL_DEFS.
import assert from 'node:assert/strict'
import { SHAPE_PRESETS, CUSTOM_SHAPE_PRESETS, BLEND_MODES, BLEND_GCO, ADJUSTMENT_ICONS } from '../src/editor/constants/tools'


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

// CUSTOM_SHAPE_PRESETS reuses the shared gallery; every entry exists in SHAPE_PRESETS.
{
  assert.strictEqual(CUSTOM_SHAPE_PRESETS.length, 12, 'custom shape count')
  assert.ok(CUSTOM_SHAPE_PRESETS.every(s => SHAPE_PRESETS.some(b => b.id === s.id)), 'custom shapes exist in the gallery')
  assert.strictEqual(CUSTOM_SHAPE_PRESETS[0].id, 'rect', 'first custom shape')
}

// ADJUSTMENT_ICONS maps adjustment types to icon names.
assert.strictEqual(typeof ADJUSTMENT_ICONS, 'object', 'adjustment icons is an object')
assert.strictEqual(Object.keys(ADJUSTMENT_ICONS).length, 21, 'adjustment icon count')

console.log('tools: SHAPE_PRESETS gallery, CUSTOM_SHAPE_PRESETS reuse, BLEND_MODES/BLEND_GCO, and ADJUSTMENT_ICONS verified.')
