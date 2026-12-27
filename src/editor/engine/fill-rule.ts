// Pure fill-rule hit testing for vector paths (parity line 182: holes,
// self-intersections and compound paths). No canvas/DOM: a ray-cast over one
// or more closed subpaths resolves nonzero winding vs even-odd parity, so a
// point inside an outer path but inside a hole subpath flips the result.
export type FillRule = 'nonzero' | 'evenodd'

/** Ray-cast point-in-path test honoring a fill rule over one or more subpaths.
 *  nonzero accumulates the signed winding number (upward edges +1, downward -1);
 *  even-odd counts ray crossings parity. Holes are simply additional subpaths,
 *  which is how compound-path holes and self-intersections resolve. */
export function pointInPath(
  subpaths: readonly (readonly { x: number; y: number }[])[],
  x: number,
  y: number,
  rule: FillRule = 'nonzero',
): boolean {
  let winding = 0
  let crossings = 0
  for (const subpath of subpaths) {
    const n = subpath.length
    if (n < 2) continue
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = subpath[i].x, yi = subpath[i].y
      const xj = subpath[j].x, yj = subpath[j].y
      if ((yi > y) !== (yj > y)) {
        const xInt = ((xj - xi) * (y - yi)) / (yj - yi) + xi
        if (x < xInt) {
          crossings++
          winding += yi > yj ? 1 : -1
        }
      }
    }
  }
  return rule === 'evenodd' ? crossings % 2 === 1 : winding !== 0
}
