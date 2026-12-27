// Pure stroke width-profile sampling (parity line 200: Illustrator
// variable-width strokes). Maps a normalized position along a stroke to a
// width by linearly interpolating width points; t outside the profile clamps
// to the end widths. No canvas/DOM.
export interface WidthProfilePoint { t: number; width: number }

/** Sample the stroke width at normalized position t (0..1). */
export function sampleWidthProfile(points: readonly WidthProfilePoint[], t: number): number {
  if (points.length === 0) return 0
  if (points.length === 1) return points[0].width
  const sorted = [...points].sort((a, b) => a.t - b.t)
  const x = Math.max(0, Math.min(1, t))
  if (x <= sorted[0].t) return sorted[0].width
  if (x >= sorted[sorted.length - 1].t) return sorted[sorted.length - 1].width
  for (let i = 0; i < sorted.length - 1; i++) {
    const p = sorted[i], q = sorted[i + 1]
    if (x >= p.t && x <= q.t) {
      const span = q.t - p.t
      if (span <= 1e-9) return q.width
      return p.width + (q.width - p.width) * ((x - p.t) / span)
    }
  }
  return sorted[sorted.length - 1].width
}
