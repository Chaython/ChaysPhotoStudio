// Pure channel swap (parity: swapping two colour channels without the
// canvas). Exchanges the channels at two indices in an RGBA buffer (alpha
// untouched unless alpha is one of the swapped indices). Pure data; no canvas.

/** Swap the channels at indices `a` and `b` (0=R, 1=G, 2=B, 3=A) of every
 *  pixel in an RGBA buffer; null for an empty buffer, a non-multiple-of-4
 *  length, or indices outside 0..3. Returns a new buffer. */
export function swapChannelPixels(pixels: Uint8ClampedArray, a: number, b: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  if (a < 0 || a > 3 || b < 0 || b > 3) return null
  if (a === b) return new Uint8ClampedArray(pixels)
  const out = new Uint8ClampedArray(pixels)
  for (let i = 0; i < pixels.length; i += 4) {
    const tmp = out[i + a]
    out[i + a] = out[i + b]
    out[i + b] = tmp
  }
  return out
}
