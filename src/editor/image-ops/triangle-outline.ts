import { linePixels } from './line-draw'

// Pure triangle outline (parity: a triangle perimeter without the canvas).
// Draws the three edges with the existing Bresenham line helper and merges
// their non-transparent pixels into one buffer. Pure data; no canvas.

/** Draw the three edges of triangle (ax,ay)-(bx,by)-(cx,cy) in `colour` into
 *  a w*h RGBA buffer (background fully transparent); null for non-positive
 *  dimensions. Out-of-bounds points are skipped. */
export function triangleOutlinePixels(w: number, h: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, colour: readonly [number, number, number]): Uint8ClampedArray | null {
  const sw = Math.floor(w), sh = Math.floor(h)
  if (!(sw > 0 && sh > 0)) return null
  const out = new Uint8ClampedArray(sw * sh * 4)
  const edges = [
    linePixels(sw, sh, ax, ay, bx, by, colour),
    linePixels(sw, sh, bx, by, cx, cy, colour),
    linePixels(sw, sh, cx, cy, ax, ay, colour),
  ]
  for (const edge of edges) {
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
