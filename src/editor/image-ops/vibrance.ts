// Pure vibrance (parity: the Vibrance adjustment without the canvas).
// Boosts saturation more for less-saturated pixels, leaving already-
// saturated pixels untouched. Pure data; no canvas.

import { rgbToHsv, hsvToRgb } from './color'

/** Apply vibrance `amount` (-1..1, clamped) to an RGBA buffer: each pixel's
 *  saturation is shifted by amount*(1-s), so low-saturation pixels gain the
 *  most and fully saturated pixels are unchanged (alpha preserved); null for
 *  an empty buffer or a non-multiple-of-4 length. amount 0 reproduces the
 *  source. */
export function vibrancePixels(pixels: Uint8ClampedArray, amount: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const amt = Math.max(-1, Math.min(1, amount))
  const out = new Uint8ClampedArray(pixels.length)
  const hsv = [0, 0, 0]
  const rgb = [0, 0, 0]
  for (let i = 0; i < pixels.length; i += 4) {
    rgbToHsv(pixels[i], pixels[i + 1], pixels[i + 2], hsv)
    const newS = Math.max(0, Math.min(1, hsv[1] + amt * (1 - hsv[1])))
    hsvToRgb(hsv[0], newS, hsv[2], rgb)
    out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2]
    out[i + 3] = pixels[i + 3]
  }
  return out
}
