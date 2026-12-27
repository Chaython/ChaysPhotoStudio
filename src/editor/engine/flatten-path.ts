// Pure editable-path flattening (parity line 196 — the "wiring it into
// boolean reconstruction/rendering remains" gap). Converts editable Bezier
// path anchors (in/out handles) into polyline point lists via the shared
// flattenCubicBezier primitive — the curve->polyline step boolean
// reconstruction and rendering consume. Pure data; no canvas.
import { flattenCubicBezier, type Point } from './bezier-flatten'
import type { PathAnchor } from '../types'

/** Flatten editable path anchors into a polyline. Each anchor pair becomes a
 *  cubic segment (anchor out-handle -> next anchor in-handle); `closed` wraps
 *  the last anchor back to the first. Fewer than two anchors, non-finite
 *  coordinates or a non-positive segment count yield an empty polyline. */
export function flattenPathAnchors(
  anchors: readonly PathAnchor[], closed = false, segments = 16,
): Point[] {
  const n = Math.max(1, Math.floor(segments))
  if (anchors.length < 2) return []
  if (!anchors.every(a => Number.isFinite(a.x) && Number.isFinite(a.y) &&
    Number.isFinite(a.inX) && Number.isFinite(a.inY) &&
    Number.isFinite(a.outX) && Number.isFinite(a.outY))) return []
  const out: Point[] = [{ x: anchors[0].x, y: anchors[0].y }]
  const count = closed ? anchors.length : anchors.length - 1
  for (let i = 0; i < count; i++) {
    const a = anchors[i], b = anchors[(i + 1) % anchors.length]
    const seg = flattenCubicBezier(
      { x: a.x, y: a.y },
      { x: a.x + a.outX, y: a.y + a.outY },
      { x: b.x + b.inX, y: b.y + b.inY },
      { x: b.x, y: b.y },
      n,
    )
    for (let j = 1; j < seg.length; j++) out.push(seg[j])
  }
  return out
}
