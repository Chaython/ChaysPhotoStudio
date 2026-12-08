import type { Layer, PathAnchor } from '../types'

export type VectorMask = NonNullable<Layer['vectorMask']>
export type VectorMaskOp = 'add' | 'subtract' | 'intersect' | 'exclude'
export interface VectorMaskComponent {
  anchors: PathAnchor[]
  closed: boolean
  op: VectorMaskOp
}

export function vectorMaskComponents(mask: VectorMask): VectorMaskComponent[] {
  if (mask.paths?.length) {
    return mask.paths
      .filter(p => Array.isArray(p.anchors) && p.anchors.length >= 2)
      .map(p => ({
        anchors: p.anchors,
        closed: !!p.closed,
        op: p.op ?? 'add',
      }))
  }
  return mask.anchors.length >= 2
    ? [{ anchors: mask.anchors, closed: !!mask.closed, op: 'add' }]
    : []
}

export function cloneVectorMask(mask: Layer['vectorMask']): Layer['vectorMask'] {
  if (!mask) return null
  return {
    ...mask,
    anchors: mask.anchors.map(a => ({ ...a })),
    paths: mask.paths?.map(p => ({
      ...p,
      anchors: p.anchors.map(a => ({ ...a })),
    })),
  }
}

export function mapVectorMask(
  mask: Layer['vectorMask'],
  mapAnchor: (anchor: PathAnchor) => PathAnchor,
): Layer['vectorMask'] {
  if (!mask) return null
  const anchors = mask.anchors.map(mapAnchor)
  return {
    ...mask,
    anchors,
    paths: mask.paths?.map(p => ({
      ...p,
      anchors: p.anchors.map(mapAnchor),
    })),
  }
}

/**
 * Conservative document-space bounds of the visible region. Bézier control
 * points are included, so a curve is always inside the returned box. Compound
 * operations are applied to the bounds: `intersect` tightens the box while
 * `subtract` keeps the enclosing extent (a cut can leave either edge intact).
 * The first component always behaves as `add`, matching the renderer.
 */
export function vectorMaskBounds(mask: VectorMask): { x: number; y: number; w: number; h: number } | null {
  let bounds: { x: number; y: number; w: number; h: number } | null = null
  const components = vectorMaskComponents(mask)
  for (let i = 0; i < components.length; i++) {
    const anchors = components[i].anchors
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const anchor of anchors) {
      for (const [x, y] of [
        [anchor.x, anchor.y],
        [anchor.x + anchor.inX, anchor.y + anchor.inY],
        [anchor.x + anchor.outX, anchor.y + anchor.outY],
      ]) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
    if (!(maxX > minX) || !(maxY > minY)) continue
    const next = { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
    if (!bounds) {
      bounds = next
      continue
    }
    const op = i === 0 ? 'add' : components[i].op
    if (op === 'intersect') {
      const left = Math.max(bounds.x, next.x)
      const top = Math.max(bounds.y, next.y)
      const right = Math.min(bounds.x + bounds.w, next.x + next.w)
      const bottom = Math.min(bounds.y + bounds.h, next.y + next.h)
      if (right <= left || bottom <= top) return null
      bounds = { x: left, y: top, w: right - left, h: bottom - top }
    } else if (op !== 'subtract') {
      const left = Math.min(bounds.x, next.x)
      const top = Math.min(bounds.y, next.y)
      const right = Math.max(bounds.x + bounds.w, next.x + next.w)
      const bottom = Math.max(bounds.y + bounds.h, next.y + next.h)
      bounds = { x: left, y: top, w: right - left, h: bottom - top }
    }
  }
  return bounds
}

export function normalizeVectorMask(
  raw: any,
): Layer['vectorMask'] {
  if (!raw || !Array.isArray(raw.anchors)) return null
  const cleanAnchor = (a: any): PathAnchor => ({
    x: Number(a?.x) || 0,
    y: Number(a?.y) || 0,
    inX: Number(a?.inX) || 0,
    inY: Number(a?.inY) || 0,
    outX: Number(a?.outX) || 0,
    outY: Number(a?.outY) || 0,
    pair: a?.pair !== false,
  })
  const paths = Array.isArray(raw.paths)
    ? raw.paths
        .filter((p: any) => p && Array.isArray(p.anchors))
        .map((p: any) => ({
          op: p.op === 'subtract' || p.op === 'intersect' || p.op === 'exclude' ? p.op : 'add',
          closed: !!p.closed,
          anchors: p.anchors.map(cleanAnchor),
        }))
    : undefined
  return {
    enabled: raw.enabled !== false,
    closed: !!raw.closed,
    anchors: raw.anchors.map(cleanAnchor),
    paths,
  }
}
