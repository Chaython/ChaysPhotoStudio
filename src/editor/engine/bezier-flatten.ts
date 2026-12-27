// Pure Bezier curve flattening (vector paths -> polylines). De Casteljau/Bernstein
// sampling of cubic and quadratic Beziers into evenly-parameterised polylines for
// measurement, hit-testing and rasterisation. No canvas/DOM.
export interface Point { x: number; y: number }

/** Evaluate a cubic Bezier at parameter t (Bernstein basis). */
export function cubicBezierPoint(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  }
}

/** Evaluate a quadratic Bezier at parameter t. */
export function quadraticBezierPoint(p0: Point, p1: Point, p2: Point, t: number): Point {
  const u = 1 - t
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  }
}

/** Flatten a cubic Bezier into `segments` line segments (segments+1 points).
 *  Endpoints are included; segment counts below 1 clamp to 1. */
export function flattenCubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, segments = 16): Point[] {
  const n = Math.max(1, Math.floor(segments))
  const out: Point[] = [{ ...p0 }]
  for (let i = 1; i <= n; i++) out.push(cubicBezierPoint(p0, p1, p2, p3, i / n))
  return out
}

/** Flatten a quadratic Bezier into `segments` line segments (segments+1 points). */
export function flattenQuadraticBezier(p0: Point, p1: Point, p2: Point, segments = 16): Point[] {
  const n = Math.max(1, Math.floor(segments))
  const out: Point[] = [{ ...p0 }]
  for (let i = 1; i <= n; i++) out.push(quadraticBezierPoint(p0, p1, p2, i / n))
  return out
}
