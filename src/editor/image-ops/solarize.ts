// Pure solarize (parity: the Solarize filter without the canvas). Inverts RGB
// channels of pixels whose luminance is at or above a threshold. Pure data;
// no canvas.

/** Solarize an RGBA buffer: invert the RGB channels of pixels whose Rec.601
 *  luminance is >= the threshold (clamped 0..255, alpha preserved); null for
 *  an empty buffer or a non-multiple-of-4 length. */
export function solarizePixels(pixels: Uint8ClampedArray, threshold: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const t = Math.max(0, Math.min(255, threshold))
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]
    if (lum >= t) {
      out[i] = 255 - pixels[i]; out[i + 1] = 255 - pixels[i + 1]; out[i + 2] = 255 - pixels[i + 2]
    } else {
      out[i] = pixels[i]; out[i + 1] = pixels[i + 1]; out[i + 2] = pixels[i + 2]
    }
    out[i + 3] = pixels[i + 3]
  }
  return out
}
