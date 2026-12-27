// Pure brush stamp spacing: generate dab centres at even arc-length intervals
// along a stroke polyline so stroke density stays constant regardless of input
// sample rate. Composes with polyline arc-length sampling. No canvas/DOM.
import { polylineLength, pointAtDistance, type Point, type PathSample } from './polyline-arc'

export interface StampSample extends PathSample {
  /** Arc-length distance of this stamp from the stroke start. */
  distance: number
}

/** Brush stamp samples along `points` at `spacing` arc-length units. The first
 *  stamp is always at distance 0 and the last lands exactly on the path end, so
 *  both endpoints are covered with no duplicate when `total` is a multiple of
 *  `spacing`. Spacing clamps to a positive minimum; degenerate paths yield []. */
export function brushStampSpacing(points: readonly Point[], spacing: number): StampSample[] {
  const s = Math.max(1e-6, spacing)
  const total = polylineLength(points)
  if (points.length === 0 || total <= 0) return []
  const out: StampSample[] = []
  for (let d = 0; d < total; d += s) {
    const sample = pointAtDistance(points, d)
    out.push({ point: sample.point, angle: sample.angle, distance: d })
  }
  const end = pointAtDistance(points, total)
  out.push({ point: end.point, angle: end.angle, distance: total })
  return out
}
