// Pure chroma key (parity: green-screen / colour keying without the
// canvas). Sets pixels within a colour tolerance of the key colour to fully
// transparent. Pure data; no canvas.

/** Chroma-key an RGBA buffer: pixels whose RGB is within `tolerance`
 *  (Euclidean distance) of `key` become fully transparent (alpha 0); other
 *  pixels are unchanged; null for an empty buffer or a non-multiple-of-4
 *  length. tolerance is clamped to >= 0. */
export function chromaKeyPixels(pixels: Uint8ClampedArray, key: readonly [number, number, number], tolerance: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const tol = Math.max(0, tolerance)
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const dr = pixels[i] - key[0], dg = pixels[i + 1] - key[1], db = pixels[i + 2] - key[2]
    const dist = Math.sqrt(dr * dr + dg * dg + db * db)
    out[i] = pixels[i]; out[i + 1] = pixels[i + 1]; out[i + 2] = pixels[i + 2]
    out[i + 3] = dist <= tol ? 0 : pixels[i + 3]
  }
  return out
}
