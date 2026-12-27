// Pure measurement computation (parity: the GIMP/Photoshop measurement tool).
// Computes the value for a measurement from its points: distance between two
// points, the angle at a vertex, polygon area (shoelace) and closed perimeter.
// Pure data; no canvas, no UI.

export type MeasurementType = 'distance' | 'angle' | 'area' | 'perimeter'

export interface Pt { x: number; y: number }

/** Compute a measurement value from `points` in pixels; null when the type
 *  needs more points than provided or the geometry is degenerate. */
export function computeMeasurementValue(points: ReadonlyArray<Pt>, type: MeasurementType): number | null {
  switch (type) {
    case 'distance': {
      if (points.length < 2) return null
      return Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)
    }
    case 'angle': {
      if (points.length < 3) return null
      const a = points[0], v = points[1], b = points[2]
      const v1x = a.x - v.x, v1y = a.y - v.y, v2x = b.x - v.x, v2y = b.y - v.y
      const m1 = Math.hypot(v1x, v1y), m2 = Math.hypot(v2x, v2y)
      if (!(m1 > 0 && m2 > 0)) return null
      const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)))
      return (Math.acos(cos) * 180) / Math.PI
    }
    case 'area': {
      if (points.length < 3) return null
      let s = 0
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length]
        s += a.x * b.y - b.x * a.y
      }
      return Math.abs(s) / 2
    }
    case 'perimeter': {
      if (points.length < 2) return null
      let s = 0
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length]
        s += Math.hypot(b.x - a.x, b.y - a.y)
      }
      return s
    }
  }
}
