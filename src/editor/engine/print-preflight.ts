// Pure print preflight on separation plates (parity rows 206/224 — the
// "preflight remains" gap). Total ink coverage per pixel (sum of the four
// plates rescaled to percent), over-limit pixel counting against an ink cap,
// and the highest coverage. Pure data; no canvas.

export interface PlatePreflight {
  /** Per-pixel total ink coverage in percent (0-400 scale). */
  coverage: Float32Array
  /** Number of pixels whose coverage exceeds the limit. */
  overLimitCount: number
  /** Highest per-pixel coverage in percent. */
  maxCoverage: number
  /** True when any pixel exceeds the limit. */
  hasOverLimit: boolean
}

/** Preflight separation plates against an ink limit (percent; typical offset
 *  press ~240-320). Each plate channel is 0-255 ink coverage; the four are
 *  summed and rescaled to percent via /2.55. Non-positive pixel count yields
 *  an empty report with no over-limit pixels. */
export function inspectPlatePreflight(
  plates: { c: Uint8Array; m: Uint8Array; y: Uint8Array; k: Uint8Array },
  pixelCount: number,
  inkLimit = 300,
): PlatePreflight {
  const n = pixelCount > 0 ? pixelCount : 0
  const coverage = new Float32Array(n)
  let overLimitCount = 0
  let maxCoverage = 0
  for (let i = 0; i < n; i++) {
    const total = (plates.c[i] + plates.m[i] + plates.y[i] + plates.k[i]) / 2.55
    coverage[i] = total
    if (total > maxCoverage) maxCoverage = total
    if (total > inkLimit) overLimitCount++
  }
  return { coverage, overLimitCount, maxCoverage, hasOverLimit: overLimitCount > 0 }
}
