// Pure ellipse outline (parity: an ellipse perimeter without the canvas).
// Fills a normalized radial band of an axis-aligned ellipse into a
// transparent RGBA buffer. Pure data; no canvas.

/** Fill the radial band of an axis-aligned ellipse centred at (cx,cy) with
 *  semi-axes rx,ry into a w*h RGBA buffer (inside the band: colour at alpha
 *  255; outside: fully transparent); null for non-positive dimensions or
 *  semi-axes. `thickness` is a normalized radial fraction clamped to 0..1:
 *  0 leaves only the exact boundary, 1 fills the whole ellipse. */
export function ellipseOutlinePixels(w: number, h: number, cx: number, cy: number, rx: number, ry: number, thickness: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  const ccx = Math.floor(cx), ccy = Math.floor(cy)
  const arx = Math.abs(rx), ary = Math.abs(ry)
  if (!(sw > 0 && sh > 0 && arx > 0 && ary > 0)) return null
  const t = Math.max(0, Math.min(1, thickness))
  const inner = (1 - t) * (1 - t)
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const dx = x - ccx, dy = y - ccy
      const q = (dx * dx) / (arx * arx) + (dy * dy) / (ary * ary)
      if (q <= 1 && q >= inner) {
        const i = (y * sw + x) * 4
        out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
      }
    }
  }
  return out
}
