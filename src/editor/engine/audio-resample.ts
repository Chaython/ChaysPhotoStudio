// Pure audio resampling (parity line 210 — "audio sync"). Linearly
// interpolates a sample buffer from one sample rate to another, so timeline
// audio can be converted between rates. Pure data; no playback, no decoding.

/** Linearly resample `samples` from `fromRate` to `toRate` Hz; the output
 *  length is round(samples.length * toRate / fromRate) (>= 1). Empty input
 *  and non-positive rates yield an empty array; equal rates return a copy. */
export function resampleAudio(samples: ReadonlyArray<number>, fromRate: number, toRate: number): number[] {
  if (samples.length === 0 || !(fromRate > 0) || !(toRate > 0)) return []
  if (fromRate === toRate) return [...samples]
  const outLen = Math.max(1, Math.round((samples.length * toRate) / fromRate))
  const step = fromRate / toRate
  const out: number[] = new Array(outLen)
  const last = samples.length - 1
  for (let j = 0; j < outLen; j++) {
    const pos = Math.min(last, j * step)
    const i0 = Math.floor(pos)
    const i1 = Math.min(last, i0 + 1)
    const frac = pos - i0
    out[j] = samples[i0] + (samples[i1] - samples[i0]) * frac
  }
  return out
}
