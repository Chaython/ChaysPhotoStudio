// Pure polygon offset (vector Offset Path primitive). Offsets every vertex of a
// simple polygon along its outward angle-bisector normal by `distance` (positive
// = outward for either winding). Miter-corrected; intended for simple
// (non-self-intersecting) polygons. No canvas/DOM.
export interface Point { x: number; y: number }

function signedArea(pts: readonly Point[]): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

/** Offset a simple polygon by `distance` along each vertex's outward bisector
 *  normal (miter-corrected). Fewer than 3 points returns a copy unchanged. */
export function offsetPolygon(points: readonly Point[], distance: number): Point[] {
  const n = points.length
  if (n < 3) return points.map(p => ({ ...p }))
  const ccw = signedArea(points) > 0
  const s = ccw ? 1 : -1
  const out: Point[] = []
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]
    const cur = points[i]
    const next = points[(i + 1) % n]
    const e1x = cur.x - prev.x, e1y = cur.y - prev.y
    const e2x = next.x - cur.x, e2y = next.y - cur.y
    const l1 = Math.hypot(e1x, e1y) || 1
    const l2 = Math.hypot(e2x, e2y) || 1
    const n1x = s * e1y / l1, n1y = -s * e1x / l1
    const n2x = s * e2y / l2, n2y = -s * e2x / l2
    let bx = n1x + n2x, by = n1y + n2y
    const bl = Math.hypot(bx, by)
    if (bl < 1e-9) { bx = n1x; by = n1y } else { bx /= bl; by /= bl }
    const dot = bx * n1x + by * n1y
    const miter = Math.abs(dot) < 1e-6 ? distance : distance / dot
    out.push({ x: cur.x + bx * miter, y: cur.y + by * miter })
  }
  return out
}
