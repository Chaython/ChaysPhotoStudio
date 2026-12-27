// Pure HSV adjustment (parity: hue/saturation/value sliders without the
// canvas). Shifts hue, scales saturation and value per pixel. Pure data;
// no canvas.

import { rgbToHsv, hsvToRgb } from './color'

/** Apply an HSV adjustment to an RGBA buffer: hue is shifted by `hueShift`
 *  degrees, saturation is scaled by `satScale` and value by `valScale` (both
 *  clamped to 0..1 after scaling; alpha preserved); null for an empty buffer
 *  or a non-multiple-of-4 length. The neutral adjustment (0, 1, 1)
 *  reproduces the source. */
export function hsvAdjustPixels(pixels: Uint8ClampedArray, hueShift: number, satScale: number, valScale: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  const hsv = [0, 0, 0]
  const rgb = [0, 0, 0]
  for (let i = 0; i < pixels.length; i += 4) {
    rgbToHsv(pixels[i], pixels[i + 1], pixels[i + 2], hsv)
    const newS = Math.max(0, Math.min(1, hsv[1] * satScale))
    const newV = Math.max(0, Math.min(1, hsv[2] * valScale))
    hsvToRgb(hsv[0] + hueShift, newS, newV, rgb)
    out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2]
    out[i + 3] = pixels[i + 3]
  }
  return out
}
