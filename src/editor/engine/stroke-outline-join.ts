// Pure miter join computation for variable-width stroke joins (parity line
// 200). Given three consecutive polyline points and a half width, returns the
// left/right outer miter points, or null when the join degenerates (zero-
// length segment, reversal) or the miter length exceeds the miter limit
// (callers fall back to a bevel). Pure math; no canvas.

export interface JoinPoints { left: { x: number; y: number }; right: { x: number; y: number } }

/** Compute the miter join at vertex `b` between segments a->b and b->c.
 *  `halfWidth` is half the stroke width; `miterLimit` caps the miter length
 *  (relative to halfWidth) beyond which the join returns null (bevel). */
export function miterJoin(
  a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number },
  halfWidth: number, miterLimit = 4,
): JoinPoints | null {
  if (halfWidth <= 0) return null
  const d1x = b.x - a.x, d1y = b.y - a.y
  const d2x = c.x - b.x, d2y = c.y - b.y
  const l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y)
  if (l1 === 0 || l2 === 0) return null
  const n1x = -d1y / l1, n1y = d1x / l1
  const n2x = -d2y / l2, n2y = d2x / l2
  const sx = n1x + n2x, sy = n1y + n2y
  const sl = Math.hypot(sx, sy)
  if (sl === 0) return null // exact reversal — no miter direction
  const mx = sx / sl, my = sy / sl
  const cosHalf = mx * n1x + my * n1y
  if (cosHalf <= 0) return null
  const len = halfWidth / cosHalf
  if (len > miterLimit * halfWidth) return null
  return {
    left: { x: b.x + mx * len, y: b.y + my * len },
    right: { x: b.x - mx * len, y: b.y - my * len },
  }
}
