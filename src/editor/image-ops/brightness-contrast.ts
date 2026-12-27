// Pure brightness/contrast (parity: the Brightness/Contrast adjustment
// without the canvas). Pure data; no canvas.

/** Apply brightness (-255..255, added per channel) and contrast (-255..255,
 *  pivoted at 128 via the classic GIMP factor) to an RGBA buffer (alpha
 *  preserved); null for an empty buffer or a non-multiple-of-4 length. */
export function brightnessContrastPixels(pixels: Uint8ClampedArray, brightness: number, contrast: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const b = Math.max(-255, Math.min(255, brightness))
  const c = Math.max(-255, Math.min(255, contrast))
  const factor = (259 * (c + 255)) / (255 * (259 - c))
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = (pixels[i] - 128) * factor + 128 + b
    out[i + 1] = (pixels[i + 1] - 128) * factor + 128 + b
    out[i + 2] = (pixels[i + 2] - 128) * factor + 128 + b
    out[i + 3] = pixels[i + 3]
  }
  return out
}
