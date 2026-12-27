// Pure channel extraction (parity: viewing a single colour channel without
// the canvas). Returns a greyscale buffer carrying one channel's value in
// all of RGB. Pure data; no canvas.

/** Extract channel `ch` (0=R, 1=G, 2=B) from an RGBA buffer into a greyscale
 *  buffer (that value in R, G and B; alpha preserved); null for an empty
 *  buffer, a non-multiple-of-4 length, or a channel outside 0..2. */
export function extractChannelPixels(pixels: Uint8ClampedArray, ch: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  if (ch < 0 || ch > 2) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const v = pixels[i + ch]
    out[i] = v; out[i + 1] = v; out[i + 2] = v; out[i + 3] = pixels[i + 3]
  }
  return out
}
