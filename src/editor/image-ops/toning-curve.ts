// Pure HDR toning curve (parity line 70 — "user-editable toning curve").
// Builds a monotone cubic (Fritsch–Carlson) tone-response curve through user
// control points over the 0..1 domain and samples it at arbitrary inputs, so
// a tonal value (e.g. log luminance) maps to its toned output without
// overshooting between controls. Pure data; no canvas.

export interface ToneCurvePoint { x: number; y: number }

/** Monotone cubic curve through `points` (sorted by x); null for fewer than
 *  two points, duplicate/non-finite x or non-finite y. The returned function
 *  clamps outside the domain to the endpoint values. */
export function buildToningCurve(points: readonly ToneCurvePoint[]): ((x: number) => number) | null {
  if (points.length < 2) return null
  const pts = points.map(p => ({ x: p.x, y: p.y }))
  if (!pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return null
  pts.sort((a, b) => a.x - b.x)
  for (let i = 1; i < pts.length; i++) if (pts[i].x === pts[i - 1].x) return null
  const n = pts.length
  const dx: number[] = [], dy: number[] = [], slope: number[] = [], tangent: number[] = new Array(n)
  for (let i = 0; i + 1 < n; i++) {
    dx.push(pts[i + 1].x - pts[i].x)
    dy.push(pts[i + 1].y - pts[i].y)
    slope.push(dy[i] / dx[i])
  }
  tangent[0] = slope[0]
  tangent[n - 1] = slope[n - 2]
  for (let i = 1; i + 1 < n; i++) tangent[i] = (slope[i - 1] + slope[i]) / 2
  // Fritsch–Carlson: limit tangents so each segment stays monotone.
  for (let i = 0; i + 1 < n; i++) {
    if (slope[i] === 0) { tangent[i] = 0; tangent[i + 1] = 0; continue }
    const a = tangent[i] / slope[i], b = tangent[i + 1] / slope[i]
    const s = a * a + b * b
    if (s > 9) {
      const t = 3 / Math.sqrt(s)
      tangent[i] = t * a * slope[i]
      tangent[i + 1] = t * b * slope[i]
    }
  }
  return (x: number) => {
    if (!Number.isFinite(x)) return pts[0].y
    if (x <= pts[0].x) return pts[0].y
    if (x >= pts[n - 1].x) return pts[n - 1].y
    let lo = 0, hi = n - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (pts[mid].x <= x) lo = mid; else hi = mid
    }
    const h = dx[lo]
    const t = (x - pts[lo].x) / h
    const t2 = t * t, t3 = t2 * t
    const h00 = 2 * t3 - 3 * t2 + 1
    const h10 = t3 - 2 * t2 + t
    const h01 = -2 * t3 + 3 * t2
    const h11 = t3 - t2
    return h00 * pts[lo].y + h10 * h * tangent[lo] + h01 * pts[lo + 1].y + h11 * h * tangent[lo + 1]
  }
}
