import type { Tool, PointerInfo, PathAnchor } from '../types'
import { engine } from '../engine/engine'
import { getFgColor } from './shared'

let layerId: string | null = null
let regions: NonNullable<NonNullable<import('../types').ShapeSpec['vectorPaint']>['regions']> = []
let hovered = -1

function refresh() {
  const layer = engine.activeLayer
  layerId = layer?.kind === 'shape' && layer.shape?.vectorPaint ? layer.id : null
  regions = layer?.kind === 'shape' && layer.shape?.vectorPaint ? layer.shape.vectorPaint.regions : []
  hovered = -1
  engine.pokeOverlay()
}

function pointInPolygon(points: PathAnchor[], x: number, y: number) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j]
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

function regionAt(x: number, y: number) {
  for (let i = regions.length - 1; i >= 0; i--) {
    const region = regions[i]
    if (!pointInPolygon(region.anchors, x, y)) continue
    if ((region.holes ?? []).some(hole => pointInPolygon(hole, x, y))) continue
    return i
  }
  return -1
}

export const livePaintBucketTool: Tool = {
  id: 'live-paint-bucket',
  cursor: 'crosshair',
  onActivate() {
    refresh()
    if (!layerId) engine.ui?.toast('Select a Live Paint object in the Layers panel before using Live Paint Bucket', 'info')
  },
  onDeactivate() {
    layerId = null
    regions = []
    hovered = -1
    engine.pokeOverlay()
  },
  onPointerMove(p: PointerInfo) {
    const current = engine.activeLayer
    if ((current?.id ?? null) !== layerId) refresh()
    const next = regionAt(p.docX, p.docY)
    if (next !== hovered) {
      hovered = next
      engine.pokeOverlay()
    }
  },
  onPointerDown(p: PointerInfo) {
    if (p.button !== 0) return
    const current = engine.activeLayer
    if (current?.id !== layerId || !layerId) refresh()
    const index = regionAt(p.docX, p.docY)
    if (index < 0 || !layerId) return
    const region = regions[index]
    engine.setVectorPaintRegionColor(layerId, region.id, getFgColor())
    hovered = index
    engine.pokeOverlay()
  },
  renderOverlay(ctx, view) {
    if (hovered < 0 || !regions[hovered]) return
    const region = regions[hovered]
    const z = Math.max(.02, view.zoom)
    const trace = (anchors: PathAnchor[]) => {
      anchors.forEach((anchor, index) => index
        ? ctx.lineTo(anchor.x, anchor.y)
        : ctx.moveTo(anchor.x, anchor.y))
      ctx.closePath()
    }
    ctx.save()
    ctx.translate(view.panX, view.panY)
    ctx.scale(z, z)
    ctx.beginPath()
    trace(region.anchors)
    for (const hole of region.holes ?? []) trace(hole)
    ctx.fillStyle = 'rgba(59,130,246,.22)'
    ctx.strokeStyle = '#60a5fa'
    ctx.lineWidth = 2 / z
    ctx.fill('evenodd')
    ctx.stroke()
    ctx.restore()
  },
}
