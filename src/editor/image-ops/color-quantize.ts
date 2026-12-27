// Pure color quantization (parity: palette reduction for web/GIF export).
// Builds a palette from the most common opaque colours in an RGBA buffer and
// maps every pixel to its nearest palette entry by squared RGB distance.
// Pure data; no canvas.

export interface QuantizedImage { palette: Uint8Array; indices: Uint8Array; colorCount: number }

/** Quantize to at most `maxColors` palette entries (most common colours win,
 *  ties broken by packed RGB ascending); every pixel maps to its nearest
 *  palette colour. Null for an empty buffer, no opaque pixels (alpha >= 8),
 *  or maxColors < 1. */
export function quantizePixels(pixels: Uint8ClampedArray, maxColors: number): QuantizedImage | null {
  if (!(maxColors >= 1)) return null
  const counts = new Map<number, number>()
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 8) continue
    const key = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  if (counts.size === 0) return null
  const keys = [...counts.keys()].sort((a, b) => (counts.get(b)! - counts.get(a)!) || (a - b))
  const paletteKeys = keys.slice(0, maxColors)
  const colorCount = paletteKeys.length
  const palette = new Uint8Array(colorCount * 3)
  for (let c = 0; c < colorCount; c++) {
    palette[c * 3] = (paletteKeys[c] >> 16) & 255
    palette[c * 3 + 1] = (paletteKeys[c] >> 8) & 255
    palette[c * 3 + 2] = paletteKeys[c] & 255
  }
  const indices = new Uint8Array(pixels.length / 4)
  for (let i = 0, p = 0; i < pixels.length; i += 4, p++) {
    let best = 0, bestDist = Infinity
    for (let c = 0; c < colorCount; c++) {
      const dr = pixels[i] - palette[c * 3], dg = pixels[i + 1] - palette[c * 3 + 1], db = pixels[i + 2] - palette[c * 3 + 2]
      const d = dr * dr + dg * dg + db * db
      if (d < bestDist) { bestDist = d; best = c }
    }
    indices[p] = best
  }
  return { palette, indices, colorCount }
}
