// Headless validation of layer-style import/export in
// src/editor/plugins/gimp-layer-effects.ts — the style import/export primitive parity
// line 184 lists as remaining. Covers a byte-stable export/import round trip, the
// valid-type set and rejection of malformed styles so a corrupt stack never reaches
// the renderer. Pure, headless.
import assert from 'node:assert/strict'
import {
  exportLayerStyleJSON,
  importLayerStyleJSON,
  LAYER_EFFECT_TYPES,
  type LayerEffects,
} from '../src/editor/plugins/gimp-layer-effects'

// --- the valid-type set ---
assert.strictEqual(LAYER_EFFECT_TYPES.length, 12, 'twelve effect types')
assert.strictEqual(new Set(LAYER_EFFECT_TYPES).size, 12, 'effect types are unique')

const style: LayerEffects = {
  globalLight: { angle: 120, altitude: 30 },
  effects: [
    { type: 'drop-shadow', enabled: true, params: { color: '#000000', opacity: 75, distance: 5 } },
    { type: 'outer-glow', enabled: false, params: { size: 10 } },
  ],
}

// --- byte-stable export ---
const json = exportLayerStyleJSON(style)
assert.strictEqual(exportLayerStyleJSON(style), json, 'export is byte-stable')

// --- round trip preserves the style ---
const back = importLayerStyleJSON(json)
assert.ok(back !== null, 'round trip imports')
assert.deepStrictEqual(back, style, 'round trip preserves global light and effect stack')

// --- valid hand-built JSON ---
const hand = JSON.stringify(style)
assert.deepStrictEqual(importLayerStyleJSON(hand), style, 'hand-built JSON imports')

// --- empty effect stack is valid ---
assert.deepStrictEqual(importLayerStyleJSON(JSON.stringify({ globalLight: { angle: 0, altitude: 0 }, effects: [] })),
  { globalLight: { angle: 0, altitude: 0 }, effects: [] }, 'empty stack imports')

// --- malformed styles are rejected ---
assert.strictEqual(importLayerStyleJSON('not json'), null, 'invalid JSON rejected')
assert.strictEqual(importLayerStyleJSON('[]'), null, 'array root rejected')
assert.strictEqual(importLayerStyleJSON('null'), null, 'null root rejected')
assert.strictEqual(importLayerStyleJSON('{"effects":[]}'), null, 'missing global light rejected')
assert.strictEqual(importLayerStyleJSON('{"globalLight":{"angle":"x","altitude":30},"effects":[]}'), null, 'non-finite angle rejected')
assert.strictEqual(importLayerStyleJSON('{"globalLight":{"angle":120,"altitude":30}}'), null, 'missing effects rejected')
assert.strictEqual(importLayerStyleJSON('{"globalLight":{"angle":120,"altitude":30},"effects":{}}'), null, 'non-array effects rejected')
assert.strictEqual(importLayerStyleJSON('{"globalLight":{"angle":120,"altitude":30},"effects":[{"type":"nope","enabled":true,"params":{}}]}'), null, 'unknown effect type rejected')
assert.strictEqual(importLayerStyleJSON('{"globalLight":{"angle":120,"altitude":30},"effects":[{"type":"stroke","enabled":"yes","params":{}}]}'), null, 'non-boolean enabled rejected')
assert.strictEqual(importLayerStyleJSON('{"globalLight":{"angle":120,"altitude":30},"effects":[{"type":"stroke","enabled":true,"params":[]}]}'), null, 'array params rejected')
assert.strictEqual(importLayerStyleJSON('{"globalLight":{"angle":120,"altitude":30},"effects":[null]}'), null, 'null effect entry rejected')

console.log('layer style import/export: byte-stable export, round trip, valid hand-built and empty-stack import, twelve-type set and malformed-style rejection verified.')