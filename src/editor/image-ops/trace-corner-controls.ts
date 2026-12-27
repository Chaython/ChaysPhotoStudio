// Pure trace corner controls (parity row 102 — the "richer edge/corner
// controls" gap). Classifies polyline vertices into sharp corners vs smooth
// joins by the turning angle between adjacent segments, so traced paths can
// keep hard corners and smooth the rest. Pure data; no canvas.

export interface CornerControl { index: number; isCorner: boolean; turnDegrees: number }

/** Turning angle (0..180 degrees) at each vertex between its adjacent
 *  segments; closed paths wrap the first/last join. null on degenerate input
 *  (fewer than 3 points or a zero-length segment). */
export function classifyCornerControls(
  points: ReadonlyArray<{ x: number; y: number }>,
  cornerAngleDeg = 100,
  closed = false,
): CornerControl[] | null {
  const n = points.length
  if (n < 3) return null
  if (!Number.isFinite(cornerAngleDeg)) return null
  const threshold = Math.max(0, Math.min(180, cornerAngleDeg))
  const out: CornerControl[] = []
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]
    const curr = points[i]
    const next = points[(i + 1) % n]
    if (!closed && (i === 0 || i === n - 1)) { out.push({ index: i, isCorner: false, turnDegrees: 0 }); continue }
    const ax = curr.x - prev.x, ay = curr.y - prev.y
    const bx = next.x - curr.x, by = next.y - curr.y
    if (ax === 0 && ay === 0) return null
    if (bx === 0 && by === 0) return null
    const dot = ax * bx + ay * by
    const cross = ax * by - ay * bx
    const turn = Math.atan2(Math.abs(cross), dot) * 180 / Math.PI
    out.push({ index: i, isCorner: turn >= threshold, turnDegrees: turn })
  }
  return out
}
