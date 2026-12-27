// Pure color balance (parity: the Color Balance adjustment without the
// canvas). Applies per-range RGB offsets weighted by luminance band. Pure
// data; no canvas.

export interface ColorBalanceOptions {
  /** RGB offset for shadows (luminance < 85). */
  shadows: readonly [number, number, number]
  /** RGB offset for midtones (85 <= luminance < 170). */
  midtones: readonly [number, number, number]
  /** RGB offset for highlights (luminance >= 170). */
  highlights: readonly [number, number, number]
}

/** Apply the shadow/midtone/highlight RGB offsets by Rec.601 luminance band
 *  (alpha preserved); null for an empty buffer or a non-multiple-of-4 length. */
export function colorBalancePixels(pixels: Uint8ClampedArray, opts: ColorBalanceOptions): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]
    const off = lum < 85 ? opts.shadows : lum < 170 ? opts.midtones : opts.highlights
    out[i] = pixels[i] + off[0]
    out[i + 1] = pixels[i + 1] + off[1]
    out[i + 2] = pixels[i + 2] + off[2]
    out[i + 3] = pixels[i + 3]
  }
  return out
}
