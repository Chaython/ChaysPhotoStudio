// Pure selection-mask rasterization (parity line 182 — the "wiring
// feathering/chaikin into editable-path smoothing/mask rasterization
// remains" gap). Rasterizes a polygon into mask alpha with even-odd scanline
// fill, optionally Chaikin-smoothing the polygon first and feathering the
// result — chaining the shared chaikinSmooth and featherMaskPixels
// primitives. Pure data; no canvas.
import { chaikinSmooth } from './chaikin-smooth'
import { featherMaskPixels } from './mask-feather'

export interface RasterizeMaskOptions {
  /** Chaikin iterations applied before rasterization (0 = none). */
  smoothIterations?: number
  /** Gaussian feather radius applied after rasterization (< 0.5 = none). */
  featherRadius?: number
}

/** Rasterize a closed polygon into a w×h mask alpha buffer (even-odd
 *  scanline fill at pixel centers). Non-positive dimensions yield an empty
 *  buffer; fewer than three points or non-finite coordinates yield an
 *  all-zero mask of the requested size. */
export function rasterizePolygonMask(
  points: readonly { x: number; y: number }[], width: number, height: number,
): Uint8ClampedArray {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0)) return new Uint8ClampedArray(0)
  const out = new Uint8ClampedArray(w * h)
  if (points.length < 3 || !points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return out
  const xs: number[] = []
  for (let y = 0; y < h; y++) {
    const py = y + 0.5
    xs.length = 0
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length]
      if ((py >= Math.min(a.y, b.y)) && (py < Math.max(a.y, b.y))) {
        xs.push(a.x + ((py - a.y) / (b.y - a.y)) * (b.x - a.x))
      }
    }
    if (xs.length < 2) continue
    xs.sort((p, q) => p - q)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.ceil(xs[k] - 0.5), x1 = Math.floor(xs[k + 1] - 0.5)
      for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) out[y * w + x] = 255
    }
  }
  return out
}

/** Smooth (Chaikin) + rasterize + feather in one pipeline: the polygon is
 *  corner-cut `smoothIterations` times (closed), rasterized with even-odd
 *  fill, then feathered when `featherRadius` >= 0.5. Invalid geometry falls
 *  back to the plain rasterizer guards. */
export function rasterizeSmoothedPolygonMask(
  points: readonly { x: number; y: number }[], width: number, height: number,
  options: RasterizeMaskOptions = {},
): Uint8ClampedArray {
  const iterations = Math.max(0, Math.floor(options.smoothIterations ?? 0))
  const smoothed = iterations > 0 ? chaikinSmooth(points, iterations, true) : points
  let alpha = rasterizePolygonMask(smoothed, width, height)
  const radius = options.featherRadius ?? 0
  if (radius >= 0.5 && alpha.length > 0) alpha = featherMaskPixels(alpha, Math.floor(width), Math.floor(height), radius)
  return alpha
}
