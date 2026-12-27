import { linePixels } from './line-draw'

// Pure polygon outline (parity: an arbitrary polygon perimeter without the
// canvas). Draws each edge with the existing Bresenham line helper and merges
// non-transparent pixels into one buffer. Pure data; no canvas.

/** Draw the perimeter of a polygon described by flat vertex coordinates
 *  `[x0,y0,x1,y1,...]` into a w*h RGBA buffer (background fully transparent);
 *  null for non-positive dimensions, fewer than 3 vertices, or an odd
 *  coordinate count. Out-of-bounds points are skipped. */
export function polygonOutlinePixels(w: number, h: number, points: readonly number[], colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0) || points.length < 6 || points.length % 2 !== 0) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  const n = points.length / 2
  for (let j = 0; j < n; j++) {
    const k = (j + 1) % n
    const edge = linePixels(sw, sh, points[2 * j], points[2 * j + 1], points[2 * k], points[2 * k + 1], colour)
    if (!edge) continue
    for (let i = 0; i < out.length; i += 4) {
      if (edge[i + 3] !== 0) {
        out[i] = edge[i]
        out[i + 1] = edge[i + 1]
        out[i + 2] = edge[i + 2]
        out[i + 3] = edge[i + 3]
      }
    }
  }
  return out
}
