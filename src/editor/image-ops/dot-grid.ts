// Pure dot-grid pattern fill (parity: a polka-dot pattern without the
// canvas). Stamps a dot of given radius at each grid cell centre into a
// transparent buffer. Pure data; no canvas.

/** Stamp dots of `radius` and `colour` at the centre of each `spacing`-pixel
 *  grid cell into a w*h RGBA buffer (background fully transparent); null for
 *  non-positive dimensions, spacing or radius. */
export function dotGridPixels(w: number, h: number, spacing: number, radius: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h), sp = Math.floor(spacing), r = radius
  if (!(sw > 0 && sh > 0 && sp > 0 && r > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  const r2 = r * r
  for (let cy = sp / 2; cy < sh; cy += sp) {
    for (let cx = sp / 2; cx < sw; cx += sp) {
      const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(sh - 1, Math.ceil(cy + r))
      const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(sw - 1, Math.ceil(cx + r))
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx, dy = y - cy
          if (dx * dx + dy * dy <= r2) {
            const i = (y * sw + x) * 4
            out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
          }
        }
      }
    }
  }
  return out
}
