// Pure layer-style apply-to-layer (parity line 184: style apply-to-layer).
// Merges a saved style onto a target effect stack: the style effects append
// after the target effects (target positions preserved) and the style global
// light replaces the target light unless useStyleLight is false. Returns a
// fresh stack; inputs are never mutated. Pure data; no canvas.
import type { LayerEffects } from '../plugins/gimp-layer-effects'

/** Apply a saved style onto a target effect stack. */
export function applyLayerStyle(target: LayerEffects, style: LayerEffects, useStyleLight = true): LayerEffects {
  return {
    globalLight: { ...(useStyleLight ? style.globalLight : target.globalLight) },
    effects: [
      ...target.effects.map(e => ({ ...e, params: { ...e.params } })),
      ...style.effects.map(e => ({ ...e, params: { ...e.params } })),
    ],
  }
}
