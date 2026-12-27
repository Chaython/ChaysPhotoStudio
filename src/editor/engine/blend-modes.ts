// Pure CPU blend-mode compositing (separable + non-separable W3C/Photoshop
// modes). Operates on sRGB 0-255; base = destination, blend = source. Pure
// math; no canvas/GPU.
import { rgbToHsl, hslToRgb } from '../image-ops/color'

export interface Rgb { r: number; g: number; b: number }

export type SeparableBlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten'
  | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light'
  | 'difference' | 'exclusion'

export type NonSeparableBlendMode = 'hue' | 'saturation' | 'color' | 'luminosity'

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

/** Blend `blend` (source) over `base` (destination) with `mode`. Separable modes
 *  blend per channel; non-separable modes mix HSL components. */
export function blendColors(base: Rgb, blend: Rgb, mode: SeparableBlendMode | NonSeparableBlendMode): Rgb {
  if (mode === 'hue' || mode === 'saturation' || mode === 'color' || mode === 'luminosity') {
    const bh = [0, 0, 0], sh = [0, 0, 0]
    rgbToHsl(base.r, base.g, base.b, bh)
    rgbToHsl(blend.r, blend.g, blend.b, sh)
    let h: number, s: number, l: number
    if (mode === 'hue') { h = sh[0]; s = bh[1]; l = bh[2] }
    else if (mode === 'saturation') { h = bh[0]; s = sh[1]; l = bh[2] }
    else if (mode === 'color') { h = sh[0]; s = sh[1]; l = bh[2] }
    else { h = bh[0]; s = bh[1]; l = sh[2] }
    const out = [0, 0, 0]
    hslToRgb(h, s, l, out)
    return { r: Math.round(out[0]), g: Math.round(out[1]), b: Math.round(out[2]) }
  }
  const n = (v: number) => v / 255
  const out = (v: number) => Math.round(clamp01(v) * 255)
  return {
    r: out(blendChannel(n(base.r), n(blend.r), mode)),
    g: out(blendChannel(n(base.g), n(blend.g), mode)),
    b: out(blendChannel(n(base.b), n(blend.b), mode)),
  }
}
