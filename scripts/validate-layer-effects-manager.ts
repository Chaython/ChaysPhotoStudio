// Headless validation of LayerEffectsManager in
// src/editor/plugins/gimp-layer-effects.ts — the layer-style effect stack:
// per-type effect instances (setEffect upserts one per type), stack order,
// the enabled flag, removeEffect, the shared global light, wholesale
// setEffects replacement and the subscribe/notify change channel. Covers the
// multiple-layer-effects parity acceptance (order + enabled + serialization state).
import assert from 'node:assert/strict'
import { LayerEffectsManager, DEFAULT_LAYER_EFFECTS } from '../src/editor/plugins/gimp-layer-effects'

const mgr = new LayerEffectsManager()

// --- initial state mirrors the defaults ---
assert.deepStrictEqual(mgr.getEffects().effects, [], 'starts with no effects')
assert.strictEqual(mgr.getEffects().globalLight.angle, 120, 'default light angle')
assert.strictEqual(mgr.getEffects().globalLight.altitude, 30, 'default light altitude')

// --- add effects, order preserved ---
mgr.setEffect('drop-shadow', { color: '#000000', opacity: 75 })
mgr.setEffect('stroke', { color: '#ff0000', width: 4 })
mgr.setEffect('outer-glow', { size: 12 })
assert.deepStrictEqual(mgr.getEffects().effects.map(e => e.type), ['drop-shadow', 'stroke', 'outer-glow'], 'effect order is insertion order')
assert.strictEqual(mgr.getEffects().effects[0]!.enabled, true, 'setEffect defaults enabled true')
assert.deepStrictEqual(mgr.getEffects().effects[0]!.params, { color: '#000000', opacity: 75 }, 'params stored verbatim')

// --- setEffect upserts one instance per type (no duplicates) ---
mgr.setEffect('drop-shadow', { color: '#123456', opacity: 50 }, false)
assert.strictEqual(mgr.getEffects().effects.filter(e => e.type === 'drop-shadow').length, 1, 'one drop-shadow instance')
assert.strictEqual(mgr.getEffects().effects[0]!.enabled, false, 're-set disables the effect')
assert.strictEqual(mgr.getEffects().effects[0]!.params.color, '#123456', 're-set replaces params')
assert.deepStrictEqual(mgr.getEffects().effects.map(e => e.type), ['drop-shadow', 'stroke', 'outer-glow'], 'upsert keeps position')

// --- removeEffect ---
mgr.removeEffect('stroke')
assert.deepStrictEqual(mgr.getEffects().effects.map(e => e.type), ['drop-shadow', 'outer-glow'], 'stroke removed')
mgr.removeEffect('nonexistent-type' as never)
assert.deepStrictEqual(mgr.getEffects().effects.map(e => e.type), ['drop-shadow', 'outer-glow'], 'removing an absent type is a no-op')

// --- global light ---
mgr.setGlobalLight(200, 45)
assert.strictEqual(mgr.getEffects().globalLight.angle, 200, 'light angle updated')
assert.strictEqual(mgr.getEffects().globalLight.altitude, 45, 'light altitude updated')

// --- subscribe/notify change channel ---
let count = 0
const unsub = mgr.subscribe(() => { count++ })
mgr.setEffect('satin', {})
assert.strictEqual(count, 1, 'setEffect notifies')
mgr.setGlobalLight(10, 10)
assert.strictEqual(count, 2, 'setGlobalLight notifies')
mgr.removeEffect('satin')
assert.strictEqual(count, 3, 'removeEffect notifies')
unsub()
mgr.setEffect('bevel-emboss', {})
assert.strictEqual(count, 3, 'unsubscribed listener is not called')

// --- wholesale setEffects replacement ---
mgr.setEffects({ globalLight: { angle: 90, altitude: 60 }, effects: [{ type: 'inner-shadow', enabled: true, params: { depth: 3 } }] })
assert.deepStrictEqual(mgr.getEffects().effects.map(e => e.type), ['inner-shadow'], 'setEffects replaces the stack')
assert.strictEqual(mgr.getEffects().globalLight.angle, 90, 'setEffects replaces the light')

// --- DEFAULT_LAYER_EFFECTS is not mutated by manager use ---
assert.deepStrictEqual(DEFAULT_LAYER_EFFECTS.effects, [], 'the shared default stays empty')

// --- multiple instances per effect type (parity: multi-instance FX) ---
mgr.setEffects({ globalLight: { angle: 120, altitude: 30 }, effects: [] })
const i0 = mgr.addEffect('drop-shadow', { distance: 3 })
const i1 = mgr.addEffect('drop-shadow', { distance: 8 }, false)
assert.strictEqual(i0, 0)
assert.strictEqual(i1, 1)
assert.strictEqual(mgr.getEffects().effects.filter(e => e.type === 'drop-shadow').length, 2, 'two drop-shadow instances')
assert.deepStrictEqual(mgr.getEffects().effects.map(e => e.enabled), [true, false], 'per-instance enabled')
// setEffect still upserts the first instance of the type
mgr.setEffect('drop-shadow', { distance: 5 })
assert.deepStrictEqual(mgr.getEffects().effects.map(e => e.params.distance), [5, 8], 'setEffect updates the first instance only')
// indexed removal removes exactly one instance
mgr.removeEffect('drop-shadow', 0)
assert.strictEqual(mgr.getEffects().effects.length, 1, 'indexed remove removes one instance')
assert.deepStrictEqual(mgr.getEffects().effects[0]!.params, { distance: 8 }, 'survivor is the second instance')
// type-wide removal still removes all instances of the type
mgr.addEffect('stroke', { size: 2 })
mgr.addEffect('stroke', { size: 4 })
mgr.removeEffect('stroke')
assert.strictEqual(mgr.getEffects().effects.length, 1, 'type-wide remove clears all stroke instances')

console.log('layer effects manager: per-type upsert, multi-instance add/indexed remove, stack order, enabled flag, global light, subscribe/notify and wholesale replacement verified.')
