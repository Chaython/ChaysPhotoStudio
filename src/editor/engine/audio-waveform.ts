// Pure audio waveform peaks (parity line 210 — "audio sync" display half).
// Reduces a sample buffer to per-bucket min/max peak pairs and maps them to
// a filled waveform polygon, for drawing the waveform in the animation
// timeline. Pure data; no decoding, no canvas.

export interface WaveformBucket { min: number; max: number }

/** Per-bucket min/max peaks over non-overlapping sample buckets (the final
 *  bucket may be short); empty input yields an empty array. */
export function computeWaveformPeaks(samples: ReadonlyArray<number>, buckets: number): WaveformBucket[] {
  const n = Math.max(1, Math.floor(buckets))
  if (samples.length === 0) return []
  const size = samples.length / n
  const out: WaveformBucket[] = []
  for (let b = 0; b < n; b++) {
    const start = Math.floor(b * size)
    const end = Math.min(samples.length, Math.floor((b + 1) * size))
    let min = Infinity, max = -Infinity
    for (let i = start; i < end; i++) {
      if (samples[i] < min) min = samples[i]
      if (samples[i] > max) max = samples[i]
    }
    out.push({ min: min === Infinity ? 0 : min, max: max === -Infinity ? 0 : max })
  }
  return out
}

/** Map peak buckets to a filled waveform polygon: the top edge (bucket max)
 *  left to right, then the bottom edge (bucket min) right to left. Values
 *  scale linearly over the global min/max; a flat waveform (zero span) and
 *  non-positive dimensions yield an empty polygon. */
export function waveformPolygonPoints(
  peaks: ReadonlyArray<WaveformBucket>, width: number, height: number,
): Array<{ x: number; y: number }> {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0) || peaks.length === 0) return []
  let gMin = Infinity, gMax = -Infinity
  for (const p of peaks) { if (p.min < gMin) gMin = p.min; if (p.max > gMax) gMax = p.max }
  const span = gMax - gMin
  if (!(span > 0)) return []
  const y = (v: number) => ((gMax - v) / span) * (h - 1)
  const x = (b: number) => ((b + 0.5) / peaks.length) * (w - 1)
  const top: Array<{ x: number; y: number }> = []
  const bottom: Array<{ x: number; y: number }> = []
  for (let b = 0; b < peaks.length; b++) {
    top.push({ x: x(b), y: y(peaks[b].max) })
    bottom.push({ x: x(b), y: y(peaks[b].min) })
  }
  return [...top, ...bottom.reverse()]
}
