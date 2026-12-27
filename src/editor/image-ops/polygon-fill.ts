// Pure polygon fill (parity: an arbitrary polygon shape without the canvas).
// Fills a flat vertex list using even-odd ray casting into a transparent RGBA
// buffer. Pure data; no canvas.

/** Fill a polygon described by flat vertex coordinates `[x0,y0,x1,y1,...]`
 *  into a w*h RGBA buffer (inside: colour at alpha 255; outside: fully
 *  transparent); null for non-positive dimensions, fewer than 3 vertices, or
 *  an odd coordinate count. */
export function polygonFillPixels(w: number, h: number, points: readonly number[], colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || points.length < 6 || points.length % 2 !== 0) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  const n = points.length / 2
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      let inside = false
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n
        const x1 = points[2 * j], y1 = points[2 * j + 1]
        const x2 = points[2 * k], y2 = points[2 * k + 1]
        if ((y1 > y) !== (y2 > y)) {
          const xIntersect = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
          if (x < xIntersect) inside = !inside
        }
      }
      if (inside) {
        const i = (y * sw + x) * 4
        out[i] = colour[0]; out[i + 1] = colour[1]; out[i + 2] = colour[2]; out[i + 3] = 255
      }
    }
  }
  return out
}
