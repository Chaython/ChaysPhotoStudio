// Pure keyframe-track sampling (parity line 210 — "interpolation"). Samples
// a numeric value track at an arbitrary time: clamped at the endpoints,
// linearly interpolated between surrounding keyframes with an optional
// easing applied to the local parameter. Pure data; no canvas (the plugin's
// interpolateFrames is canvas-bound).

export interface Keyframe { time: number; value: number }

export type Easing = (t: number) => number

/** Sample `track` (keyframes, any order) at `time` with `easing` (default
 *  linear). Endpoints clamp to the first/last value; null for an empty track
 *  or a non-finite time. */
export function sampleKeyframeTrack(
  track: ReadonlyArray<Keyframe>, time: number, easing: Easing = t => t,
): number | null {
  if (track.length === 0 || !Number.isFinite(time)) return null
  const sorted = track.slice().sort((a, b) => a.time - b.time)
  if (time <= sorted[0].time) return sorted[0].value
  const last = sorted[sorted.length - 1]
  if (time >= last.time) return last.value
  for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i], b = sorted[i + 1]
    if (time >= a.time && time <= b.time) {
      const span = b.time - a.time
      if (span <= 0) return b.value
      const t = Math.max(0, Math.min(1, (time - a.time) / span))
      return a.value + (b.value - a.value) * easing(t)
    }
  }
  return last.value
}
