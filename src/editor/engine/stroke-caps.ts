// Pure stroke end caps (butt/square/round) for open strokes (parity line
// 200). Complements the stroke outline expansion and miter join: each end
// segment gets a cap polygon outward from its endpoint. Pure math; no canvas.

export type StrokeCap = 'butt' | 'square' | 'round'

export interface CapPoint { x: number; y: number; width: number }

/** Cap polygons for both ends of an open polyline. butt yields none;
 *  square extends a half-width rectangle past the endpoint; round fans a
 *  semicircle of the endpoint half width over `segments` steps. Fewer than
 *  two points yield []. */
export function strokeCapPolygons(
  points: readonly CapPoint[], cap: StrokeCap, segments = 16,
): Array<Array<{ x: number; y: number }>> {
  const n = points.length
  if (n < 2 || cap === 'butt') return []
  const out: Array<Array<{ x: number; y: number }>> = []
  const ends: Array<{ p: CapPoint; dir: { x: number; y: number } }> = [
    { p: points[0], dir: { x: points[0].x - points[1].x, y: points[0].y - points[1].y } },
    { p: points[n - 1], dir: { x: points[n - 1].x - points[n - 2].x, y: points[n - 1].y - points[n - 2].y } },
  ]
  for (const { p, dir } of ends) {
    const len = Math.hypot(dir.x, dir.y)
    if (len === 0) continue
    const dx = dir.x / len, dy = dir.y / len
    const nx = -dy, ny = dx
    const hw = p.width / 2
    if (cap === 'square') {
      out.push([
        { x: p.x - nx * hw, y: p.y - ny * hw },
        { x: p.x + dx * hw - nx * hw, y: p.y + dy * hw - ny * hw },
        { x: p.x + dx * hw + nx * hw, y: p.y + dy * hw + ny * hw },
        { x: p.x + nx * hw, y: p.y + ny * hw },
      ])
    } else {
      const poly: Array<{ x: number; y: number }> = []
      const steps = Math.max(2, Math.round(segments))
      for (let i = 0; i <= steps; i++) {
        const t = -Math.PI / 2 + (Math.PI * i) / steps
        poly.push({ x: p.x + hw * (dx * Math.cos(t) + nx * Math.sin(t)), y: p.y + hw * (dy * Math.cos(t) + ny * Math.sin(t)) })
      }
      out.push(poly)
    }
  }
  return out
}
