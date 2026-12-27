// Pure palette-trace control resolution (parity line 118 — "full-colour
// trace controls"). Normalizes trace options into a resolved control set:
// every field clamped to its valid range with a safe default for missing or
// invalid values, so the tracer and UI never observe out-of-range controls.
// Pure data; no canvas.

export interface TraceControlOptions {
  /** Quantization bins per channel (2..16); default 4. */
  levels?: number
  /** Maximum palette entries (1..256); default 16. */
  maxColors?: number
  /** Alpha exclusion threshold (0..255); default 8. */
  alphaThreshold?: number
  /** Minimum region area in pixels; default 0. */
  minArea?: number
  /** Simplification tolerance; default 0. */
  simplify?: number
  /** Smoothing amount; default 0. */
  smoothness?: number
  /** Path cap (0 = unlimited); default 0. */
  maxPaths?: number
  /** Pixel cap (0 = unlimited); default 0. */
  maxPixels?: number
  /** Edge cap (0 = unlimited); default 0. */
  maxEdges?: number
}

export interface ResolvedTraceControls {
  levels: number
  maxColors: number
  alphaThreshold: number
  minArea: number
  simplify: number
  smoothness: number
  maxPaths: number
  maxPixels: number
  maxEdges: number
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const fin = (v: number | undefined, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback

/** Resolve trace options into a fully-clamped control set; missing, NaN or
 *  non-finite inputs fall back to their defaults. */
export function resolvePaletteTraceControls(
  options: TraceControlOptions = {},
): ResolvedTraceControls {
  return {
    levels: Math.round(clamp(fin(options.levels, 4), 2, 16)),
    maxColors: Math.round(clamp(fin(options.maxColors, 16), 1, 256)),
    alphaThreshold: Math.round(clamp(fin(options.alphaThreshold, 8), 0, 255)),
    minArea: Math.max(0, Math.round(fin(options.minArea, 0))),
    simplify: Math.max(0, fin(options.simplify, 0)),
    smoothness: Math.max(0, fin(options.smoothness, 0)),
    maxPaths: Math.max(0, Math.round(fin(options.maxPaths, 0))),
    maxPixels: Math.max(0, Math.round(fin(options.maxPixels, 0))),
    maxEdges: Math.max(0, Math.round(fin(options.maxEdges, 0))),
  }
}
