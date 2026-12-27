// Pure vignette (parity: a radial edge-darkening effect without the
// canvas). Darkens pixels by their normalized distance from the centre —
// the centre is untouched, the corners are darkened most. Pure data; no
// canvas.

/** Apply a vignette of `strength` (0 = none, 1 = corners fully darkened) to
 *  a w*h RGBA buffer: each pixel's RGB is scaled by 1 - strength*t^2 where t
 *  is its distance from the centre over the centre-to-corner distance (alpha
 *  preserved); null for non-positive dimensions. strength 0 reproduces the
 *  source. */
export function vignettePixels(src: Uint8ClampedArray, w: number, h: number, strength: number): Uint8ClampedArray | null {
  if (src.length === 0 || src.length % 4 !== 0) return null
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || src.length < sw * sh * 4) return null
  const s = Math.max(0, Math.min(1, strength))
  const cx = (sw - 1) / 2, cy = (sh - 1) / 2
  const maxDist = Math.sqrt(cx * cx + cy * cy) || 1
  const out = new Uint8ClampedArray(src.length)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const o = (y * sw + x) * 4
      const dist = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy))
      const t = dist / maxDist
      const f = 1 - s * t * t
      out[o] = src[o] * f
      out[o + 1] = src[o + 1] * f
      out[o + 2] = src[o + 2] * f
      out[o + 3] = src[o + 3]
    }
  }
  return out
}
