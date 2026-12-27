// Pure dodge/burn (parity: the dodge and burn retouch tools without the
// canvas). Brightens (dodge) or darkens (burn) pixels within a radial
// falloff. Pure data; no canvas.

/** Dodge (amount > 0, brighten toward white) or burn (amount < 0, darken
 *  toward black) pixels within `radius` of (cx, cy) in a w*h RGBA buffer
 *  with a linear falloff (alpha preserved); null for an empty buffer, a
 *  non-multiple-of-4 length, a non-positive radius, or a buffer shorter than
 *  w*h*4. amount 0 and pixels beyond the radius are unchanged. */
export function dodgeBurnPixels(pixels: Uint8ClampedArray, w: number, h: number, cx: number, cy: number, radius: number, amount: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0 && radius > 0) || pixels.length < sw * sh * 4) return null
  const amt = Math.max(-1, Math.min(1, amount))
  const out = new Uint8ClampedArray(pixels.length)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const o = (y * sw + x) * 4
      const dist = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy))
      const f = Math.max(0, Math.min(1, 1 - dist / radius))
      const k = amt * f
      if (k > 0) {
        out[o] = pixels[o] + (255 - pixels[o]) * k
        out[o + 1] = pixels[o + 1] + (255 - pixels[o + 1]) * k
        out[o + 2] = pixels[o + 2] + (255 - pixels[o + 2]) * k
      } else if (k < 0) {
        out[o] = pixels[o] * (1 + k)
        out[o + 1] = pixels[o + 1] * (1 + k)
        out[o + 2] = pixels[o + 2] * (1 + k)
      } else {
        out[o] = pixels[o]; out[o + 1] = pixels[o + 1]; out[o + 2] = pixels[o + 2]
      }
      out[o + 3] = pixels[o + 3]
    }
  }
  return out
}
