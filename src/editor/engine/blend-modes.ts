// Pure CPU blend-mode compositing (the separable W3C/Photoshop modes). Operates
// on sRGB 0-255; base = destination, blend = source. Pure math; no canvas/GPU.
export interface Rgb { r: number; g: number; b: number }

export type SeparableBlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten'
  | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light'
  | 'difference' | 'exclusion'

function clamp01(v: number): number { return Math.max(0, Math.min(1, v)) }

function blendChannel(cb: number, cs: number, mode: SeparableBlendMode): number {
  switch (mode) {
    case 'normal': return cs
    case 'multiply': return cb * cs
    case 'screen': return 1 - (1 - cb) * (1 - cs)
    case 'darken': return Math.min(cb, cs)
    case 'lighten': return Math.max(cb, cs)
    case 'color-dodge': return cs >= 1 ? 1 : clamp01(cb / (1 - cs))
    case 'color-burn': return cs <= 0 ? 0 : clamp01(1 - (1 - cb) / cs)
    case 'overlay': return cs <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs)
    case 'hard-light': return cb <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs)
    case 'soft-light':
      return cs <= 0.5
        ? cb - (1 - 2 * cs) * cb * (1 - cb)
        : cb + (2 * cs - 1) * (Math.sqrt(cb) - cb)
    case 'difference': return Math.abs(cb - cs)
    case 'exclusion': return cb + cs - 2 * cb * cs
  }
}

/** Blend `blend` (source) over `base` (destination) per channel with `mode`. */
export function blendColors(base: Rgb, blend: Rgb, mode: SeparableBlendMode): Rgb {
  const n = (v: number) => v / 255
  const out = (v: number) => Math.round(clamp01(v) * 255)
  return {
    r: out(blendChannel(n(base.r), n(blend.r), mode)),
    g: out(blendChannel(n(base.g), n(blend.g), mode)),
    b: out(blendChannel(n(base.b), n(blend.b), mode)),
  }
}
