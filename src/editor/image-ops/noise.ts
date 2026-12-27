// Pure deterministic noise (parity: a seeded noise/grain generator without
// the canvas). A linear-congruential generator makes the output reproducible
// for a given seed. Pure data; no canvas.

/** Generate a w*h RGBA buffer of deterministic grey noise (each pixel a
 *  pseudo-random grey from an LCG seeded by `seed`, alpha 255); null for
 *  non-positive dimensions. The same seed always yields the same buffer. */
export function noisePixels(w: number, h: number, seed: number): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0)) return null
  let state = seed >>> 0
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let i = 0; i < sw * sh; i++) {
    state = (state * 1664525 + 1013904223) >>> 0
    const v = state >>> 24
    const o = i * 4
    out[o] = v; out[o + 1] = v; out[o + 2] = v; out[o + 3] = 255
  }
  return out
}
