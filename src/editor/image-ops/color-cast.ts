// Pure colour cast (parity: per-channel colour cast without the canvas).
// Adds per-channel offsets to RGB with Uint8ClampedArray clamping and
// preserves alpha. Pure data; no canvas.

/** Add `rCast`, `gCast`, `bCast` offsets to each pixel's RGB channels into a
 *  new buffer, preserving alpha; null for an empty buffer or a length not
 *  divisible by 4. A zero cast reproduces the source. */
export function colorCastPixels(pixels: Uint8ClampedArray, rCast: number, gCast: number, bCast: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    out[i] = pixels[i] + rCast
    out[i + 1] = pixels[i + 1] + gCast
    out[i + 2] = pixels[i + 2] + bCast
    out[i + 3] = pixels[i + 3]
  }
  return out
}
