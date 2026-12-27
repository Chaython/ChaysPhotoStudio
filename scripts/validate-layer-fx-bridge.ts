// Headless validation of the LayerFX -> LayerEffects bridge in
// src/editor/engine/layer-fx-bridge.ts — parity row 184 follow-through.
import assert from "node:assert/strict"
import { bridgeLayerFXStyle, bridgeLayerFXToEffects } from "../src/editor/engine/layer-fx-bridge"
import { DEFAULT_LAYER_EFFECTS, type LayerEffects } from "../src/editor/plugins/gimp-layer-effects"
import type { LayerFX } from "../src/editor/types"

// --- single style conversion carries enabled and strips it from params ---
{
  const fx: LayerFX = { dropShadow: { enabled: true, color: "#000000", opacity: 75, angle: 120, distance: 5, spread: 0, size: 3, noise: 0, blendMode: "multiply", layerKnocksOutDropShadow: false } as unknown as LayerFX["dropShadow"] }
  const effect = bridgeLayerFXStyle("dropShadow", fx)
  assert.ok(effect)
  assert.strictEqual(effect!.type, "drop-shadow", "kebab-case type")
  assert.strictEqual(effect!.enabled, true, "enabled carried")
  assert.strictEqual("enabled" in effect!.params, false, "enabled stripped from params")
  assert.strictEqual(effect!.params.opacity, 75, "params preserved")
  assert.strictEqual(bridgeLayerFXStyle("stroke", fx), null, "missing style is null")
}

// --- full bridge appends after the existing stack, copies globalLight ---
{
  const existing: LayerEffects = { effects: [{ type: "stroke", enabled: true, params: {} }], globalLight: { angle: 120, altitude: 30 } }
  const fx: LayerFX = {
    dropShadow: { enabled: true, color: "#000000", opacity: 75, angle: 120, distance: 5, spread: 0, size: 3, noise: 0, blendMode: "multiply", layerKnocksOutDropShadow: false } as unknown as LayerFX["dropShadow"],
    innerGlow: { enabled: false, color: "#ff0000", opacity: 50, size: 4, noise: 0 } as unknown as LayerFX["innerGlow"],
  }
  const bridged = bridgeLayerFXToEffects(fx, existing)
  assert.strictEqual(bridged.effects.length, 3, "existing + two styles")
  assert.strictEqual(bridged.effects[0].type, "stroke", "existing kept first")
  assert.strictEqual(bridged.effects[1].type, "inner-glow", "styles appended in key order")
  assert.strictEqual(bridged.effects[1].enabled, false, "disabled style kept disabled")
  assert.strictEqual(bridged.effects[2].type, "drop-shadow", "second style appended")
  assert.deepStrictEqual(bridged.globalLight, { angle: 120, altitude: 30 }, "globalLight copied")
  assert.notStrictEqual(bridged.globalLight, existing.globalLight, "not aliased")
}

// --- null/empty FX yields an independent copy ---
{
  const existing: LayerEffects = { effects: [{ type: "satin", enabled: true, params: {} }], globalLight: { angle: 90, altitude: 45 } }
  const bridged = bridgeLayerFXToEffects(null, existing)
  assert.strictEqual(bridged.effects.length, 1, "stack unchanged")
  assert.notStrictEqual(bridged.effects, existing.effects, "effects copied")
  assert.notStrictEqual(bridged.globalLight, existing.globalLight, "globalLight copied")
}

// --- default stack argument ---
{
  const bridged = bridgeLayerFXToEffects({ stroke: { enabled: true, size: 2, position: "outside", blendMode: "normal", color: "#000000" } as unknown as LayerFX["stroke"] })
  assert.strictEqual(bridged.effects.length, 1, "default stack + one style")
  assert.strictEqual(bridged.effects[0].type, "stroke", "default stack empty")
}

console.log("layer fx bridge: style conversion, stack append, light copy and defaults verified.")