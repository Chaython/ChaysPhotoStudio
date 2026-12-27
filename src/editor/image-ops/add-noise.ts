// Pure additive noise (parity: film grain / noise added to an existing
// buffer without the canvas). Adds a deterministic per-pixel offset to the
// RGB channels from a seeded LCG. Pure data; no canvas.

/** Add deterministic noise of peak `amount` (0..127, clamped) to the RGB
 *  channels of an RGBA buffer using an LCG seeded by `seed` (alpha
 *  preserved); null for an empty buffer or a non-multiple-of-4 length.
 *  amount 0 reproduces the source; the same seed is reproducible. */
export function addNoisePixels(pixels: Uint8ClampedArray, amount: number, seed: number): Uint8ClampedArray | null {
  if (pixels.length === 0 || pixels.length % 4 !== 0) return null
  const amp = Math.max(0, Math.min(127, Math.floor(amount)))
  let state = seed >>> 0
  const out = new Uint8ClampedArray(pixels.length)
  for (let i = 0; i < pixels.length; i += 4) {
    for (let ch = 0; ch < 3; ch++) {
      state = (state * 1664525 + 1013904223) >>> 0
      const noise = ((state >>> 24) / 255) * 2 * amp - amp
      out[i + ch] = pixels[i + ch] + noise
    }
    out[i + 3] = pixels[i + 3]
  }
  return out
}
