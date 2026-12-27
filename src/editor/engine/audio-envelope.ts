// Pure audio-envelope and onset primitives (parity line 210 — "audio
// sync"). Computes a per-window RMS envelope from a sample buffer and
// detects onset peaks (local maxima above zero) deduped by a minimum
// distance, the analysis half of syncing animation to audio. Pure data;
// no decoding, no canvas.

/** RMS envelope: one root-mean-square value per non-overlapping window of
 *  `windowSize` samples (the final window may be short). Empty input yields
 *  an empty envelope. */
export function computeRmsEnvelope(
  samples: ReadonlyArray<number>, windowSize: number,
): number[] {
  const w = Math.max(1, Math.floor(windowSize))
  if (samples.length === 0) return []
  const out: number[] = []
  for (let start = 0; start < samples.length; start += w) {
    let sum = 0, count = 0
    const end = Math.min(start + w, samples.length)
    for (let i = start; i < end; i++) { sum += samples[i] * samples[i]; count++ }
    out.push(count > 0 ? Math.sqrt(sum / count) : 0)
  }
  return out
}

/** Onset peaks: indices of local maxima strictly above zero, keeping the
 *  first peak of any cluster within `minDistance` samples. Plateaus keep
 *  their first index; an empty envelope yields no peaks. */
export function detectOnsetPeaks(envelope: ReadonlyArray<number>, minDistance = 1): number[] {
  const n = envelope.length
  if (n === 0) return []
  const d = Math.max(1, Math.floor(minDistance))
  const peaks: number[] = []
  for (let i = 0; i < n; i++) {
    const v = envelope[i]
    const prev = i > 0 ? envelope[i - 1] : -Infinity
    const next = i < n - 1 ? envelope[i + 1] : -Infinity
    if (v > 0 && v > prev && v >= next) {
      if (peaks.length === 0 || i - peaks[peaks.length - 1] >= d) peaks.push(i)
    }
  }
  return peaks
}
