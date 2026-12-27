// Pure histogram equalization (parity: the Equalize / auto-levels operation
// without the canvas). Builds a luminance histogram, derives a CDF-based LUT,
// and maps every channel through it. Pure data; no canvas.

/** Build a 256-bin Rec.601 luminance histogram over an RGBA buffer; null for
 *  an empty buffer or a non-multiple-of-4 length. */
export function luminanceHistogram(pixels: Uint8ClampedArray): Uint32Array | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const hist = new Uint32Array(256)
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2])
    hist[Math.max(0, Math.min(255, lum))]++
  }
  return hist
}

/** Histogram-equalize an RGBA buffer: map each channel through the normalised
 *  luminance-CDF LUT (alpha preserved); null for an empty buffer or a non-
 *  multiple-of-4 length. */
export function equalizePixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const hist = luminanceHistogram(pixels)!
  const total = pixels.length / 4
  const lut = new Uint8ClampedArray(256)
  let cum = 0
  for (let v = 0; v < 256; v++) {
    cum += hist[v]
    lut[v] = (255 * cum) / total
  }
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = lut[pixels[i]]
    out[i + 1] = lut[pixels[i + 1]]
    out[i + 2] = lut[pixels[i + 2]]
    out[i + 3] = pixels[i + 3]
  }
  return out
}
