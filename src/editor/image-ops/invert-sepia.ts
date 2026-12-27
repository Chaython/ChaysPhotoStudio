// Pure colour inversions (parity: Invert / Sepia adjustments without the
// canvas). Negates RGB channels and applies the classic sepia tone matrix.
// Pure data; no canvas.

/** Negate the RGB channels of an RGBA buffer (alpha preserved); null for an
 *  empty buffer or a non-multiple-of-4 length. */
export function invertPixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = 255 - pixels[i]; out[i + 1] = 255 - pixels[i + 1]; out[i + 2] = 255 - pixels[i + 2]; out[i + 3] = pixels[i + 3]
  }
  return out
}

/** Apply the classic sepia tone matrix to RGB (alpha preserved); null for an
 *  empty buffer or a non-multiple-of-4 length. */
export function sepiaPixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2]
    out[i] = 0.393 * r + 0.769 * g + 0.189 * b
    out[i + 1] = 0.349 * r + 0.686 * g + 0.168 * b
    out[i + 2] = 0.272 * r + 0.534 * g + 0.131 * b
    out[i + 3] = pixels[i + 3]
  }
  return out
}
