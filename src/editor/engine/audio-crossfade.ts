// Pure audio crossfade (parity line 210 — "audio sync"). Mixes two
// overlapping sample buffers over a crossfade region with a selectable
// curve, so the timeline can blend one clip out as the next fades in.
// Pure data; no playback, no decoding.

export type CrossfadeCurve = 'linear' | 'equal-power'

/** Mix `a` (fading out) and `b` (fading in) over the last `overlap` samples
 *  of `a` and the first `overlap` of `b`; the result length is
 *  a.length + b.length - overlap. Outside the overlap region each side passes
 *  through unchanged. An empty side returns the other side; a non-positive
 *  overlap returns `a`; overlap clamps to the shorter buffer. */
export function crossfadeSamples(
  a: ReadonlyArray<number>, b: ReadonlyArray<number>, overlap: number,
  curve: CrossfadeCurve = 'linear',
): number[] {
  if (a.length === 0) return [...b]
  if (b.length === 0) return [...a]
  const ov = Math.max(0, Math.min(Math.floor(overlap), Math.min(a.length, b.length)))
  if (ov === 0) return [...a]
  const s = a.length - ov
  const out: number[] = []
  for (let i = 0; i < s; i++) out.push(a[i])
  for (let i = 0; i < ov; i++) {
    const t = i / ov
    const gOut = curve === 'equal-power' ? Math.cos((t * Math.PI) / 2) : 1 - t
    const gIn = curve === 'equal-power' ? Math.sin((t * Math.PI) / 2) : t
    out.push(a[s + i] * gOut + b[i] * gIn)
  }
  for (let i = ov; i < b.length; i++) out.push(b[i])
  return out
}
