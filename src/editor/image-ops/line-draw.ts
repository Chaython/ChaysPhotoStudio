// Pure line drawing (parity: a line/annotation stroke without the canvas).
// Draws a Bresenham line of one colour into a transparent buffer. Pure
// data; no canvas.

/** Draw a line from (x0,y0) to (x1,y1) in `colour` into a w*h RGBA buffer
 *  (background fully transparent); null for non-positive dimensions.
 *  Out-of-bounds points are skipped. */
export function linePixels(w: number, h: number, x0: number, y0: number, x1: number, y1: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  let x = Math.floor(x0), y = Math.floor(y0)
  const tx = Math.floor(x1), ty = Math.floor(y1)
  const dx = Math.abs(tx - x), dy = Math.abs(ty - y)
  const sx = x < tx ? 1 : -1, sy = y < ty ? 1 : -1
  let err = dx - dy
  for (;;) {
    if (x >= 0 && x < sw && y >= 0 && y < sh) {
      const i = (y * sw + x) * 4
      out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
    }
    if (x === tx && y === ty) break
    const e2 = 2 * err
    if (e2 > -dy) { err -= dy; x += sx }
    if (e2 < dx) { err += dx; y += sy }
  }
  return out
}
