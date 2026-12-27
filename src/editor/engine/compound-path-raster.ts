// Pure compound-path rasterization (parity line 118 — "nested compound
// operands"). Rasterizes a compound path (an array of closed sub-path
// polygons) with even-odd fill: a pixel is filled when an odd number of
// sub-paths contain it, so an inner sub-path punches a hole. Implemented as
// XOR parity over per-sub-path binary masks; pure data, no canvas.
import { rasterizePolygonMask } from './mask-rasterize'

export interface CompoundPoint { x: number; y: number }

/** Rasterize a compound path with even-odd (parity) fill. Non-positive
 *  dimensions yield an empty buffer; sub-paths with fewer than three points
 *  or a size mismatch contribute nothing. */
export function rasterizeCompoundPath(
  subPaths: ReadonlyArray<ReadonlyArray<CompoundPoint>>,
  width: number, height: number,
): Uint8ClampedArray {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0)) return new Uint8ClampedArray(0)
  const out = new Uint8ClampedArray(w * h)
  for (const sp of subPaths) {
    if (sp.length < 3) continue
    const m = rasterizePolygonMask(sp, w, h)
    if (m.length !== out.length) continue
    for (let i = 0; i < out.length; i++) out[i] = out[i] ^ m[i]
  }
  return out
}
