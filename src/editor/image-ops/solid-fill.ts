// Pure solid fill (parity: Edit > Fill with a colour without the canvas).
// Fills a w*h RGBA buffer with a solid colour at a given alpha. Pure data;
// no canvas.

/** Fill a w*h RGBA buffer with `colour` at `alpha` (default 255, clamped
 *  0..255); null for non-positive dimensions. Returns a new buffer. */
export function solidFillPixels(w: number, h: number, colour: readonly [number, number, number], alpha: number = 255): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0)) return null
  const a = Math.max(0, Math.min(255, Math.floor(alpha)))
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let i = 0; i < sw * sh; i++) {
    const o = i * 4
    out[o] = colour[0]; out[o + 1] = colour[1]; out[o + 2] = colour[2]; out[o + 3] = a
  }
  return out
}
