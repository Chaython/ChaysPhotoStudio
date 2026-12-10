// ============================================================
// Direct Selection Tool — edit anchors and Bezier handles on saved paths and compound vector masks.
// ============================================================
import type { Tool, PointerInfo, PathAnchor } from '../types'
import { engine } from '../engine/engine'
import { getOptions } from './shared'

type Pt = { x: number; y: number }
type Drag =
  | { kind: 'anchor'; index: number; original: PathAnchor[]; startX: number; startY: number }
  | { kind: 'handle'; index: number; which: 'in' | 'out'; original: PathAnchor[] }

type PathTarget =
  | { kind: 'saved'; id: string }
  | { kind: 'mask'; layerId: string; index: number }

let selectedTarget: PathTarget | null = null
let activeAnchor = -1
let activeAnchorTarget = ''
let drag: Drag | null = null
let meshDrag: { layerId: string; index: number; startU: number; startV: number; changed: boolean } | null = null
const MESH_HIT_PX = 10
const HIT_PX = 8

const targetKey = (target: PathTarget | null) => target
  ? target.kind === 'saved' ? `saved:${target.id}` : `mask:${target.layerId}:${target.index}`
  : ''

type EditablePath = { anchors: PathAnchor[]; closed: boolean }

function selectedPath(): EditablePath | null {
  if (!selectedTarget) return null
  if (selectedTarget.kind === 'saved') {
    const id = selectedTarget.id
    return engine.activeDoc?.savedPaths?.find(p => p.id === id) ?? null
  }
  const layer = engine.layerById(selectedTarget.layerId)
  const mask = layer?.vectorMask
  if (!mask) return null
  if (mask.paths?.[selectedTarget.index]) return mask.paths[selectedTarget.index]
  return selectedTarget.index === 0 && mask.anchors.length >= 2 ? mask : null
}

function pointAt(a: PathAnchor, which: 'in' | 'out'): Pt {
  return which === 'in'
    ? { x: a.x + a.inX, y: a.y + a.inY }
    : { x: a.x + a.outX, y: a.y + a.outY }
}

function constrain45(dx: number, dy: number): Pt {
  const len = Math.hypot(dx, dy)
  if (len < .001) return { x: dx, y: dy }
  const step = Math.PI / 4
  const a = Math.round(Math.atan2(dy, dx) / step) * step
  return { x: Math.cos(a) * len, y: Math.sin(a) * len }
}

function hitAnchor(path: EditablePath, p: PointerInfo): number {
  const z = engine.activeDoc?.view.zoom ?? 1
  let hit = -1, best = HIT_PX
  for (let i = 0; i < path.anchors.length; i++) {
    const a = path.anchors[i]
    const d = Math.hypot(p.docX - a.x, p.docY - a.y) * z
    if (d <= best) { best = d; hit = i }
  }
  return hit
}

function hitHandle(path: EditablePath, p: PointerInfo): { index: number; which: 'in' | 'out' } | null {
  if (!selectedTarget || activeAnchorTarget !== targetKey(selectedTarget)) return null
  if (activeAnchor < 0 || activeAnchor >= path.anchors.length) return null
  const z = engine.activeDoc?.view.zoom ?? 1
  const a = path.anchors[activeAnchor]
  let best = HIT_PX
  let hit: { index: number; which: 'in' | 'out' } | null = null
  for (const which of ['in', 'out'] as const) {
    const h = pointAt(a, which)
    if (h.x === a.x && h.y === a.y) continue
    const d = Math.hypot(p.docX - h.x, p.docY - h.y) * z
    if (d <= best) { best = d; hit = { index: activeAnchor, which } }
  }
  return hit
}

function cubic(a: PathAnchor, b: PathAnchor, t: number): Pt {
  const p0 = { x: a.x, y: a.y }
  const p1 = { x: a.x + a.outX, y: a.y + a.outY }
  const p2 = { x: b.x + b.inX, y: b.y + b.inY }
  const p3 = { x: b.x, y: b.y }
  const u = 1 - t
  return {
    x: u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x,
    y: u*u*u*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t*t*t*p3.y,
  }
}

function distanceToPath(path: EditablePath, x: number, y: number): number {
  let best = Infinity
  const a = path.anchors
  for (let i = 1; i < a.length; i++) {
    for (let k = 0; k <= 24; k++) {
      const q = cubic(a[i - 1], a[i], k / 24)
      best = Math.min(best, Math.hypot(x - q.x, y - q.y))
    }
  }
  if (path.closed && a.length >= 2) {
    for (let k = 0; k <= 24; k++) {
      const q = cubic(a[a.length - 1], a[0], k / 24)
      best = Math.min(best, Math.hypot(x - q.x, y - q.y))
    }
  }
  return best
}

function hitPath(p: PointerInfo): PathTarget | null {
  const doc = engine.activeDoc
  if (!doc) return null
  const tol = HIT_PX / Math.max(.02, doc.view.zoom)
  let hit: PathTarget | null = null, best = tol
  // Prefer the active layer's vector-mask components so they can be edited
  // even when their original saved paths are still visible underneath.
  const layer = engine.activeLayer
  const mask = layer?.vectorMask
  if (layer && mask && mask.enabled !== false) {
    const components = mask.paths?.length
      ? mask.paths
      : mask.anchors.length >= 2 ? [{ anchors: mask.anchors, closed: mask.closed, op: 'add' as const }] : []
    for (let index = components.length - 1; index >= 0; index--) {
      const component = components[index]
      if (component.anchors.length < 2) continue
      const d = distanceToPath({ anchors: component.anchors, closed: component.closed }, p.docX, p.docY)
      if (d <= best) { best = d; hit = { kind: 'mask', layerId: layer.id, index } }
    }
  }
  for (const path of [...(doc.savedPaths ?? [])].reverse()) {
    if (!path.visible || path.anchors.length < 2) continue
    const d = distanceToPath(path, p.docX, p.docY)
    if (d <= best && !hit) { best = d; hit = { kind: 'saved', id: path.id } }
  }
  return hit
}

function commit(label: string) {
  const target = selectedTarget
  drag = null
  if (target?.kind === 'mask') engine.touchVectorMask(target.layerId, label)
  else { engine.pushHistory(label); engine.emit() }
}

function refreshPreview() {
  if (selectedTarget?.kind === 'mask') engine.touchVectorMask(selectedTarget.layerId)
}

export const directSelectTool: Tool = {
  id: 'direct-select',
  cursor: 'default',

  onPointerDown(p: PointerInfo) {
    if (p.button !== 0) return
    const meshLayer = engine.activeLayer
    const meshShape = meshLayer?.kind === 'shape' ? meshLayer.shape : null
    const mesh = meshShape?.gradientMesh
    if (meshLayer && meshShape && mesh && !meshLayer.locked) {
      const zoom = Math.max(.02, engine.activeDoc?.view.zoom ?? 1)
      let nearest = -1, best = MESH_HIT_PX / zoom
      mesh.nodes.forEach((node, index) => {
        const x = meshShape.x + node.u * meshShape.w
        const y = meshShape.y + node.v * meshShape.h
        const distance = Math.hypot(p.docX - x, p.docY - y)
        if (distance <= best) { best = distance; nearest = index }
      })
      if (nearest >= 0) {
        const node = mesh.nodes[nearest]
        meshDrag = { layerId: meshLayer.id, index: nearest, startU: node.u, startV: node.v, changed: false }
        drag = null
        engine.pokeOverlay()
        return
      }
    }
    meshDrag = null
    const candidate = hitPath(p)
    // The active layer's compound mask takes precedence over its source paths.
    if (candidate?.kind === 'mask') selectedTarget = candidate
    let path = selectedPath()
    if (path) {
      const hh = hitHandle(path, p)
      if (hh) {
        drag = { kind: 'handle', index: hh.index, which: hh.which, original: path.anchors.map(a => ({ ...a })) }
        return
      }
      const ai = hitAnchor(path, p)
      if (ai >= 0) {
        activeAnchor = ai
        activeAnchorTarget = targetKey(selectedTarget)
        drag = {
          kind: 'anchor', index: ai,
          original: path.anchors.map(a => ({ ...a })),
          startX: p.docX, startY: p.docY,
        }
        engine.pokeOverlay()
        return
      }
    }

    selectedTarget = candidate
    path = selectedPath()
    activeAnchor = path ? hitAnchor(path, p) : -1
    activeAnchorTarget = targetKey(selectedTarget)
    drag = null
    engine.pokeOverlay()
  },

  onPointerMove(p: PointerInfo) {
    if (meshDrag) {
      const layer = engine.layerById(meshDrag.layerId)
      const shape = layer?.shape
      if (!shape) return
      const u = shape.w ? (p.docX - shape.x) / shape.w : meshDrag.startU
      const v = shape.h ? (p.docY - shape.y) / shape.h : meshDrag.startV
      const nextU = Math.max(-0.5, Math.min(1.5, u))
      const nextV = Math.max(-0.5, Math.min(1.5, v))
      const applied = engine.previewGradientMeshNode(meshDrag.layerId, meshDrag.index, { u: nextU, v: nextV })
      // History must track every actual model change, including sub-pixel drags.
      // A tolerance here would leave tiny preview edits committed but un-undoable.
      meshDrag.changed = applied && (nextU !== meshDrag.startU || nextV !== meshDrag.startV)
      engine.pokeOverlay()
      return
    }
    const path = selectedPath()
    if (!path || !drag) return
    const a = path.anchors[drag.index]
    const orig = drag.original[drag.index]
    if (!a || !orig) return

    if (drag.kind === 'anchor') {
      let dx = p.docX - drag.startX
      let dy = p.docY - drag.startY
      if (p.shift) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0
        else dx = 0
      }
      path.anchors[drag.index] = { ...orig, x: orig.x + dx, y: orig.y + dy }
    } else {
      let dx = p.docX - a.x, dy = p.docY - a.y
      if (p.shift) { const q = constrain45(dx, dy); dx = q.x; dy = q.y }
      const next = { ...a }
      if (p.alt) next.pair = false
      if (drag.which === 'in') {
        next.inX = dx; next.inY = dy
        if (next.pair) { next.outX = -dx; next.outY = -dy }
      } else {
        next.outX = dx; next.outY = dy
        if (next.pair) { next.inX = -dx; next.inY = -dy }
      }
      path.anchors[drag.index] = next
    }
    engine.activeDoc!.dirty = true
    refreshPreview()
    engine.pokeOverlay()
  },

  onPointerUp() {
    if (meshDrag) {
      const current = meshDrag
      meshDrag = null
      if (current.changed) {
        engine.pushHistory('Move Gradient Mesh Node')
        engine.emit()
      } else engine.pokeOverlay()
      return
    }
    if (!drag) return
    const path = selectedPath()
    if (!path) { drag = null; return }
    const before = JSON.stringify(drag.original)
    const after = JSON.stringify(path.anchors)
    if (before !== after) commit(drag.kind === 'anchor' ? 'Move Path Anchor' : 'Edit Path Handle')
    else { drag = null; engine.pokeOverlay() }
  },

  onKeyDown(e: KeyboardEvent) {
    const path = selectedPath()
    const hasAnchor = !!selectedTarget && activeAnchorTarget === targetKey(selectedTarget) && activeAnchor >= 0
    if ((e.key === 'Delete' || e.key === 'Backspace') && path && hasAnchor) {
      e.preventDefault()
      if (selectedTarget?.kind === 'mask') {
        if (path.anchors.length <= 3) {
          engine.ui?.toast('Compound mask components must keep at least three anchors', 'error')
          return true
        }
        path.anchors.splice(activeAnchor, 1)
        activeAnchor = Math.min(activeAnchor, path.anchors.length - 1)
        engine.touchVectorMask(selectedTarget.layerId, 'Delete Compound Path Anchor')
      } else if (path.anchors.length <= 2) {
        if (selectedTarget?.kind === 'saved') engine.deleteSavedPath(selectedTarget.id)
        selectedTarget = null
        activeAnchor = -1
        activeAnchorTarget = ''
      } else {
        path.anchors.splice(activeAnchor, 1)
        activeAnchor = Math.min(activeAnchor, path.anchors.length - 1)
        engine.pushHistory('Delete Path Anchor')
        engine.emit()
      }
      return true
    }
    if (e.key === 'Escape') {
      if (meshDrag) {
        const current = meshDrag
        meshDrag = null
        engine.previewGradientMeshNode(current.layerId, current.index, {
          u: current.startU,
          v: current.startV,
        })
        engine.pokeOverlay()
        return true
      }
      if (drag) {
        const path = selectedPath()
        if (path) path.anchors = drag.original.map(a => ({ ...a }))
        drag = null
        refreshPreview()
        engine.pokeOverlay()
        return true
      }
      if (selectedTarget) {
        selectedTarget = null
        activeAnchor = -1
        activeAnchorTarget = ''
        engine.pokeOverlay()
        return true
      }
    }
    return false
  },

  onDeactivate() {
    if (meshDrag) {
      const current = meshDrag
      meshDrag = null
      if (current.changed) { engine.pushHistory('Move Gradient Mesh Node'); engine.emit() }
    }
    if (drag) {
      const path = selectedPath()
      const changed = path && JSON.stringify(path.anchors) !== JSON.stringify(drag.original)
      if (changed) commit(drag.kind === 'anchor' ? 'Move Path Anchor' : 'Edit Path Handle')
      else drag = null
    }
  },

  renderOverlay(ctx, view, w, h) {
    void w; void h
    const layer = engine.activeLayer
    const shape = layer?.kind === 'shape' ? layer.shape : null
    const mesh = shape?.gradientMesh
    if (shape && mesh) {
      const zoom = Math.max(.02, view.zoom)
      ctx.save()
      ctx.translate(view.panX, view.panY)
      ctx.scale(zoom, zoom)
      ctx.strokeStyle = 'rgba(255,255,255,.85)'
      ctx.lineWidth = 1 / zoom
      ctx.setLineDash([4 / zoom, 3 / zoom])
      for (let row = 0; row < mesh.rows; row++) {
        ctx.beginPath()
        for (let col = 0; col < mesh.columns; col++) {
          const node = mesh.nodes[row * mesh.columns + col]
          const x = shape.x + node.u * shape.w, y = shape.y + node.v * shape.h
          if (col === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      for (let col = 0; col < mesh.columns; col++) {
        ctx.beginPath()
        for (let row = 0; row < mesh.rows; row++) {
          const node = mesh.nodes[row * mesh.columns + col]
          const x = shape.x + node.u * shape.w, y = shape.y + node.v * shape.h
          if (row === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      ctx.setLineDash([])
      mesh.nodes.forEach((node, index) => {
        const x = shape.x + node.u * shape.w, y = shape.y + node.v * shape.h
        const selected = meshDrag?.index === index
        const radius = (selected ? 6 : 4.5) / zoom
        ctx.beginPath()
        ctx.arc(x, y, radius, 0, Math.PI * 2)
        ctx.fillStyle = node.color
        ctx.fill()
        ctx.lineWidth = 1.5 / zoom
        ctx.strokeStyle = selected ? '#22c55e' : '#ffffff'
        ctx.stroke()
      })
      ctx.restore()
    }
    const path = selectedPath()
    if (!path) return
    const z = Math.max(.02, view.zoom)
    ctx.save()
    ctx.translate(view.panX, view.panY)
    ctx.scale(z, z)

    const a = path.anchors
    const shownAnchor = selectedTarget && activeAnchorTarget === targetKey(selectedTarget) && activeAnchor < a.length
      ? activeAnchor
      : -1
    ctx.lineWidth = 1 / z
    ctx.strokeStyle = '#fff'
    if (a.length >= 2) {
      ctx.beginPath()
      ctx.moveTo(a[0].x, a[0].y)
      for (let i = 1; i < a.length; i++) {
        const p0 = a[i - 1], p1 = a[i]
        ctx.bezierCurveTo(p0.x + p0.outX, p0.y + p0.outY, p1.x + p1.inX, p1.y + p1.inY, p1.x, p1.y)
      }
      if (path.closed) {
        const p0 = a[a.length - 1], p1 = a[0]
        ctx.bezierCurveTo(p0.x + p0.outX, p0.y + p0.outY, p1.x + p1.inX, p1.y + p1.inY, p1.x, p1.y)
        ctx.closePath()
      }
      ctx.stroke()
    }

    const rr = 4 / z
    for (let i = 0; i < a.length; i++) {
      const p = a[i]
      ctx.fillStyle = i === shownAnchor ? '#fff' : '#e8a33d'
      ctx.strokeStyle = 'rgba(0,0,0,.75)'
      ctx.fillRect(p.x - rr, p.y - rr, rr * 2, rr * 2)
      ctx.strokeRect(p.x - rr, p.y - rr, rr * 2, rr * 2)
    }

    if (getOptions('direct-select').showHandles !== false && shownAnchor >= 0) {
      const p = a[shownAnchor]
      for (const which of ['in', 'out'] as const) {
        const hp = pointAt(p, which)
        if (hp.x === p.x && hp.y === p.y) continue
        ctx.strokeStyle = 'rgba(255,255,255,.6)'
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(hp.x, hp.y); ctx.stroke()
        ctx.fillStyle = '#e8a33d'
        ctx.beginPath(); ctx.arc(hp.x, hp.y, 4 / z, 0, Math.PI * 2); ctx.fill()
      }
    }
    ctx.restore()
  },
}
