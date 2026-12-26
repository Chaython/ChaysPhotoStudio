// Headless validation of the pure layer-FX predicates in
// src/editor/engine/layer-fx.ts: hasEnabledFX (does any effect carry enabled)
// and defaultFX (the full ten-effect defaults). applyLayerFX itself needs a
// canvas, so this covers the pure decision surface.
import assert from 'node:assert/strict'
import { hasEnabledFX, defaultFX } from '../src/editor/engine/layer-fx'

const EFFECT_KEYS = [
  'bevelEmboss', 'stroke', 'innerShadow', 'innerGlow', 'satin',
  'colorOverlay', 'gradientOverlay', 'patternOverlay', 'outerGlow', 'dropShadow',
] as const

// hasEnabledFX: null/undefined/empty are false; a single enabled effect is true;
// a disabled effect is false.
assert.strictEqual(hasEnabledFX(null), false, 'null has no enabled FX')
assert.strictEqual(hasEnabledFX(undefined), false, 'undefined has no enabled FX')
assert.strictEqual(hasEnabledFX({}), false, 'an empty FX object has nothing enabled')
assert.strictEqual(hasEnabledFX({ dropShadow: { enabled: true } } as any), true, 'one enabled drop shadow is enough')
assert.strictEqual(hasEnabledFX({ dropShadow: { enabled: false } } as any), false, 'a disabled effect does not count')

// defaultFX: every effect is present and enabled, with stable defaults.
{
  const fx = defaultFX()
  for (const k of EFFECT_KEYS) {
    assert.ok((fx as any)[k], 'defaultFX includes ' + k)
    assert.strictEqual((fx as any)[k].enabled, true, 'defaultFX ' + k + ' is enabled')
  }
  assert.strictEqual((fx as any).dropShadow.angle, 135, 'default drop shadow angle is 135')
  assert.strictEqual((fx as any).dropShadow.blur, 16, 'default drop shadow blur is 16')
  assert.strictEqual(hasEnabledFX(fx), true, 'the default FX set reports enabled')
}

console.log('layer FX predicates: hasEnabledFX and defaultFX verified.')
