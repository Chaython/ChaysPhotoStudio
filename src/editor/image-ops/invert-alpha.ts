// Pure alpha inversion (parity: inverting a buffer's alpha channel without
// the canvas). RGB is preserved; alpha becomes 255 - sourceAlpha. Pure
// data; no canvas.

/** Invert the alpha channel of an RGBA buffer into a new buffer, preserving
 *  RGB; null for an empty buffer or a length not divisible by 4. */
export function invertAlphaPixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = pixels[i]
    out[i + 1] = pixels[i + 1]
    out[i + 2] = pixels[i + 2]
    out[i + 3] = 255 - pixels[i + 3]
  }
  return out
}
