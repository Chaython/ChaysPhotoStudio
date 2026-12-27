// Pure stroke rasterization (parity line 200 — the "raster wiring
// remains" gap). Rasterizes every polygon of a RenderedStroke into one
// union alpha mask via the shared even-odd scanline rasterizer. Pure data;
// no canvas.
import { rasterizePolygonMask } from './mask-rasterize'
import type { RenderedStroke } from './stroke-render'

/** Rasterize a rendered stroke into a union mask (per-pixel max across all
 *  polygon fills, so overlapping outline/wedge/cap regions stay opaque).
 *  Non-positive dimensions yield an empty mask. */
export function rasterizeStrokeMask(stroke: RenderedStroke, width: number, height: number): Uint8ClampedArray {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0)) return new Uint8ClampedArray(0)
  const out = new Uint8ClampedArray(w * h)
  for (const poly of stroke.polygons) {
    const m = rasterizePolygonMask(poly, w, h)
    if (m.length !== out.length) continue
    for (let i = 0; i < out.length; i++) if (m[i] > out[i]) out[i] = m[i]
  }
  return out
}
