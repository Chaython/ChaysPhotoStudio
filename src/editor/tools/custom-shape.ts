// ============================================================
// Custom Shape — pick from a preset shape library, then drag to
// place a shape layer. Reuses the standard shape rendering pipeline
// (traceShapePath / addShapeLayer) and the CUSTOM_SHAPE_PRESETS
// library defined in constants/tools.ts.
// ============================================================
import type { Tool, PointerInfo, ShapeSpec } from '../types'
import { engine } from '../engine/engine'
import { getOptions, newDrag, drawCross } from './shared'
import { rectFromPoints } from '../utils/canvas'
import { traceShapePath } from '../engine/shape-path'
import { CUSTOM_SHAPE_PRESETS } from '../constants/tools'

let drag = newDrag()
let shapeRect: { x: number; y: number; w: number; h: number } | null = null

function presetFor(id: string) { return CUSTOM_SHAPE_PRESETS.find(p => p.id === id) ?? CUSTOM_SHAPE_PRESETS[0] }

function currentSpec(p: PointerInfo, live: boolean): ShapeSpec | null {
  const opts = getOptions('custom-shape') as Record<string, any> | undefined ?? {}
  const preset = presetFor(opts.preset ?? 'rect')
  const sides = preset.sides ? Math.max(3, Math.min(32, Math.round(Number(opts.sides ?? preset.sides)))) : undefined
  const inset = preset.starInset != null ? Math.round(Math.max(5, Math.min(95, Number(opts.starInset ?? preset.starInset)))) : undefined
  let r = rectFromPoints(drag.startX, drag.startY, p.docX, p.docY)
  if (p.shift && preset.shape !== 'line') {
    const s = Math.max(r.w, r.h)
    const sx = p.docX >= drag.startX ? 1 : -1
    const sy = p.docY >= drag.startY ? 1 : -1
    r = { x: sx > 0 ? drag.startX : drag.startX - s, y: sy > 0 ? drag.startY : drag.startY - s, w: s, h: s }
  }
  return {
    shape: preset.shape as ShapeSpec['shape'],
    x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h),
    radius: preset.radius ?? 0,
    fill: opts.fill ?? '#e8a33d',
    fillOpacity: opts.fillOpacity ?? 100,
    stroke: opts.strokeEnabled ? (opts.stroke ?? '#ffffff') : null,
    strokeWidth: opts.strokeWidth ?? 4,
    strokeOpacity: opts.strokeOpacity ?? 100,
    lineCap: opts.lineCap ?? 'round',
    strokeAlign: opts.strokeAlign ?? 'center',
    dash: opts.dash ?? 'solid',
    dashLength: opts.dashLength ?? 12,
    gapLength: opts.gapLength ?? 8,
    arrowStart: false, arrowEnd: false,
    sides: sides ?? 5,
    starInset: inset ?? 45,
  } as ShapeSpec
}

export const customShapeTool: Tool = {
  id: 'custom-shape',
  cursor: 'crosshair',

  onPointerDown(p: PointerInfo) {
    if (p.button !== 0) return
    drag = { startX: p.docX, startY: p.docY, lastX: p.docX, lastY: p.docY, active: true }
    shapeRect = null
    engine.pokeOverlay()
  },

  onPointerMove(p: PointerInfo) {
    if (!drag.active) return
    const spec = currentSpec(p, true)
    if (spec) shapeRect = { x: spec.x, y: spec.y, w: spec.w, h: spec.h }
    engine.pokeOverlay()
  },

  onPointerUp(p: PointerInfo) {
    if (!drag.active) return
    drag.active = false
    const spec = currentSpec(p, false)
    shapeRect = null
    if (!spec || Math.abs(spec.w) < 2 || Math.abs(spec.h) < 2) { engine.pokeOverlay(); return }
    engine.addShapeLayer(spec as import('../types').ShapeSpec)
    engine.pokeOverlay()
  },

  renderOverlay(ctx, view, w, h, mouse) {
    void w; void h
    if (shapeRect && drag.active) {
      const opts = getOptions('custom-shape') as Record<string, any> | undefined ?? {}
      const spec = currentSpec({ docX: 0, docY: 0, shift: false, alt: false, ctrl: false, meta: false, pressure: 0, tiltX: 0, tiltY: 0, twist: 0, button: 0, pointerType: '', isStart: false, isEnd: false } as any, true)
      if (!spec) return
      const preview = { ...spec, x: shapeRect.x, y: shapeRect.y, w: shapeRect.w, h: shapeRect.h } as import('../types').ShapeSpec
      ctx.save()
      ctx.translate(view.panX, view.panY)
      ctx.scale(view.zoom, view.zoom)
      traceShapePath(ctx, preview)
      if (preview.fill) { ctx.fillStyle = preview.fill; ctx.globalAlpha = 0.4 * Math.max(0, Math.min(1, (preview.fillOpacity ?? 100) / 100)); ctx.fill() }
      if (preview.stroke && (preview.strokeWidth ?? 0) > 0) {
        ctx.globalAlpha = Math.max(0, Math.min(1, (preview.strokeOpacity ?? 100) / 100))
        ctx.strokeStyle = preview.stroke
        ctx.lineWidth = Math.max(preview.strokeWidth ?? 4, 1.5 / view.zoom)
        ctx.stroke()
      }
      ctx.restore()
      const x = shapeRect.x * view.zoom + view.panX
      const y = shapeRect.y * view.zoom + view.panY
      ctx.save()
      ctx.font = '10px ui-monospace, monospace'
      ctx.fillStyle = 'rgba(0,0,0,0.8)'
      ctx.fillText(Math.round(Math.abs(shapeRect.w)) + ' × ' + Math.round(Math.abs(shapeRect.h)), x + 2, y - 4)
      ctx.fillStyle = '#e8a33d'
      ctx.fillText(Math.round(Math.abs(shapeRect.w)) + ' × ' + Math.round(Math.abs(shapeRect.h)), x + 1, y - 5)
      ctx.restore()
    } else if (mouse) drawCross(ctx, mouse)
  },
}
