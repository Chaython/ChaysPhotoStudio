// Pure full stroke rendering (parity line 200 — the "full stroke
// rendering/wiring remains" gap). Composes the stroke primitives into one
// renderer: expand the outline, fill corner wedges with miter joins, add
// end caps, and optionally sample widths from a width profile. Pure data;
// no canvas.
import { expandStrokeOutline, type StrokePoint } from './stroke-outline'
import { miterJoin } from './stroke-outline-join'
import { strokeCapPolygons, type StrokeCap } from './stroke-caps'
import { sampleWidthProfile, type WidthProfilePoint } from './width-profile'

export interface RenderStrokeOptions {
  cap?: StrokeCap
  /** Miter-length cap (relative to half width); beyond it no wedge is added. */
  miterLimit?: number
  /** Semicircle fan steps for round caps. */
  capSegments?: number
}

export interface RenderedStroke {
  polygons: Array<Array<{ x: number; y: number }>>
  /** Union bounds of every polygon, or null when nothing was rendered. */
  bounds: { x: number; y: number; w: number; h: number } | null
}

/** Render a full open-polyline stroke: outline expansion, one miter wedge
 *  triangle per interior vertex (null joins/reversals contribute none) and
 *  end caps. Fewer than two points yields no polygons and null bounds. */
export function renderStroke(points: readonly StrokePoint[], options: RenderStrokeOptions = {}): RenderedStroke {
  const cap = options.cap ?? 'butt'
  const miterLimit = options.miterLimit ?? 4
  const polygons: Array<Array<{ x: number; y: number }>> = []
  const outline = expandStrokeOutline(points)
  if (outline.length > 0) polygons.push(outline)
  for (let i = 1; i < points.length - 1; i++) {
    const join = miterJoin(points[i - 1], points[i], points[i + 1], points[i].width / 2, miterLimit)
    if (!join) continue
    // Two side wedges per corner: each side's two segment-offset endpoints
    // plus its miter point (the [b, left, right] triangle would be degenerate).
    const hw = points[i].width / 2
    const a = points[i - 1], b = points[i], c = points[i + 1]
    const l1 = Math.hypot(b.x - a.x, b.y - a.y), l2 = Math.hypot(c.x - b.x, c.y - b.y)
    if (l1 === 0 || l2 === 0) continue
    const n1x = -(b.y - a.y) / l1, n1y = (b.x - a.x) / l1
    const n2x = -(c.y - b.y) / l2, n2y = (c.x - b.x) / l2
    polygons.push([
      { x: b.x + n1x * hw, y: b.y + n1y * hw },
      { x: b.x + n2x * hw, y: b.y + n2y * hw },
      join.left,
    ])
    polygons.push([
      { x: b.x - n1x * hw, y: b.y - n1y * hw },
      { x: b.x - n2x * hw, y: b.y - n2y * hw },
      join.right,
    ])
  }
  polygons.push(...strokeCapPolygons(points, cap, options.capSegments ?? 16))
  let bounds: RenderedStroke['bounds'] = null
  for (const poly of polygons) {
    for (const p of poly) {
      if (!bounds) bounds = { x: p.x, y: p.y, w: 0, h: 0 }
      else {
        bounds.x = Math.min(bounds.x, p.x)
        bounds.y = Math.min(bounds.y, p.y)
      }
    }
  }
  if (bounds) {
    let maxX = bounds.x, maxY = bounds.y
    for (const poly of polygons) for (const p of poly) { maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y) }
    bounds.w = maxX - bounds.x
    bounds.h = maxY - bounds.y
  }
  return { polygons, bounds }
}

/** Render a stroke whose widths come from a width profile sampled at each
 *  path point's normalized position t. */
export function renderStrokeFromProfile(
  path: readonly { x: number; y: number; t: number }[],
  profile: readonly WidthProfilePoint[],
  options: RenderStrokeOptions = {},
): RenderedStroke {
  const points: StrokePoint[] = path.map(p => ({ x: p.x, y: p.y, width: sampleWidthProfile(profile, p.t) }))
  return renderStroke(points, options)
}
