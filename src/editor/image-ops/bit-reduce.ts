// Pure bit-depth reduction (parity: reducing colour channel precision without
// the canvas). Quantizes RGB to `bits` bits per channel with clamped writes and
// preserves alpha. Pure data; no canvas.

/** Reduce each RGB channel to `bits` bits (1..8, floored) into a new buffer,
 *  preserving alpha; null for an empty buffer, a non-multiple-of-4 length, or
 *  a bit depth outside 1..8. */
export function bitReducePixels(pixels: Uint8ClampedArray, bits: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const b = Math.floor(bits)
  if (!(b >= 1 && b <= 8)) return null
  const levels = (1 << b) - 1
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    for (let ch = 0; ch < 3; ch++) {
      const v = pixels[i + ch]
      out[i + ch] = Math.round((v / 255) * levels) / levels * 255
    }
    out[i + 3] = pixels[i + 3]
  }
  return out
}
