// Pure levels (parity: the Levels adjustment without the canvas). Maps the
// input black/white points and a midtone gamma onto 0..255. Pure data;
// no canvas.

export interface LevelsOptions {
  /** Input black point (0..255). */
  black: number
  /** Input white point (> black). */
  white: number
  /** Midtone gamma (> 0); gamma 1 leaves midtones linear. */
  gamma: number
}

/** Apply input levels to the RGB channels of an RGBA buffer (alpha
 *  preserved); null for an empty buffer, a non-multiple-of-4 length, or a
 *  non-positive black..white range. */
export function levelsPixels(pixels: Uint8ClampedArray, opts: LevelsOptions): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const range = opts.white - opts.black
  if (!(range > 0)) return null
  const invGamma = 1 / (opts.gamma > 0 ? opts.gamma : 1)
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    for (let ch = 0; ch < 3; ch++) {
      const norm = Math.max(0, Math.min(1, (pixels[i + ch] - opts.black) / range))
      out[i + ch] = 255 * Math.pow(norm, invGamma)
    }
    out[i + 3] = pixels[i + 3]
  }
  return out
}
