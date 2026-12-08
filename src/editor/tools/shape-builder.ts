import type { Tool, PointerInfo, PathAnchor } from '../types'
import { engine } from '../engine/engine'
import { extractShapeBuilderFaces, type ShapeBuilderFace } from '../engine/shape-builder-topology'
import { shapeSpecToClosedAnchors } from '../engine/shape-path-anchors'

let sourceIds: string[] = []
let faces: ShapeBuilderFace[] = []
let hovered = -1
const selected = new Set<number>()

function readFaces() {
  const doc = engine.activeDoc
  if (!doc) return []
  const ids = doc.selectedLayerIds?.length ? doc.selectedLayerIds : (doc.activeLayerId ? [doc.activeLayerId] : [])
  const sources = doc.layers.filter(layer => ids.includes(layer.id) && layer.kind === 'shape' && layer.shape && !layer.locked)
  if (!sources.length || sources.length !== ids.length) return []
  if (sources.some(layer => layer.vectorMask?.paths && layer.vectorMask.paths.length > 1)) return []
  const contours = sources.map(layer => {
    const mask = layer.vectorMask?.enabled !== false && !!layer.vectorMask
    const anchors = mask
      ? (layer.vectorMask!.paths?.[0]?.anchors ?? layer.vectorMask!.anchors).map(a => ({ ...a }))
      : shapeSpecToClosedAnchors(layer.shape!)
    const closed = mask
      ? (layer.vectorMask!.paths?.[0]?.closed ?? layer.vectorMask!.closed)
      : layer.shape!.shape === 'line' ? false : layer.shape!.shape === 'path' ? !!layer.shape!.pathClosed : true
    return anchors ? { anchors, closed } : null
  })
  if (contours.some(c => !c || !c.closed || c.anchors.length < 3)) return []
  sourceIds = sources.map(layer => layer.id)
  const result = extractShapeBuilderFaces(contours as Array<{ anchors: PathAnchor[]; closed: boolean }>, { tolerance: 0.75 })
  return result?.faces ?? []
}

function pointInPolygon(points: ShapeBuilderFace['points'], x: number, y: number) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j]
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

function pointInFace(face: ShapeBuilderFace, x: number, y: number) {
  if (!pointInPolygon(face.points, x, y)) return false
  for (const hole of face.holes ?? []) if (pointInPolygon(hole, x, y)) return false
  return true
}

function faceAt(x: number, y: number) {
  for (let i = faces.length - 1; i >= 0; i--) if (pointInFace(faces[i], x, y)) return i
  return -1
}

function refresh() {
  faces = readFaces()
  hovered = -1
  selected.clear()
  engine.pokeOverlay()
}

export const shapeBuilderTool: Tool = {
  id: 'shape-builder',
  cursor: 'crosshair',
  onActivate() {
    refresh()
    if (!faces.length) engine.ui?.toast('Select one or more unlocked closed Shape layers to use Shape Builder', 'info')
  },
  onDeactivate() {
    hovered = -1
    selected.clear()
    faces = []
  },
  onPointerMove(p: PointerInfo) {
    const doc = engine.activeDoc
    if (!doc) return
    if (!faces.length || sourceIds.some(id => !doc.selectedLayerIds?.includes(id))) refresh()
    const next = faceAt(p.docX, p.docY)
    if (next !== hovered) { hovered = next; engine.pokeOverlay() }
  },
  onPointerDown(p: PointerInfo) {
    if (p.button !== 0) return
    if (!faces.length) refresh()
    const index = faceAt(p.docX, p.docY)
    if (index < 0) return
    if (selected.has(index)) selected.delete(index)
    else selected.add(index)
    hovered = index
    engine.pokeOverlay()
  },
  onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (selected.size) { selected.clear(); engine.pokeOverlay(); return true }
      return false
    }
    if (e.key === 'Enter') {
      if (!selected.size) {
        engine.ui?.toast('Click one or more highlighted regions before committing', 'info')
        return true
      }
      const indices = [...selected].sort((a, b) => a - b)
      const created = engine.divideShapeLayers(sourceIds, indices)
      if (created.length) {
        selected.clear()
        faces = []
        hovered = -1
        engine.ui?.toast(`Created ${created.length} editable Shape Builder region(s)`, 'success')
      }
      return true
    }
    return false
  },
  renderOverlay(ctx, view) {
    if (!faces.length) return
    const z = Math.max(.02, view.zoom)
    ctx.save()
    ctx.translate(view.panX, view.panY)
    ctx.scale(z, z)
    faces.forEach((face, index) => {
      if (index !== hovered && !selected.has(index)) return
      ctx.beginPath()
      const trace = (points: ShapeBuilderFace['points']) => {
        points.forEach((point, i) => i ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y))
        ctx.closePath()
      }
      trace(face.points)
      for (const hole of face.holes ?? []) trace(hole)
      ctx.fillStyle = selected.has(index) ? 'rgba(34,197,94,.32)' : 'rgba(59,130,246,.28)'
      ctx.strokeStyle = selected.has(index) ? '#22c55e' : '#60a5fa'
      ctx.lineWidth = 2 / z
      ctx.fill('evenodd')
      ctx.stroke()
    })
    ctx.restore()
  },
}
