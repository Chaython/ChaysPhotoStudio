// Pure rounded-rectangle fill (parity: a rounded-rect shape without the
// canvas). Fills a rounded rectangle into a w*h buffer; pixels outside are
// transparent. Pure data; no canvas.

/** Fill a rounded rectangle of corner `radius` and `colour` into a w*h RGBA
 *  buffer (inside: colour at alpha 255; outside: fully transparent); null for
 *  non-positive dimensions or a non-positive radius. The radius is clamped to
 *  half the smaller dimension so the shape stays valid. */
export function roundedRectPixels(w: number, h: number, radius: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || !(radius > 0)) return null
  const r = Math.min(Math.floor(radius), Math.floor(Math.min(sw, sh) / 2))
  if (r < 1) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const nx = Math.max(r, Math.min(sw - 1 - r, x))
      const ny = Math.max(r, Math.min(sh - 1 - r, y))
      const dx = x - nx, dy = y - ny
      const i = (y * sw + x) * 4
      if (dx * dx + dy * dy <= r * r) {
        out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
      }
    }
  }
  return out
}
