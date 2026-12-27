// Pure rectangle outline (parity: a selection marquee / shape stroke without
// the canvas). Draws the 1-pixel perimeter of a rectangle into a transparent
// buffer. Pure data; no canvas.

/** Draw the 1-pixel outline of the rectangle (x, y, rw, rh) in `colour` into
 *  a w*h RGBA buffer (background fully transparent); null for non-positive
 *  dimensions. Out-of-bounds perimeter points are skipped. */
export function rectOutlinePixels(w: number, h: number, x: number, y: number, rw: number, rh: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  const rx = Math.floor(x), ry = Math.floor(y), cw = Math.floor(rw), ch = Math.floor(rh)
  if (!(sw > 0 && sh > 0 && cw > 0 && ch > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  const stamp = (px: number, py: number) => {
    if (px < 0 || px >= sw || py < 0 || py >= sh) return
    const i = (py * sw + px) * 4
    out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
  }
  for (let px = rx; px < rx + cw; px++) { stamp(px, ry); stamp(px, ry + ch - 1) }
  for (let py = ry; py < ry + ch; py++) { stamp(rx, py); stamp(rx + cw - 1, py) }
  return out
}
