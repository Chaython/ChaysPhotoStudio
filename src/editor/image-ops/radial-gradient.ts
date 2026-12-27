// Pure radial gradient generation (parity: radial gradient fills without the
// canvas). Generates a circular gradient from a centre point into an RGBA
// buffer. Pure data; no canvas.

/** Generate a radial gradient from `from` (centre) to `to` (edge) with the
 *  given radius into a w*h opaque RGBA buffer; null for non-positive
 *  dimensions or a non-positive radius. Pixels beyond the radius take the
 *  edge colour; the centre takes the centre colour. */
export function radialGradientPixels(w: number, h: number, cx: number, cy: number, radius: number, from: readonly [number, number, number], to: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h), r = radius
  if (!(sw > 0 && sh > 0 && r > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy))
      const t = Math.max(0, Math.min(1, d / r))
      const i = (y * sw + x) * 4
      out[i] = from[0] + (to[0] - from[0]) * t
      out[i + 1] = from[1] + (to[1] - from[1]) * t
      out[i + 2] = from[2] + (to[2] - from[2]) * t
      out[i + 3] = 255
    }
  }
  return out
}
