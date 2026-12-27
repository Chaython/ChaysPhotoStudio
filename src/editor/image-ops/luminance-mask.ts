// Pure luminance mask (parity: turning image luminance into a mask without
// the canvas). Produces a white buffer whose alpha is the Rec.601 luminance
// of the source — a luminance-based selection/mask. Pure data; no canvas.

/** Build a luminance mask from an RGBA buffer: each output pixel is white
 *  (255,255,255) with alpha = Rec.601 luminance of the source pixel; null for
 *  an empty buffer or a non-multiple-of-4 length. */
export function luminanceMaskPixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]
    out[i] = 255; out[i + 1] = 255; out[i + 2] = 255; out[i + 3] = lum
  }
  return out
}
