// ============================================================
// Point tools — Add Point / Delete Point / Convert Point.
//
// Edit Bezier anchor points on saved document paths and on the
// active layer's compound vector mask. One tool family (following
// the direct-select pattern): each variant clicks an anchor or a
// path segment to add, remove, or convert (smooth <-> corner).
// Add Point works on existing paths/shapes. Renders an overlay only.
// ============================================================
import type { Tool, PointerInfo, PathAnchor, SavedPath } from '../types'
import { engine } from '../engine/engine'
import { drawCross } from './shared'

type PathTarget =
  | { kind: 'saved'; id: string }
  | { kind: 'mask'; layerId: string; index: number }

let target: PathTarget | null = null

function docOrNull() { return engine.activeDoc }

interface EditablePath { anchors: PathAnchor[]; closed: boolean }

function targetPath(): EditablePath | null {
  const t = target
  if (!t) return null
  const doc = docOrNull()
  if (!doc) return null
  if (t.kind === 'saved') {
    const p = doc.savedPaths?.find(p => p.id === t.id)
    return p ? { anchors: p.anchors, closed: p.closed } : null
  }
  const layer = engine.layerById(t.layerId)
  const mask = layer?.vectorMask
  if (!mask) return null
  const comp = mask.paths?.[t.index]
  if (comp) return { anchors: comp.anchors, closed: comp.closed }
  return t.index === 0 && mask.anchors.length >= 2 ? { anchors: mask.anchors, closed: mask.closed } : null
}

function targetLayerId(): string | null {
  const t = target
  return t && t.kind === 'mask' ? t.layerId : null
}

function hitAnchor(path: EditablePath, p: PointerInfo): number {
  const z = Math.max(0.02, docOrNull()?.view.zoom ?? 1)
  const tol = 8 / z
  let hit = -1, best = tol
  for (let i = 0; i < path.anchors.length; i++) {
    const a = path.anchors[i]
    const d = Math.hypot(p.docX - a.x, p.docY - a.y)
    if (d <= best) { best = d; hit = i }
  }
  return hit
}

function hitSegment(path: EditablePath, p: PointerInfo): number {
  const z = Math.max(0.02, docOrNull()?.view.zoom ?? 1)
  const tol = 8 / z
  const n = path.anchors.length
  if (n < 2) return -1
  let hit = -1, best = tol
  const segCount = path.closed ? n : n - 1
  for (let i = 0; i < segCount; i++) {
    const a0 = path.anchors[i]
    const a1 = path.anchors[(i + 1) % n]
    const d = pointSegDist(p.docX, p.docY, a0.x, a0.y, a1.x, a1.y)
    if (d <= best) { best = d; hit = i }
  }
  return hit
}

function pointSegDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return Math.hypot(px - x1, py - y1)
  let t = ((px - x1) * dx + (py - y1) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function insertAnchor(path: EditablePath, index: number, x: number, y: number) {
  const a: PathAnchor = { x, y, inX: 0, inY: 0, outX: 0, outY: 0, pair: false }
  path.anchors.splice(index + 1, 0, a)
}

function commitSaved() { engine.pushHistory('Edit Path'); engine.emit() }
function commitMask(layerId: string) { engine.touchVectorMask(layerId, 'Edit Vector Mask'); engine.emit() }

function findTarget(p: PointerInfo): boolean {
  const doc = docOrNull()
  if (!doc) return false
  const cands: { target: PathTarget; anchors: PathAnchor[]; closed: boolean; d: number }[] = []
  const layer = engine.activeLayer
  const mask = layer?.vectorMask
  if (mask) {
    const comps = mask.paths?.length ? mask.paths.map((_, i) => i) : [0]
    for (const i of comps) {
      const comp = mask.paths?.[i]
      const path = comp ?? { anchors: mask.anchors, closed: mask.closed }
      const ai = hitAnchor(path, p)
      const si = hitSegment(path, p)
      if (ai >= 0 || si >= 0) {
        cands.push({ target: { kind: 'mask', layerId: layer!.id, index: i }, anchors: path.anchors, closed: path.closed, d: 0 })
      }
    }
  }
  (doc.savedPaths ?? []).slice().reverse().forEach((path) => {
    const ai = hitAnchor(path, p)
    const si = hitSegment(path, p)
    if (ai >= 0 || si >= 0) {
      cands.push({ target: { kind: 'saved', id: path.id }, anchors: path.anchors, closed: path.closed, d: 0 })
    }
  })
  if (cands.length === 0) { target = null; return false }
  cands.sort((a, b) => a.d - b.d)
  target = cands[0].target
  return true
}

function makePointTools(kind: 'add' | 'delete' | 'convert'): Tool {
  return {
    id: kind === 'add' ? 'add-point' : kind === 'delete' ? 'delete-point' : 'convert-point',
    cursor: 'crosshair',

    onPointerDown(p: PointerInfo) {
      if (p.button !== 0) return
      if (!findTarget(p)) { engine.pokeOverlay(); return }
      const path = targetPath()
      if (!path) { engine.pokeOverlay(); return }

      const ai = hitAnchor(path, p)
      const si = hitSegment(path, p)

      if (kind === 'add') {
        if (si >= 0) insertAnchor(path, si, p.docX, p.docY)
      } else if (kind === 'delete') {
        if (ai >= 0 && path.anchors.length > 2) path.anchors.splice(ai, 1)
      } else {
        if (ai >= 0) {
          const a = path.anchors[ai]
          const next = { ...a, pair: !a.pair }
          if (!next.pair) { next.inX = 0; next.inY = 0; next.outX = 0; next.outY = 0 }
          path.anchors[ai] = next
        }
      }

      const layerId = targetLayerId()
      if (target && target.kind === 'saved') { commitSaved() }
      else if (layerId) { commitMask(layerId) }
      engine.pokeOverlay()
    },

    onPointerMove() { /* hover only */ },
    onPointerUp() { },

    renderOverlay(ctx, view, w, h, mouse) {
    void w; void h
      const path = targetPath()
      if (!path) { if (mouse) drawCross(ctx, mouse) ; return }
      const z = view.zoom
      ctx.save()
      ctx.translate(view.panX, view.panY)
      ctx.scale(z, z)
      ctx.strokeStyle = '#2563eb'
      ctx.lineWidth = 1.5 / z
      ctx.beginPath()
      for (let i = 0; i < path.anchors.length; i++) {
        const a = path.anchors[i]
        if (i === 0) ctx.moveTo(a.x, a.y)
        else ctx.lineTo(a.x, a.y)
      }
      if (path.closed) ctx.closePath()
      ctx.stroke()
      for (let i = 0; i < path.anchors.length; i++) {
        const a = path.anchors[i]
        ctx.fillStyle = kind === 'convert' ? '#2563eb' : '#ef4444'
        ctx.beginPath()
        ctx.arc(a.x, a.y, 5 / z, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1 / z
        ctx.stroke()
      }
      ctx.restore()
      if (mouse) drawCross(ctx, mouse)
    },
  } as Tool
}

export const addPointTool = makePointTools('add')
export const deletePointTool = makePointTools('delete')
export const convertPointTool = makePointTools('convert')
