// Pure gradient generation (parity: gradient fills without the canvas).
// Generates a horizontal linear gradient between two colours into an RGBA
// buffer. Pure data; no canvas.

/** Generate a horizontal linear gradient from `from` to `to` across a w*h
 *  RGBA buffer (opaque); null for non-positive dimensions. Each row is
 *  identical and the colour interpolates left-to-right by pixel position. */
export function linearGradientPixels(w: number, h: number, from: readonly [number, number, number], to: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let x = 0; x < sw; x++) {
    const t = sw > 1 ? x / (sw - 1) : 0
    const r = from[0] + (to[0] - from[0]) * t
    const g = from[1] + (to[1] - from[1]) * t
    const b = from[2] + (to[2] - from[2]) * t
    for (let y = 0; y < sh; y++) {
      const i = (y * sw + x) * 4
      out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255
    }
  }
  return out
}
