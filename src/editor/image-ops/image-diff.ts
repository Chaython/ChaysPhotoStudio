// Pure image difference and blending (parity: the difference blend mode and
// crossfade without the canvas). Compares two equal-length RGBA buffers and
// blends them by a linear factor. Pure data; no canvas.

/** Per-pixel absolute difference of two RGBA buffers; null when the lengths
 *  differ or are not a multiple of 4. Identical buffers give all zeros. */
export function absoluteDifference(a: Uint8ClampedArray, b: Uint8ClampedArray): Uint8ClampedArray | null {
  if (a.length !== b.length || a.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(a.length)
  for (let i = 0; i < a.length; i += 4) {
    out[i] = Math.abs(a[i] - b[i])
    out[i + 1] = Math.abs(a[i + 1] - b[i + 1])
    out[i + 2] = Math.abs(a[i + 2] - b[i + 2])
    out[i + 3] = Math.abs(a[i + 3] - b[i + 3])
  }
  return out
}

/** Linear mix of two RGBA buffers at t (0 = a, 1 = b, clamped); null on
 *  length mismatch or a non-multiple-of-4 length. */
export function mixPixels(a: Uint8ClampedArray, b: Uint8ClampedArray, t: number): Uint8ClampedArray | null {
  if (a.length !== b.length || a.length % 4 !== 0) return null
  const f = Math.max(0, Math.min(1, t))
  const out = new Uint8ClampedArray(a.length)
  for (let i = 0; i < a.length; i += 4) {
    out[i] = a[i] + (b[i] - a[i]) * f
    out[i + 1] = a[i + 1] + (b[i + 1] - a[i + 1]) * f
    out[i + 2] = a[i + 2] + (b[i + 2] - a[i + 2]) * f
    out[i + 3] = a[i + 3] + (b[i + 3] - a[i + 3]) * f
  }
  return out
}
