// Pure triangle fill (parity: a filled triangle shape without the canvas).
// Rasterises an integer-lattice triangle into a transparent RGBA buffer.
// Pure data; no canvas.

/** Fill the triangle (ax,ay)-(bx,by)-(cx,cy) in `colour` into a w*h RGBA
 *  buffer (inside: colour at alpha 255; outside: fully transparent); null for
 *  non-positive dimensions or a degenerate triangle. Vertices are floored to
 *  integer pixel coordinates; both clockwise and counter-clockwise windings
 *  are accepted, and boundary pixels are included. */
export function trianglePixels(w: number, h: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0)) return null
  const ax0 = Math.floor(ax), ay0 = Math.floor(ay)
  const bx0 = Math.floor(bx), by0 = Math.floor(by)
  const cx0 = Math.floor(cx), cy0 = Math.floor(cy)
  const orient = (ax: number, ay: number, bx: number, by: number, px: number, py: number) =>
    (bx - ax) * (py - ay) - (by - ay) * (px - ax)
  const area = orient(ax0, ay0, bx0, by0, cx0, cy0)
  if (area === 0) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const e1 = orient(ax0, ay0, bx0, by0, x, y)
      const e2 = orient(bx0, by0, cx0, cy0, x, y)
      const e3 = orient(cx0, cy0, ax0, ay0, x, y)
      const inside = area > 0
        ? (e1 >= 0 && e2 >= 0 && e3 >= 0)
        : (e1 <= 0 && e2 <= 0 && e3 <= 0)
      if (inside) {
        const i = (y * sw + x) * 4
        out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
      }
    }
  }
  return out
}
