// Pure channel mixer (parity: the Channel Mixer adjustment without the
// canvas). Combines the RGB channels with per-output weights. Pure data;
// no canvas.

export interface ChannelMixerOptions {
  /** Weights applied to (R, G, B) for the red output. */
  red: readonly [number, number, number]
  /** Weights applied to (R, G, B) for the green output. */
  green: readonly [number, number, number]
  /** Weights applied to (R, G, B) for the blue output. */
  blue: readonly [number, number, number]
}

/** Mix the RGB channels of an RGBA buffer per output using the given weights
 *  (alpha preserved); null for an empty buffer or a non-multiple-of-4 length. */
export function channelMixerPixels(pixels: Uint8ClampedArray, opts: ChannelMixerOptions): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2]
    out[i] = opts.red[0] * r + opts.red[1] * g + opts.red[2] * b
    out[i + 1] = opts.green[0] * r + opts.green[1] * g + opts.green[2] * b
    out[i + 2] = opts.blue[0] * r + opts.blue[1] * g + opts.blue[2] * b
    out[i + 3] = pixels[i + 3]
  }
  return out
}
