// Pure blend distribution along a spine (parity line 199 — "step/spacing
// control, orientation"). Places evenly-arc-length-spaced blend samples
// along a spine polyline, each carrying the spine tangent direction at its
// position, so the blend tool UI can orient intermediate shapes along the
// path. Pure data; no canvas.

export interface SpineSample {
  /** Normalized arc-length position 0..1. */
  t: number
  x: number; y: number
  /** Unit tangent direction at the sample, in radians. */
  angle: number
}

export interface DistributeOptions {
  /** Number of samples (default 2, clamped to >= 1). */
  count?: number
  /** Include the endpoint samples t=0 and t=1; default true. */
  endpoints?: boolean
}

/** Distribute `count` samples along `spine` at even arc-length spacing;
 *  null for a spine with fewer than two distinct points or zero length.
 *  With `endpoints` the samples span t=0..1; otherwise they sit at the
 *  interior fractions (i+1)/(count+1). */
export function distributeAlongSpine(
  spine: readonly { x: number; y: number }[], opts: DistributeOptions = {},
): SpineSample[] | null {
  if (spine.length < 2) return null
  const segLen: number[] = []
  let total = 0
  for (let i = 0; i + 1 < spine.length; i++) {
    const dx = spine[i + 1].x - spine[i].x
    const dy = spine[i + 1].y - spine[i].y
    const len = Math.hypot(dx, dy)
    segLen.push(len)
    total += len
  }
  if (!(total > 0)) return null
  const count = Math.max(1, Math.floor(opts.count ?? 2))
  const endpoints = opts.endpoints ?? true
  const out: SpineSample[] = []
  for (let i = 0; i < count; i++) {
    const t = endpoints
      ? (count === 1 ? 0 : i / (count - 1))
      : (i + 1) / (count + 1)
    const s = t * total
    let acc = 0, seg = 0
    while (seg < segLen.length - 1 && acc + segLen[seg] < s) { acc += segLen[seg]; seg++ }
    const local = segLen[seg] > 0 ? (s - acc) / segLen[seg] : 0
    const a = spine[seg], b = spine[seg + 1]
    out.push({
      t,
      x: a.x + (b.x - a.x) * local,
      y: a.y + (b.y - a.y) * local,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    })
  }
  return out
}
