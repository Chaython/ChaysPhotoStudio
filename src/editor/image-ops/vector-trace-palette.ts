// Pure palette/full-colour raster tracing (parity row 102 — the
// "palette/full-colour tracing" gap). Quantizes the opaque pixels into a
// deterministic frequency-sorted palette, then reuses the monochrome
// silhouette tracer per palette colour (white-on-black masks) so every
// colour region becomes editable Bézier paths carrying its source colour.
// Deterministic; the source image is never mutated.
import { traceRasterToPaths, type RasterTracePath } from './vector-trace'

export interface PaletteTraceOptions {
  /** Quantization bins per channel (2..16); default 4. */
  levels?: number
  /** Maximum palette entries kept, by pixel frequency; default 16. */
  maxColors?: number
  /** Pixels below this alpha are excluded; default 8. */
  alphaThreshold?: number
  minArea?: number
  simplify?: number
  smoothness?: number
  maxPaths?: number
  maxPixels?: number
  maxEdges?: number
}

export interface PaletteTraceEntry {
  color: [number, number, number]
  count: number
  paths: RasterTracePath[]
}

export interface PaletteTraceResult { palette: PaletteTraceEntry[] }

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

/** Trace every palette colour of an opaque-pixel quantization into its own
 *  Bézier paths, sorted by pixel frequency (ties broken by quantization key). */
export function traceRasterToPalette(
  image: { width: number; height: number; data: Uint8ClampedArray },
  options: PaletteTraceOptions = {},
): PaletteTraceResult {
  const { width, height, data } = image
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('Palette trace requires a non-empty image')
  }
  if (data.length !== width * height * 4) {
    throw new Error('Palette trace image data length does not match its dimensions')
  }
  const maxPixels = Math.max(1, Math.floor(options.maxPixels ?? 8_000_000))
  if (width * height > maxPixels) {
    throw new Error('Palette trace pixel limit exceeded; resize or crop the source first')
  }
  const levels = clamp(Math.floor(options.levels ?? 4), 2, 16)
  const maxColors = clamp(Math.floor(options.maxColors ?? 16), 1, levels ** 3)
  const alphaThreshold = clamp(Math.round(options.alphaThreshold ?? 8), 0, 255)
  const bin = (v: number) => clamp(Math.floor((v / 256) * levels), 0, levels - 1)
  const keyOf = (r: number, g: number, b: number) => bin(r) * levels * levels + bin(g) * levels + bin(b)
  const counts = new Map<number, number>()
  for (let p = 0; p < width * height; p++) {
    const i = p * 4
    if (data[i + 3] < alphaThreshold) continue
    const k = keyOf(data[i], data[i + 1], data[i + 2])
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const center = (b: number) => Math.round((b + 0.5) * (256 / levels))
  const palette = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, maxColors)
    .map(([k, count]) => {
      const rr = Math.floor(k / (levels * levels))
      const gg = Math.floor(k / levels) % levels
      const bb = k % levels
      return { key: k, color: [center(rr), center(gg), center(bb)] as [number, number, number], count }
    })
  const traceOptions = {
    threshold: 127, darkForeground: false, alphaThreshold,
    minArea: options.minArea, simplify: options.simplify, smoothness: options.smoothness,
    maxPaths: options.maxPaths, maxPixels, maxEdges: options.maxEdges,
  }
  const result: PaletteTraceEntry[] = []
  for (const entry of palette) {
    const maskData = new Uint8ClampedArray(width * height * 4)
    for (let p = 0; p < width * height; p++) {
      const i = p * 4
      const on = data[i + 3] >= alphaThreshold && keyOf(data[i], data[i + 1], data[i + 2]) === entry.key
      maskData[i] = on ? 255 : 0
      maskData[i + 1] = on ? 255 : 0
      maskData[i + 2] = on ? 255 : 0
      maskData[i + 3] = data[i + 3]
    }
    const traced = traceRasterToPaths({ width, height, data: maskData }, traceOptions)
    result.push({ color: entry.color, count: entry.count, paths: traced.paths })
  }
  return { palette: result }
}
