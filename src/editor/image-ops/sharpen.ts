// Pure sharpen (parity: the Sharpen filter without the canvas). Unsharp
// masking: adds the difference between each pixel and its 3x3 edge-clamped
// box-blurred neighbourhood, scaled by an amount. Pure data; no canvas.

/** Sharpen an RGBA buffer by `amount` (default 1) via unsharp masking against
 *  a 3x3 edge-clamped box blur; null for non-positive dimensions or a buffer
 *  shorter than w*h*4. amount 0 reproduces the source. */
export function sharpenPixels(pixels: Uint8ClampedArray, w: number, h: number, amount = 1): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || pixels.length < sw * sh * 4) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      let sr = 0, sg = 0, sb = 0, n = 0
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.max(0, Math.min(sh - 1, y + dy))
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.max(0, Math.min(sw - 1, x + dx))
          const i = (yy * sw + xx) * 4
          sr += pixels[i]; sg += pixels[i + 1]; sb += pixels[i + 2]; n++
        }
      }
      const o = (y * sw + x) * 4
      out[o] = pixels[o] + amount * (pixels[o] - sr / n)
      out[o + 1] = pixels[o + 1] + amount * (pixels[o + 1] - sg / n)
      out[o + 2] = pixels[o + 2] + amount * (pixels[o + 2] - sb / n)
      out[o + 3] = pixels[o + 3]
    }
  }
  return out
}
