// Pure contour ramp sampling (layer-effect bevel / inner-shadow contours). A
// contour is a 1D ramp of {pos, value} points; sample it at t in [0,1] with
// linear interpolation and endpoint clamping. Input is sorted defensively, so
// unsorted ramps work. Pure math; no canvas.
export interface ContourPoint { pos: number; value: number }

/** Sample a contour ramp at `t` (clamped to [0,1]). Empty ramp yields 0; a
 *  single point is its value; otherwise linear interpolation between the
 *  bracketing points with endpoint clamping. */
export function sampleContour(ramp: readonly ContourPoint[], t: number): number {
  if (ramp.length === 0) return 0
  const pts = [...ramp].sort((a, b) => a.pos - b.pos)
  const x = Math.max(0, Math.min(1, t))
  if (pts.length === 1) return pts[0].value
  if (x <= pts[0].pos) return pts[0].value
  const last = pts[pts.length - 1]
  if (x >= last.pos) return last.value
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1]
    if (x >= a.pos && x <= b.pos) {
      const span = b.pos - a.pos
      const f = span <= 0 ? 0 : (x - a.pos) / span
      return a.value + (b.value - a.value) * f
    }
  }
  return last.value
}
