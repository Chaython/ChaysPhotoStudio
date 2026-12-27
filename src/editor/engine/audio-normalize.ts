// Pure audio level normalisation (parity line 210 — "audio sync"). Scales a
// sample buffer so its loudest sample hits a target peak, and applies a
// decibel gain. Pure data; no playback, no decoding.

/** Scale `samples` so the maximum absolute value equals `targetPeak`
 *  (clamped 0..1); silent input (max 0) and a non-positive target return a
 *  copy. Empty input returns empty. */
export function normalizeAudioPeak(samples: ReadonlyArray<number>, targetPeak = 0.99): number[] {
  if (samples.length === 0) return []
  let max = 0
  for (const s of samples) { const a = Math.abs(s); if (a > max) max = a }
  const target = Math.max(0, Math.min(1, targetPeak))
  if (max === 0 || target === 0) return [...samples]
  const gain = target / max
  return samples.map(s => s * gain)
}

/** Apply a decibel gain (0 dB = unchanged, +6 dB ≈ x2); empty returns empty. */
export function applyAudioGainDb(samples: ReadonlyArray<number>, gainDb: number): number[] {
  if (samples.length === 0) return []
  const g = Math.pow(10, gainDb / 20)
  return samples.map(s => s * g)
}
