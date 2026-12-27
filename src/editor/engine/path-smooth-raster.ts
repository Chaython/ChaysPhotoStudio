// Pure editable-path smoothing rasterization (parity line 182 — the
// "editable-path smoothing wiring remains" gap). Flattens editable
// PathAnchor[] into a polyline (flattenPathAnchors) and runs the
// Chaikin-smoothed even-odd mask pipeline (rasterizeSmoothedPolygonMask)
// so an editable path rasterizes with corner-cut smoothing in one call.
// Pure data; no canvas.
import type { PathAnchor } from '../types'
import { flattenPathAnchors } from './flatten-path'
import { rasterizeSmoothedPolygonMask, type RasterizeMaskOptions } from './mask-rasterize'

export interface PathSmoothRasterOptions extends RasterizeMaskOptions {
  /** Bézier flattening segments per anchor pair; default 16. */
  segments?: number
}

/** Rasterize an editable path (anchors) with optional Chaikin smoothing and
 *  feathering. Empty buffer for non-positive dimensions; all-zero mask for
 *  degenerate geometry. */
export function rasterizeSmoothedPath(
  anchors: readonly PathAnchor[], width: number, height: number,
  options: PathSmoothRasterOptions = {}, closed = true,
): Uint8ClampedArray {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0)) return new Uint8ClampedArray(0)
  const points = flattenPathAnchors(anchors, closed, options.segments ?? 16)
  if (points.length < 3) return new Uint8ClampedArray(w * h)
  return rasterizeSmoothedPolygonMask(points, w, h, options)
}
