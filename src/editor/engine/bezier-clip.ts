// Pure Bézier segment clipping against a convex polygon (parity line 196 —
// Bézier-preserving reconstruction). Clips one cubic Bézier segment against
// each convex clip half-plane: curve/edge crossings are found by sampled
// sign changes refined with bisection, the segment is De Casteljau-split at
// them, and inside runs are returned as sub-segments. Pure data; no canvas.
import { cubicBezierPoint } from './bezier-flatten'
import type { PatchPoint } from './bezier-patch'

export interface BezierSegment { p0: PatchPoint; p1: PatchPoint; p2: PatchPoint; p3: PatchPoint }

function lerp(a: PatchPoint, b: PatchPoint, t: number): PatchPoint {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

/** De Casteljau split at local parameter t; returns the two halves. */
function splitSegment(seg: BezierSegment, t: number): [BezierSegment, BezierSegment] {
  const a = lerp(seg.p0, seg.p1, t)
  const b = lerp(seg.p1, seg.p2, t)
  const c = lerp(seg.p2, seg.p3, t)
  const d = lerp(a, b, t)
  const e = lerp(b, c, t)
  const f = lerp(d, e, t)
  return [
    { p0: seg.p0, p1: a, p2: d, p3: f },
    { p0: f, p1: e, p2: c, p3: seg.p3 },
  ]
}

function signedArea(points: ReadonlyArray<PatchPoint>): number {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  }
  return sum / 2
}

function isConvex(points: ReadonlyArray<PatchPoint>): boolean {
  let sign = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length], c = points[(i + 2) % points.length]
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (z === 0) continue
    if (sign === 0) sign = Math.sign(z)
    else if (Math.sign(z) !== sign) return false
  }
  return true
}

interface Piece { seg: BezierSegment; lo: number; hi: number }

/** Clip one segment against the half-plane left of edge a->b (CCW clip). */
function clipAgainstEdge(segments: readonly BezierSegment[], a: PatchPoint, b: PatchPoint): BezierSegment[] {
  const ex = b.x - a.x, ey = b.y - a.y
  const side = (p: PatchPoint) => ex * (p.y - a.y) - ey * (p.x - a.x)
  const pointAt = (seg: BezierSegment, t: number) => cubicBezierPoint(seg.p0, seg.p1, seg.p2, seg.p3, t)
  const out: BezierSegment[] = []
  for (const seg of segments) {
    const roots: number[] = []
    const samples = 64
    let prevT = 0
    let prevSide = side(pointAt(seg, 0))
    for (let i = 1; i <= samples; i++) {
      const t = i / samples
      const s = side(pointAt(seg, t))
      if ((prevSide < 0 && s >= 0) || (prevSide >= 0 && s < 0)) {
        let lo = prevT, hi = t, slo = prevSide
        for (let k = 0; k < 40; k++) {
          const mid = (lo + hi) / 2
          const sm = side(pointAt(seg, mid))
          if ((slo < 0 && sm >= 0) || (slo >= 0 && sm < 0)) hi = mid
          else { lo = mid; slo = sm }
        }
        roots.push((lo + hi) / 2)
      }
      prevT = t
      prevSide = s
    }
    if (roots.length === 0) {
      if (side(pointAt(seg, 0.5)) >= 0) out.push(seg)
      continue
    }
    let pieces: Piece[] = [{ seg, lo: 0, hi: 1 }]
    for (const r of roots) {
      const idx = pieces.findIndex(p => r > p.lo && r < p.hi)
      if (idx < 0) continue
      const p = pieces[idx]
      const local = (r - p.lo) / (p.hi - p.lo)
      const [left, right] = splitSegment(p.seg, local)
      pieces[idx] = { seg: left, lo: p.lo, hi: r }
      pieces.splice(idx + 1, 0, { seg: right, lo: r, hi: p.hi })
    }
    for (const p of pieces) {
      const mid = (p.lo + p.hi) / 2
      if (side(pointAt(p.seg, (mid - p.lo) / (p.hi - p.lo))) >= 0) out.push(p.seg)
    }
  }
  return out
}

/** Clip one cubic Bézier segment against convex `clip`; null on degenerate
 *  or non-convex input. Returns the inside sub-segments (curve preserved —
 *  no resampling); clip-edge connectors are not added. */
export function clipBezierSegmentToConvex(
  segment: BezierSegment,
  clip: ReadonlyArray<PatchPoint>,
): BezierSegment[] | null {
  if (clip.length < 3) return null
  if (!clip.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return null
  if (!isConvex(clip)) return null
  const pts = [segment.p0, segment.p1, segment.p2, segment.p3]
  if (!pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return null
  const ccw = clip.map(p => ({ ...p }))
  if (signedArea(ccw) < 0) ccw.reverse()
  let segments: BezierSegment[] = [segment]
  for (let i = 0; i < ccw.length && segments.length > 0; i++) {
    segments = clipAgainstEdge(segments, ccw[i], ccw[(i + 1) % ccw.length])
  }
  return segments
}

const BOUNDARY_EPS = 1e-6

/** True when p lies on the convex clip boundary within BOUNDARY_EPS. */
function onClipBoundary(p: PatchPoint, clip: ReadonlyArray<PatchPoint>): boolean {
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length]
    const ex = b.x - a.x, ey = b.y - a.y
    const len2 = ex * ex + ey * ey
    if (len2 === 0) continue
    const t = ((p.x - a.x) * ex + (p.y - a.y) * ey) / len2
    if (t < -BOUNDARY_EPS || t > 1 + BOUNDARY_EPS) continue
    const dx = p.x - (a.x + t * ex), dy = p.y - (a.y + t * ey)
    if (dx * dx + dy * dy <= BOUNDARY_EPS * BOUNDARY_EPS) return true
  }
  return false
}

/** Straight Bézier segment (control points at 1/3 and 2/3) between two points. */
function straightSegment(a: PatchPoint, b: PatchPoint): BezierSegment {
  return {
    p0: a,
    p1: { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 },
    p2: { x: a.x + 2 * (b.x - a.x) / 3, y: a.y + 2 * (b.y - a.y) / 3 },
    p3: b,
  }
}

/** Clip a whole Bézier path against convex `clip`: every segment is clipped,
 *  consecutive inside runs are kept in order, and a straight connector is
 *  inserted between two runs whose endpoints both lie on the clip boundary
 *  (zero-length joins are skipped). `closed` also wraps the last run to the
 *  first. null on degenerate or non-convex clip. */
export function clipBezierPathToConvex(
  path: ReadonlyArray<BezierSegment>,
  clip: ReadonlyArray<PatchPoint>,
  closed = false,
): BezierSegment[] | null {
  if (path.length === 0) return []
  if (clip.length < 3) return null
  if (!clip.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return null
  if (!isConvex(clip)) return null
  const ccw = clip.map(p => ({ ...p }))
  if (signedArea(ccw) < 0) ccw.reverse()
  const runs: BezierSegment[] = []
  for (const seg of path) {
    const clipped = clipBezierSegmentToConvex(seg, ccw)
    if (!clipped) return null
    runs.push(...clipped)
  }
  if (runs.length === 0) return []
  const out: BezierSegment[] = []
  for (let i = 0; i < runs.length; i++) {
    out.push(runs[i])
    const next = closed ? runs[(i + 1) % runs.length] : (i + 1 < runs.length ? runs[i + 1] : undefined)
    if (!next) continue
    const end = runs[i].p3, start = next.p0
    const dist = Math.hypot(end.x - start.x, end.y - start.y)
    if (dist <= BOUNDARY_EPS) continue
    if (onClipBoundary(end, ccw) && onClipBoundary(start, ccw)) {
      out.push(straightSegment(end, start))
    }
  }
  return out
}
