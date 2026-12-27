// Pure per-component appearance rendering (parity line 118 — "per-component
// appearance"). Renders compound components — each a polygon with its own
// colour and opacity — into one RGBA buffer via source-over alpha
// compositing in array order, so overlapping components blend and stack.
// Pure data; no canvas.
import { rasterizePolygonMask } from './mask-rasterize'

export interface ComponentPoint { x: number; y: number }

export interface RenderComponent {
  points: ReadonlyArray<ComponentPoint>
  /** sRGB colour, 0..255 per channel. */
  color: [number, number, number]
  /** Fill opacity 0..1; default 1. */
  opacity?: number
}

/** Composite `components` (drawn in order) into a w×h RGBA buffer using
 *  source-over blending. Non-positive dimensions yield an empty buffer;
 *  components with fewer than three points or a size mismatch are skipped. */
export function renderCompoundComponents(
  components: ReadonlyArray<RenderComponent>,
  width: number, height: number,
): Uint8ClampedArray {
  const w = Math.floor(width), h = Math.floor(height)
  if (!(w > 0 && h > 0)) return new Uint8ClampedArray(0)
  const out = new Uint8ClampedArray(w * h * 4)
  for (const comp of components) {
    if (comp.points.length < 3) continue
    const mask = rasterizePolygonMask(comp.points, w, h)
    if (mask.length !== w * h) continue
    const srcA = Math.max(0, Math.min(1, comp.opacity ?? 1))
    const [sr, sg, sb] = comp.color
    for (let i = 0; i < w * h; i++) {
      if (mask[i] === 0) continue
      const a = srcA
      const di = i * 4
      const dr = out[di], dg = out[di + 1], db = out[di + 2]
      const da = out[di + 3] / 255
      const outA = a + da * (1 - a)
      if (outA === 0) continue
      out[di] = (sr * a + dr * da * (1 - a)) / outA
      out[di + 1] = (sg * a + dg * da * (1 - a)) / outA
      out[di + 2] = (sb * a + db * da * (1 - a)) / outA
      out[di + 3] = outA * 255
    }
  }
  return out
}
