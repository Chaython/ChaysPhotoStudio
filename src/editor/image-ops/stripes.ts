// Pure diagonal stripe pattern fill (parity: a stripe pattern fill without
// the canvas). Alternates two colours along diagonal (x+y) bands. Pure
// data; no canvas.

/** Fill a w*h opaque RGBA buffer with diagonal stripes of `thickness` pixels
 *  alternating `a` and `b` by (x+y)/thickness parity; null for non-positive
 *  dimensions or thickness. A thickness covering the whole buffer yields a
 *  single `a` stripe. */
export function stripesPixels(w: number, h: number, thickness: number, a: readonly [number, number, number], b: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h), t = Math.floor(thickness)
  if (!(sw > 0 && sh > 0 && t > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const col = (Math.floor((x + y) / t) & 1) === 0 ? a : b
      const i = (y * sw + x) * 4
      out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2]; out[i + 3] = 255
    }
  }
  return out
}
