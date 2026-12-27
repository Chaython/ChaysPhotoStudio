// Pure box blur (parity: blur without the canvas). Uniform box blur over an
// RGBA buffer with edge clamping. Pure data; no canvas.

/** Box-blur an RGBA buffer with a square kernel of radius `radius` (0 = copy,
 *  channels averaged over the clamped neighbourhood); null for non-positive
 *  dimensions or a buffer shorter than w*h*4. */
export function boxBlurPixels(pixels: Uint8ClampedArray, w: number, h: number, radius: number): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || pixels.length < sw * sh * 4) return null
  const r = Math.max(0, Math.floor(radius))
  const out = new Uint8ClampedArray(pixels.length)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      let sr = 0, sg = 0, sb = 0, sa = 0, n = 0
      for (let dy = -r; dy <= r; dy++) {
        const yy = Math.max(0, Math.min(sh - 1, y + dy))
        for (let dx = -r; dx <= r; dx++) {
          const xx = Math.max(0, Math.min(sw - 1, x + dx))
          const i = (yy * sw + xx) * 4
          sr += pixels[i]; sg += pixels[i + 1]; sb += pixels[i + 2]; sa += pixels[i + 3]; n++
        }
      }
      const o = (y * sw + x) * 4
      out[o] = sr / n; out[o + 1] = sg / n; out[o + 2] = sb / n; out[o + 3] = sa / n
    }
  }
  return out
}
