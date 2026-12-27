// Pure curves application (parity: the Curves adjustment without the canvas).
// Applies a 256-entry tone LUT (built by interp.ts buildCurveLUT) to the RGB
// channels of an RGBA buffer. Pure data; no canvas.

import { buildCurveLUT, type CurvePoint } from './interp'

/** Apply a 256-entry tone LUT to the RGB channels of an RGBA buffer (alpha
 *  preserved); null for an empty buffer, a non-multiple-of-4 length, or a LUT
 *  that is not exactly 256 entries. */
export function curvesPixels(pixels: Uint8ClampedArray, lut: Uint8ClampedArray): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  if (lut.length !== 256) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = lut[pixels[i]]
    out[i + 1] = lut[pixels[i + 1]]
    out[i + 2] = lut[pixels[i + 2]]
    out[i + 3] = pixels[i + 3]
  }
  return out
}

/** Build a curves LUT from control points and apply it; null when the points
 *  are insufficient or the buffer/LUT is invalid. */
export function applyCurves(pixels: Uint8ClampedArray, points: CurvePoint[] | null | undefined): Uint8ClampedArray | null {
  const lut = buildCurveLUT(points)
  if (!lut) return null
  return curvesPixels(pixels, lut)
}
