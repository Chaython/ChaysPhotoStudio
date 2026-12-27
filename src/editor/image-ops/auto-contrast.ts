// Pure auto-contrast (parity: Auto Contrast / histogram stretch without the
// canvas). Stretches each RGB channel's observed min..max range to fill
// 0..255. Pure data; no canvas.

/** Stretch each RGB channel of an RGBA buffer so its observed min..max range
 *  fills 0..255 (alpha preserved); null for an empty buffer or a non-multiple-
 *  of-4 length. A flat channel (min == max) is left unchanged. */
export function autoContrastPixels(pixels: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] < rMin) rMin = pixels[i]
    if (pixels[i] > rMax) rMax = pixels[i]
    if (pixels[i + 1] < gMin) gMin = pixels[i + 1]
    if (pixels[i + 1] > gMax) gMax = pixels[i + 1]
    if (pixels[i + 2] < bMin) bMin = pixels[i + 2]
    if (pixels[i + 2] > bMax) bMax = pixels[i + 2]
  }
  const stretch = (v: number, mn: number, mx: number) => (mx > mn ? ((v - mn) * 255) / (mx - mn) : v)
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = stretch(pixels[i], rMin, rMax)
    out[i + 1] = stretch(pixels[i + 1], gMin, gMax)
    out[i + 2] = stretch(pixels[i + 2], bMin, bMax)
    out[i + 3] = pixels[i + 3]
  }
  return out
}
