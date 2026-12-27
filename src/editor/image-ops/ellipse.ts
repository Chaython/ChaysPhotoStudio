// Pure ellipse fill (parity: an ellipse shape primitive without the
// canvas). Fills an axis-aligned ellipse into a transparent buffer. Pure
// data; no canvas.

/** Fill an axis-aligned ellipse of semi-axes `rx`, `ry` centred at (cx, cy)
 *  in `colour` into a w*h RGBA buffer (inside: colour at alpha 255; outside:
 *  fully transparent); null for non-positive dimensions or semi-axes. The
 *  centre and both axis endpoints are always inside. */
export function ellipsePixels(w: number, h: number, cx: number, cy: number, rx: number, ry: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0 && rx > 0 && ry > 0)) return null
  const ccx = Math.floor(cx), ccy = Math.floor(cy)
  const out = new Uint8ClampedArray(sw * sh * 4)
  const r2 = rx * rx, r2y = ry * ry
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const dx = x - ccx, dy = y - ccy
      if ((dx * dx) / r2 + (dy * dy) / r2y <= 1) {
        const i = (y * sw + x) * 4
        out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
      }
    }
  }
  return out
}
