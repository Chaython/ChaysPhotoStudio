// Pure stroke outline expansion (expand-to-shape core, parity line 200).
// Turns an open polyline with per-point widths into a closed outline polygon:
// left offsets forward, right offsets backward, each along the segment normal
// by half the point width. Pure math; no canvas.

export interface StrokePoint { x: number; y: number; width: number }

/** Expand an open polyline stroke into a closed outline polygon (left side
 *  forward, right side reversed). Each side is offset by half the point width
 *  along the per-segment unit normal. Fewer than two points yield []. */
export function expandStrokeOutline(points: readonly StrokePoint[]): Array<{ x: number; y: number }> {
  const n = points.length
  if (n < 2) return []
  const left: Array<{ x: number; y: number }> = []
  const right: Array<{ x: number; y: number }> = []
  for (let i = 0; i < n - 1; i++) {
    const a = points[i], b = points[i + 1]
    const dx = b.x - a.x, dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    if (len === 0) continue // degenerate segment contributes no outline
    const nx = -dy / len, ny = dx / len // unit normal
    const ha = a.width / 2, hb = b.width / 2
    left.push({ x: a.x + nx * ha, y: a.y + ny * ha })
    left.push({ x: b.x + nx * hb, y: b.y + ny * hb })
    right.push({ x: a.x - nx * ha, y: a.y - ny * ha })
    right.push({ x: b.x - nx * hb, y: b.y - ny * hb })
  }
  if (left.length === 0) return []
  return [...left, ...right.reverse()]
}
