// Pure buffer composite (parity: alpha compositing two RGBA buffers without
// the canvas). Blends a source buffer over a destination with a W3C blend
// mode and source-over alpha compositing. Pure data; no canvas.

import { blendColors, type SeparableBlendMode, type NonSeparableBlendMode } from '../engine/blend-modes'

/** Composite `src` over `dst` (both w*h*4 RGBA) with blend mode `mode` and
 *  source-over alpha compositing; null for a non-multiple-of-4 length or a
 *  length mismatch. Returns a new buffer; inputs are never mutated. An opaque
 *  source reproduces the blended source; a transparent source keeps dst. */
export function compositePixels(
  dst: Uint8ClampedArray, src: Uint8ClampedArray,
  mode: SeparableBlendMode | NonSeparableBlendMode,
): Uint8ClampedArray | null {
  if (dst.length === 0 || dst.length % 4 !== 0 || dst.length !== src.length) return null
  const out = new Uint8ClampedArray(dst.length)
  for (let i = 0; i < dst.length; i += 4) {
    const as = src[i + 3] / 255, ad = dst[i + 3] / 255
    const bc = blendColors(
      { r: dst[i], g: dst[i + 1], b: dst[i + 2] },
      { r: src[i], g: src[i + 1], b: src[i + 2] },
      mode,
    )
    const outA = as + ad * (1 - as)
    const o = i
    if (outA <= 0) { out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0; continue }
    out[o] = (bc.r * as + dst[i] * ad * (1 - as)) / outA
    out[o + 1] = (bc.g * as + dst[i + 1] * ad * (1 - as)) / outA
    out[o + 2] = (bc.b * as + dst[i + 2] * ad * (1 - as)) / outA
    out[o + 3] = outA * 255
  }
  return out
}
