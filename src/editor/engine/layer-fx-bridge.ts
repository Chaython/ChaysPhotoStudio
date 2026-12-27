// Pure LayerFX -> LayerEffects bridge (parity row 184 — the
// "apply-to-layer UI wiring remains" gap). Converts the layer-styles
// dialog's typed LayerFX model into the plugin stack's LayerEffect entries
// (kebab-case types, params record) so a saved style can be applied through
// LayerEffectsManager/applyLayerStyle. Pure data; no canvas.
import type { LayerFX } from '../types'
import {
  DEFAULT_LAYER_EFFECTS,
  type LayerEffect, type LayerEffectType, type LayerEffects,
} from '../plugins/gimp-layer-effects'

const FX_TYPE_BY_KEY: Record<keyof LayerFX, LayerEffectType> = {
  bevelEmboss: 'bevel-emboss',
  stroke: 'stroke',
  innerShadow: 'inner-shadow',
  innerGlow: 'inner-glow',
  satin: 'satin',
  colorOverlay: 'color-overlay',
  gradientOverlay: 'gradient-overlay',
  patternOverlay: 'pattern-overlay',
  outerGlow: 'outer-glow',
  dropShadow: 'drop-shadow',
}

/** Convert one LayerFX style into a LayerEffect entry (enabled flag carried
 *  through, params exclude it); missing styles yield null. */
export function bridgeLayerFXStyle(key: keyof LayerFX, fx: LayerFX): LayerEffect | null {
  const style = fx[key]
  if (!style || typeof style !== 'object') return null
  const enabled = (style as { enabled?: boolean }).enabled === true
  const params: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(style as unknown as Record<string, unknown>)) {
    if (k !== 'enabled') params[k] = v
  }
  return { type: FX_TYPE_BY_KEY[key], enabled, params }
}

/** Bridge a full LayerFX into the plugin stack: present styles append as
 *  LayerEffect entries after the existing stack (order preserved) and the
 *  existing globalLight is copied, never aliased. Null/empty FX yields an
 *  independent copy of the stack. */
export function bridgeLayerFXToEffects(
  fx: LayerFX | null | undefined,
  existing: LayerEffects = DEFAULT_LAYER_EFFECTS,
): LayerEffects {
  const added: LayerEffect[] = []
  if (fx) {
    for (const key of Object.keys(FX_TYPE_BY_KEY) as Array<keyof LayerFX>) {
      const effect = bridgeLayerFXStyle(key, fx)
      if (effect) added.push(effect)
    }
  }
  return {
    effects: [...existing.effects, ...added],
    globalLight: { ...existing.globalLight },
  }
}
