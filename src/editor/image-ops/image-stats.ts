// Pure image statistics (analysis for auto-adjustments). Computes per-channel
// min/max/mean/median and 5th/95th percentiles plus luminance stats over the
// opaque pixels of an RGBA buffer. Pure data; no canvas.

export interface ChannelStats { min: number; max: number; mean: number; median: number; p05: number; p95: number }
export interface ImageStats {
  red: ChannelStats; green: ChannelStats; blue: ChannelStats; luminance: ChannelStats
  /** Number of pixels counted (alpha >= 8). */
  opaquePixels: number
}

function statsOf(values: number[]): ChannelStats {
  const sorted = [...values].sort((a, b) => a - b)
  const n = sorted.length
  const min = sorted[0], max = sorted[n - 1]
  const mean = values.reduce((s, v) => s + v, 0) / n
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2
  const p05 = sorted[Math.floor(0.05 * (n - 1))]
  const p95 = sorted[Math.floor(0.95 * (n - 1))]
  return { min, max, mean, median, p05, p95 }
}

/** Per-channel statistics over opaque pixels (alpha >= 8); null when the
 *  buffer is empty or has no opaque pixels. */
export function imageStatistics(pixels: Uint8ClampedArray): ImageStats | null {
  const r: number[] = [], g: number[] = [], b: number[] = [], l: number[] = []
  let opaque = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 8) continue
    opaque++
    r.push(pixels[i]); g.push(pixels[i + 1]); b.push(pixels[i + 2])
    l.push(0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2])
  }
  if (opaque === 0) return null
  return { red: statsOf(r), green: statsOf(g), blue: statsOf(b), luminance: statsOf(l), opaquePixels: opaque }
}
