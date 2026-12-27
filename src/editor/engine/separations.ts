// Pure separation plate extraction for print separations preview/export
// (parity rows 55/110/224). Converts an RGBA buffer into per-channel CMYK
// plates (0-255 ink coverage) using the shared rgbToCmyk conversion from the
// spot-color plugin. Pure data; no canvas.
import { rgbToCmyk, cmykToRgb } from '../plugins/spot-colors'

export interface CmykPlates { c: Uint8Array; m: Uint8Array; y: Uint8Array; k: Uint8Array }

/** Extract CMYK separation plates (0-255 ink coverage per pixel) from an RGBA
 *  buffer. Returns plates of length `pixelCount`; alpha is ignored. A non-positive
 *  pixel count yields empty plates. */
export function extractCmykPlates(rgba: Uint8ClampedArray, pixelCount: number): CmykPlates {
  const n = pixelCount > 0 ? pixelCount : 0
  const c = new Uint8Array(n), m = new Uint8Array(n)
  const y = new Uint8Array(n), k = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const j = i * 4
    const ink = rgbToCmyk(rgba[j], rgba[j + 1], rgba[j + 2])
    c[i] = Math.round(ink.c * 2.55)
    m[i] = Math.round(ink.m * 2.55)
    y[i] = Math.round(ink.y * 2.55)
    k[i] = Math.round(ink.k * 2.55)
  }
  return { c, m, y, k }
}

/** Composite C/M/Y/K plates (0-255 ink coverage) back into RGBA — the inverse
 *  of extractCmykPlates, for separations preview. Naive display conversion;
 *  output alpha is opaque. Non-positive pixel count yields an empty buffer. */
export function compositeCmykPlates(plates: CmykPlates, pixelCount: number): Uint8ClampedArray {
  const n = pixelCount > 0 ? pixelCount : 0
  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) {
    const { r, g, b } = cmykToRgb(plates.c[i] / 2.55, plates.m[i] / 2.55, plates.y[i] / 2.55, plates.k[i] / 2.55)
    const j = i * 4
    out[j] = r
    out[j + 1] = g
    out[j + 2] = b
    out[j + 3] = 255
  }
  return out
}
