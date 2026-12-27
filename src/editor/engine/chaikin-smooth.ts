// Pure Chaikin corner-cutting path smoothing. Iteratively replaces each segment
// with its 1/4 and 3/4 points, rounding open polylines while preserving endpoints.
// No canvas/DOM.
export interface Point { x: number; y: number }

/** Smooth a polyline with Chaikin corner cutting. `closed` wraps the last point
 *  back to the first; open paths keep their two endpoints. */
export function chaikinSmooth(points: readonly Point[], iterations = 1, closed = false): Point[] {
  let pts = points.map(p => ({ ...p }))
  const iters = Math.max(0, Math.floor(iterations))
  for (let iter = 0; iter < iters; iter++) {
    if (pts.length < 2) break
    const next: Point[] = []
    const count = closed ? pts.length : pts.length - 1
    for (let i = 0; i < count; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length]
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y })
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y })
    }
    if (!closed) {
      next.unshift({ ...pts[0] })
      next.push({ ...pts[pts.length - 1] })
    }
    pts = next
  }
  return pts
}
