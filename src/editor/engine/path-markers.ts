// Pure path-marker geometry (parity line 203 — "markers"). Builds marker
// polygons at a path endpoint from the path direction and marker size:
// arrow (tip-forward triangle), diamond (four points) and circle (12-gon
// fan); `none` and invalid inputs yield no polygon. Pure data; no canvas.

export type MarkerKind = 'arrow' | 'diamond' | 'circle' | 'none'

export interface MarkerPoint { x: number; y: number }

/** Marker polygon at endpoint (`x`,`y`) facing `angle` radians with the given
 *  `size`; the arrow/diamond tip sits at the endpoint and the body trails
 *  backward along the direction. Returns [] for `none`, non-positive size or
 *  a non-finite angle. */
export function markerPolygon(
  kind: MarkerKind, x: number, y: number, angle: number, size: number,
): MarkerPoint[] {
  if (kind === 'none' || !(size > 0) || !Number.isFinite(angle)) return []
  const cos = Math.cos(angle), sin = Math.sin(angle)
  const px = -sin, py = cos
  if (kind === 'arrow') {
    const bx = x - size * cos, by = y - size * sin
    const half = size / 2
    return [
      { x, y },
      { x: bx + px * half, y: by + py * half },
      { x: bx - px * half, y: by - py * half },
    ]
  }
  if (kind === 'diamond') {
    const half = size / 2
    const mx = x - (size / 2) * cos, my = y - (size / 2) * sin
    return [
      { x, y },
      { x: mx + px * half, y: my + py * half },
      { x: x - size * cos, y: y - size * sin },
      { x: mx - px * half, y: my - py * half },
    ]
  }
  const pts: MarkerPoint[] = []
  const r = size / 2
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    pts.push({ x: x + r * Math.cos(a), y: y + r * Math.sin(a) })
  }
  return pts
}
