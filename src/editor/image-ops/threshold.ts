// Pure pixel thresholds and greyscale (parity: Threshold/Desaturate
// adjustments without the canvas). Pure data; no canvas.

function lum(pixels: Uint8ClampedArray, i: number): number {
  return 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]
}

/** Greyscale an RGBA buffer (Rec.709 luminance into RGB, alpha preserved);
 *  null for an empty buffer or a non-multiple-of-4 length. */
export function grayscalePixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const l = lum(pixels, i)
    out[i] = l; out[i + 1] = l; out[i + 2] = l; out[i + 3] = pixels[i + 3]
  }
  return out
}

/** Binary mask (one byte per pixel) where Rec.709 luminance >= threshold
 *  (clamped 0..255); null for an empty buffer or a non-multiple-of-4 length. */
export function thresholdMask(pixels: Uint8ClampedArray, threshold: number): Uint8Array | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const t = Math.max(0, Math.min(255, threshold))
  const out = new Uint8Array(pixels.length / 4)
  for (let p = 0, i = 0; i < pixels.length; i += 4, p++) {
    out[p] = lum(pixels, i) >= t ? 255 : 0
  }
  return out
}
