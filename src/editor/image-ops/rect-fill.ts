// Pure rectangle fill (parity: filling a rectangular region without the
// canvas). Fills a rectangle region with one colour into a transparent
// buffer. Pure data; no canvas.

/** Fill the rectangle region (x, y, rw, rh) in `colour` into a w*h RGBA
 *  buffer (background fully transparent); null for non-positive dimensions.
 *  Out-of-bounds region pixels are skipped. */
export function rectFillPixels(w: number, h: number, x: number, y: number, rw: number, rh: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  const rx = Math.floor(x), ry = Math.floor(y), cw = Math.floor(rw), ch = Math.floor(rh)
  if (!(sw > 0 && sh > 0 && cw > 0 && ch > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  const x0 = Math.max(0, rx), x1 = Math.min(sw, rx + cw)
  const y0 = Math.max(0, ry), y1 = Math.min(sh, ry + ch)
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const i = (py * sw + px) * 4
      out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
    }
  }
  return out
}
