// Pure animation retiming (parity line 210 — "timeline tracks"). Scales all
// frame hold times proportionally so the sequence totals `targetMs`, with
// integer-millisecond rounding and the remainder distributed to the largest
// fractional parts. Pure data; no canvas.

/** Proportionally rescale `durations` to sum to `targetMs` (rounded to whole
 *  milliseconds); null for an empty list, a non-positive total, or a
 *  non-positive target. The result always sums to exactly round(targetMs). */
export function retimeDurations(durations: ReadonlyArray<number>, targetMs: number): number[] | null {
  if (durations.length === 0) return null
  const total = durations.reduce((s, d) => s + d, 0)
  if (!(total > 0) || !(targetMs > 0)) return null
  const target = Math.round(targetMs)
  const scaled = durations.map(d => (d / total) * target)
  const out = scaled.map(Math.floor)
  let remainder = target - out.reduce((s, f) => s + f, 0)
  const order = scaled
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac)
  for (let k = 0; remainder > 0; k++, remainder--) out[order[k % order.length].i] += 1
  return out
}
