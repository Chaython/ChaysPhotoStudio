// Pure polyline arc-length sampling (stroke/text/blend-spine rendering). Total
// length and point+tangent at an arc-length distance along a polyline. No canvas.
export interface Point { x: number; y: number }
export interface PathSample { point: Point; angle: number }

/** Total arc length of a polyline (0 for empty or single-point input). */
export function polylineLength(points: readonly Point[]): number {
  let len = 0
  for (let i = 0; i < points.length - 1; i++) {
    len += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)
  }
  return len
}

/** Point and tangent angle (radians) at arc-length distance `d` along the
 *  polyline. Distances outside the path clamp to the endpoints. */
export function pointAtDistance(points: readonly Point[], distance: number): PathSample {
  if (points.length === 0) return { point: { x: 0, y: 0 }, angle: 0 }
  if (points.length === 1) return { point: { ...points[0] }, angle: 0 }
  let remaining = Math.max(0, distance)
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1]
    const dx = b.x - a.x, dy = b.y - a.y
    const segLen = Math.hypot(dx, dy)
    const last = i === points.length - 2
    if (remaining <= segLen || last) {
      const t = segLen === 0 ? 0 : Math.min(1, remaining / segLen)
      return { point: { x: a.x + dx * t, y: a.y + dy * t }, angle: Math.atan2(dy, dx) }
    }
    remaining -= segLen
  }
  const lastPoint = points[points.length - 1]
  return { point: { ...lastPoint }, angle: 0 }
}
