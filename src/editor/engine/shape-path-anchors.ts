import type { PathAnchor, ShapeSpec } from '../types'

const KAPPA = 0.5522847498307936

function anchor(x: number, y: number, inX = 0, inY = 0, outX = 0, outY = 0): PathAnchor {
  return { x, y, inX, inY, outX, outY, pair: Math.abs(inX + outX) < 1e-8 && Math.abs(inY + outY) < 1e-8 }
}

/** Convert editable closed shape geometry to document-space Bézier anchors. */
export function shapeSpecToClosedAnchors(spec: ShapeSpec): PathAnchor[] | null {
  if (spec.shape === 'line' || spec.shape === 'curve') return null
  if (spec.shape === 'path') {
    return spec.pathClosed && (spec.pathAnchors?.length ?? 0) >= 3
      ? spec.pathAnchors!.map(a => ({ ...a }))
      : null
  }

  const { x, y, w, h } = spec
  if (![x, y, w, h].every(Number.isFinite) || Math.abs(w) < 1e-6 || Math.abs(h) < 1e-6) return null
  const left = Math.min(x, x + w), right = Math.max(x, x + w)
  const top = Math.min(y, y + h), bottom = Math.max(y, y + h)
  const cx = (left + right) / 2, cy = (top + bottom) / 2
  const rx = (right - left) / 2, ry = (bottom - top) / 2

  if (spec.shape === 'ellipse') {
    const hx = rx * KAPPA, hy = ry * KAPPA
    return [
      anchor(right, cy, 0, -hy, 0, hy),
      anchor(cx, bottom, hx, 0, -hx, 0),
      anchor(left, cy, 0, hy, 0, -hy),
      anchor(cx, top, -hx, 0, hx, 0),
    ]
  }

  if (spec.shape === 'rounded-rect') {
    const r = Math.min(Math.max(0, spec.radius || 0), rx, ry)
    if (r > 0) {
      const k = r * KAPPA
      return [
        anchor(left + r, top, -k, 0, 0, 0),
        anchor(right - r, top, 0, 0, k, 0),
        anchor(right, top + r, 0, -k, 0, 0),
        anchor(right, bottom - r, 0, 0, 0, k),
        anchor(right - r, bottom, k, 0, 0, 0),
        anchor(left + r, bottom, 0, 0, -k, 0),
        anchor(left, bottom - r, 0, k, 0, 0),
        anchor(left, top + r, 0, 0, 0, -k),
      ]
    }
  }

  if (spec.shape === 'rect' || spec.shape === 'rounded-rect') {
    return [
      anchor(left, top), anchor(right, top),
      anchor(right, bottom), anchor(left, bottom),
    ]
  }

  const sides = spec.shape === 'triangle' ? 3 : Math.max(3, Math.min(32, Math.round(spec.sides || 5)))
  const star = spec.shape === 'star'
  const count = star ? sides * 2 : sides
  const inset = Math.max(.05, Math.min(.95, (spec.starInset || 45) / 100))
  const points: PathAnchor[] = []
  for (let i = 0; i < count; i++) {
    const radius = !star || i % 2 === 0 ? 1 : inset
    const angle = -Math.PI / 2 + i * Math.PI * 2 / count
    points.push(anchor(cx + Math.cos(angle) * rx * radius, cy + Math.sin(angle) * ry * radius))
  }
  return points
}
