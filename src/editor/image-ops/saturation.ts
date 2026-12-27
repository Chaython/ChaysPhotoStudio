// Pure saturation adjustment (parity: the Hue/Saturation saturation slider
// without the canvas). Scales each pixel's saturation via the image-ops HSV
// helpers. Pure data; no canvas.

import { rgbToHsv, hsvToRgb } from './color'

/** Scale the saturation of every pixel in an RGBA buffer by `factor` (0 = HSV
 *  desaturation at preserved value, 1 = unchanged, >=1 clamps saturation to
 *  1; hue and value preserved, alpha kept); null for an empty buffer or a
 *  non-multiple-of-4 length. */
export function adjustSaturationPixels(pixels: Uint8ClampedArray, factor: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const f = Math.max(0, factor)
  const out = new Uint8ClampedArray(pixels.length)
  const hsv = [0, 0, 0], rgb = [0, 0, 0]
  for (let i = 0; i < pixels.length; i += 4) {
    rgbToHsv(pixels[i], pixels[i + 1], pixels[i + 2], hsv)
    hsvToRgb(hsv[0], Math.min(1, hsv[1] * f), hsv[2], rgb)
    out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2]; out[i + 3] = pixels[i + 3]
  }
  return out
}
