// Pure vector-object appearance rendering (parity line 203 — "object-level
// appearance"). Renders a vector object's fill polygon and stroke path with
// per-object appearance (fill/stroke colour and opacity, stroke width) via
// source-over compositing: fill first, then stroke on top. Reuses the
// polygon and stroke rasterizers; pure data, no canvas.
import { rasterizePolygonMask } from './mask-rasterize'
import { rasterizeStrokeMask } from './stroke-raster'
import { renderStroke } from './stroke-render'

export interface VectorObjectAppearance {
  /** Fill colour (sRGB 0..255); absent = no fill. */
  fillColor?: [number, number, number]
  /** Fill opacity 0..1; default 1. */
  fillOpacity?: number
  /** Stroke colour (sRGB 0..255); absent = no stroke. */
  strokeColor?: [number, number, number]
  /** Stroke opacity 0..1; default 1. */
  strokeOpacity?: number
  /** Uniform stroke width in pixels; default 1. */
  strokeWidth?: number
}

function compositeMask(
  out: Uint8ClampedArray, mask: Uint8ClampedArray,
  color: [number, number, number], opacity: number, pixelCount: number,
): void {
  const a = Math.max(0, Math.min(1, opacity))
  const [cr, cg, cb] = color
  for (let i = 0; i < pixelCount; i++) {
    if (mask[i] === 0) continue
    const di = i * 4
    const dr = out[di], dg = out[di + 1], db = out[di + 2], da = out[di + 3] / 255
    const outA = a + da * (1 - a)
    if (outA === 0) continue
    out[di] = (cr * a + dr * da * (1 - a)) / outA
    out[di + 1] = (cg * a + dg * da * (1 - a)) / outA
    out[di + 2] = (cb * a + db * da * (1 - a)) / outA
    out[di + 3] = outA * 255
  }
}

/** Render a vector object into a w×h RGBA buffer. Non-positive dimensions
 *  yield an empty buffer; a missing/degenerate fill polygon or stroke path
 *  (or absent colour) contributes nothing. */
export function renderVectorObject(
  fillPolygon: ReadonlyArray<{ x: number; y: number }> | null,
  strokePath: ReadonlyArray<{ x: number; y: number }> | null,
  appearance: VectorObjectAppearance,
  width: number, height: number,
): Uint8ClampedArray {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0)) return new Uint8ClampedArray(0)
  const out = new Uint8ClampedArray(w * h * 4)
  const pixels = w * h
  if (fillPolygon && fillPolygon.length >= 3 && appearance.fillColor) {
    const mask = rasterizePolygonMask(fillPolygon, w, h)
    if (mask.length === pixels) compositeMask(out, mask, appearance.fillColor, appearance.fillOpacity ?? 1, pixels)
  }
  if (strokePath && strokePath.length >= 2 && appearance.strokeColor) {
    const sw = appearance.strokeWidth ?? 1
    const pts = strokePath.map(p => ({ x: p.x, y: p.y, width: sw }))
    const mask = rasterizeStrokeMask(renderStroke(pts), w, h)
    if (mask.length === pixels) compositeMask(out, mask, appearance.strokeColor, appearance.strokeOpacity ?? 1, pixels)
  }
  return out
}
