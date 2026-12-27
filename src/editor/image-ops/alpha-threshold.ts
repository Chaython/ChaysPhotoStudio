// Pure alpha threshold (parity: binarising a buffer's alpha channel without
// the canvas). RGB is preserved; alpha becomes 255 when sourceAlpha >= threshold, otherwise 0. Pure data; no canvas.

/** Binarise the alpha channel of an RGBA buffer into a new buffer, preserving
 *  RGB; null for an empty buffer or a length not divisible by 4. The threshold
 *  is clamped to 0..255. */
export function alphaThresholdPixels(pixels: Uint8ClampedArray, threshold: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const t = Math.max(0, Math.min(255, threshold))
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = pixels[i]
    out[i + 1] = pixels[i + 1]
    out[i + 2] = pixels[i + 2]
    out[i + 3] = pixels[i + 3] >= t ? 255 : 0
  }
  return out
}
