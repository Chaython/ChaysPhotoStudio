// Headless validation of applyLayerStyle in src/editor/engine/layer-style-apply.ts
// — layer-style apply-to-layer (parity line 184). Pure data; no canvas.
import assert from 'node:assert/strict'
import { applyLayerStyle } from '../src/editor/engine/layer-style-apply'
import type { LayerEffects } from '../src/editor/plugins/gimp-layer-effects'

const target: LayerEffects = {
  globalLight: { angle: 120, altitude: 30 },
  effects: [{ type: 'stroke', enabled: true, params: { size: 3 } }],
}
const style: LayerEffects = {
  globalLight: { angle: 200, altitude: 45 },
  effects: [{ type: 'drop-shadow', enabled: true, params: { distance: 5 } }, { type: 'outer-glow', enabled: false, params: { size: 10 } }],
}

// --- style effects append after target effects; light replaced by default ---
{
  const out = applyLayerStyle(target, style)
  assert.deepStrictEqual(out.effects.map(e => e.type), ['stroke', 'drop-shadow', 'outer-glow'])
  assert.strictEqual(out.globalLight.angle, 200, 'style light wins by default')
  assert.strictEqual(out.globalLight.altitude, 45)
}

// --- useStyleLight false keeps the target light ---
{
  const out = applyLayerStyle(target, style, false)
  assert.strictEqual(out.globalLight.angle, 120, 'target light kept')
}

// --- inputs are never mutated; result is independent ---
{
  const out = applyLayerStyle(target, style)
  out.effects[1]!.params.distance = 99
  out.globalLight.angle = 1
  assert.strictEqual(style.effects[0]!.params.distance, 5, 'style params untouched')
  assert.strictEqual(style.globalLight.angle, 200, 'style light untouched')
  assert.strictEqual(target.effects.length, 1, 'target stack untouched')
}

// --- empty style is a copy of the target ---
{
  const out = applyLayerStyle(target, { globalLight: { angle: 0, altitude: 0 }, effects: [] })
  assert.deepStrictEqual(out.effects.map(e => e.type), ['stroke'])
  assert.strictEqual(out.globalLight.angle, 0, 'empty style still replaces light by default')
}

console.log('layer style apply: append order, light replacement toggle, immutability and empty-style copy verified.')
