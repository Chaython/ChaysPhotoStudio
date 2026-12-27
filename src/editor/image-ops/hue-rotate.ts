// Pure hue rotation (parity: the Hue/Saturation hue shift without the
// canvas). Rotates each pixel's hue by a degrees amount via the image-ops
// HSV helpers. Pure data; no canvas.

import { rgbToHsv, hsvToRgb } from './color'

/** Rotate the hue of every pixel in an RGBA buffer by `degrees` (saturation
 *  and value preserved, alpha kept); null for an empty buffer or a
 *  non-multiple-of-4 length. */
export function rotateHuePixels(pixels: Uint8ClampedArray, degrees: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  const hsv = [0, 0, 0], rgb = [0, 0, 0]
  for (let i = 0; i < pixels.length; i += 4) {
    rgbToHsv(pixels[i], pixels[i + 1], pixels[i + 2], hsv)
    hsvToRgb(hsv[0] + degrees, hsv[1], hsv[2], rgb)
    out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2]; out[i + 3] = pixels[i + 3]
  }
  return out
}
