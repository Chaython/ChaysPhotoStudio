// Pure convex pathfinder clipping (parity line 196 — the convex
// pathfinder primitive). Sutherland-Hodgman clipping of a subject polygon
// against a convex clip polygon: straight edges are preserved exactly (no
// resampling), orientation is normalized, and non-convex/degenerate input
// rejects. Pure data; no canvas.

export interface ClipPoint { x: number; y: number }

function signedArea(points: ReadonlyArray<ClipPoint>): number {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  }
  return sum / 2
}

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx
}

function isConvex(points: ReadonlyArray<ClipPoint>): boolean {
  let sign = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length], c = points[(i + 2) % points.length]
    const z = cross(b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y)
    if (z === 0) continue
    if (sign === 0) sign = Math.sign(z)
    else if (Math.sign(z) !== sign) return false
  }
  return true
}

/** Sutherland-Hodgman clip of `subject` against convex `clip`; null when
 *  either polygon is degenerate or the clip is non-convex. Empty array when
 *  the polygons do not overlap. */
export function clipPolygonToConvex(
  subject: ReadonlyArray<ClipPoint>,
  clip: ReadonlyArray<ClipPoint>,
): ClipPoint[] | null {
  if (subject.length < 3 || clip.length < 3) return null
  if (!subject.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return null
  if (!clip.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return null
  if (!isConvex(clip)) return null
  const ccw = clip.map(p => ({ ...p }))
  if (signedArea(ccw) < 0) ccw.reverse()
  let out: ClipPoint[] = subject.map(p => ({ ...p }))
  for (let i = 0; i < ccw.length && out.length > 0; i++) {
    const a = ccw[i], b = ccw[(i + 1) % ccw.length]
    const ex = b.x - a.x, ey = b.y - a.y
    const next: ClipPoint[] = []
    for (let j = 0; j < out.length; j++) {
      const cur = out[j], prev = out[(j - 1 + out.length) % out.length]
      const curSide = cross(ex, ey, cur.x - a.x, cur.y - a.y)
      const prevSide = cross(ex, ey, prev.x - a.x, prev.y - a.y)
      const curIn = curSide >= 0
      const prevIn = prevSide >= 0
      if (curIn) {
        if (!prevIn) {
          const t = prevSide / (prevSide - curSide)
          next.push({ x: prev.x + t * (cur.x - prev.x), y: prev.y + t * (cur.y - prev.y) })
        }
        next.push(cur)
      } else if (prevIn) {
        const t = prevSide / (prevSide - curSide)
        next.push({ x: prev.x + t * (cur.x - prev.x), y: prev.y + t * (cur.y - prev.y) })
      }
    }
    out = next
  }
  return out
}

/** Intersect two convex polygons (order-insensitive result). */
export function intersectConvexPolygons(
  a: ReadonlyArray<ClipPoint>,
  b: ReadonlyArray<ClipPoint>,
): ClipPoint[] | null {
  return clipPolygonToConvex(a, b)
}
