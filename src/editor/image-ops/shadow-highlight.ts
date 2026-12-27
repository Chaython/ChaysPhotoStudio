// Pure shadow/highlight adjustment (parity: the Shadow/Highlight adjustment
// without the canvas). Brightens dark regions and darkens bright regions
// by luminance-weighted amounts. Pure data; no canvas.

/** Apply the shadow/highlight adjustment: `shadowAmount` (0..1) brightens
 *  dark pixels toward white and `highlightAmount` (0..1) darkens bright
 *  pixels toward black, each weighted by its distance from mid luminance (the
 *  two never overlap); alpha preserved; null for an empty buffer or a non-
 *  multiple-of-4 length. Amounts 0 reproduce the source. */
export function shadowHighlightPixels(pixels: Uint8ClampedArray, shadowAmount: number, highlightAmount: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const sh = Math.max(0, Math.min(1, shadowAmount))
  const hi = Math.max(0, Math.min(1, highlightAmount))
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = (0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]) / 255
    const wS = sh * Math.max(0, 1 - lum * 2)
    const wH = hi * Math.max(0, lum * 2 - 1)
    for (let ch = 0; ch < 3; ch++) {
      out[i + ch] = (pixels[i + ch] + (255 - pixels[i + ch]) * wS) * (1 - wH)
    }
    out[i + 3] = pixels[i + 3]
  }
  return out
}
