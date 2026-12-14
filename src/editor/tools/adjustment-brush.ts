// ============================================================
// Adjustment Brush — paint a stroke, then apply an adjustment
// (exposure/brightness/contrast/saturation/temperature) only to the
// painted region. Follows the retouch tool pattern: one
// engine.mutateLayerPixels per stroke (copy-on-write, history-safe),
// per-dab pixel math via getImageData/putImageData, history committed
// on pointer up. Renders a brush-ring cursor only.
// ============================================================
import type { Tool, PointerInfo } from '../types'
import { engine } from '../engine/engine'
import { getOptions, drawBrushCursor, walkDabsEach } from './shared'
import { createCanvas, ctx2d, clamp, getImageData, putImageData } from '../utils/canvas'

type AdjMode = 'exposure' | 'brightness' | 'contrast' | 'saturation' | 'temperature'

interface Stroke {
  layerId: string
  canvas: HTMLCanvasElement
  lastX: number; lastY: number
}
let stroke: Stroke | null = null

function clamp01(v: number) { return Math.max(0, Math.min(1, v)) }
function clampByte(v: number) { return Math.max(0, Math.min(255, Math.round(v))) }

function applyDab(img: Uint8ClampedArray, width: number, height: number,
  cx: number, cy: number, radius: number, mode: AdjMode, p: Record<string, any>, weight: number) {
  const r0 = Math.max(0, Math.floor(cx - radius))
  const r1 = Math.min(width - 1, Math.ceil(cx + radius))
  const c0 = Math.max(0, Math.floor(cy - radius))
  const c1 = Math.min(height - 1, Math.ceil(cy + radius))
  const factor = mode === 'exposure' ? Math.pow(2, Number(p.exposure ?? 0)) : 1
  const offset = mode === 'brightness' ? (Number(p.brightness ?? 0) / 100) * 255 : 0
  const contrastFactor = mode === 'contrast' ? (1 + Number(p.contrast ?? 0) / 100) : 1
  const satAmount = 1 + Number(p.saturation ?? 0) / 100
  const temp = Number(p.temperature ?? 0) / 100
  const rBoost = 1 + temp * 0.6
  const bBoost = 1 - temp * 0.6
  for (let y = c0; y <= c1; y++) {
    for (let x = r0; x <= r1; x++) {
      const dx = x - cx, dy = y - cy
      const dist = Math.hypot(dx, dy)
      if (dist > radius) continue
      const falloff = 1 - dist / Math.max(1, radius)
      const w = weight * falloff
      if (w <= 0) continue
      const i = (y * width + x) * 4
      let r = img[i], g = img[i + 1], b = img[i + 2]
      if (mode === 'contrast') {
        r = (r - 128) * contrastFactor + 128
        g = (g - 128) * contrastFactor + 128
        b = (b - 128) * contrastFactor + 128
      } else {
        r = r * factor + offset
        g = g * factor + offset
        b = b * factor + offset
      }
      if (mode === 'saturation') {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b
        r = gray + (r - gray) * satAmount
        g = gray + (g - gray) * satAmount
        b = gray + (b - gray) * satAmount
      }
      if (mode === 'temperature') {
        r *= rBoost
        b *= bBoost
      }
      img[i] = clampByte(r)
      img[i + 1] = clampByte(g)
      img[i + 2] = clampByte(b)
    }
  }
}

function applyDabAt(x: number, y: number) {
  if (!stroke) return
  const opts = getOptions('adjustment-brush') as Record<string, any> | undefined ?? {}
  const mode = (opts.mode ?? 'exposure') as AdjMode
  const size = Math.max(1, Number(opts.size ?? 40))
  const radius = size / 2
  const weight = clamp01(Number(opts.opacity ?? 50) / 100) * clamp01(Number(opts.flow ?? 100) / 100)
  const hardness = Math.max(0, Math.min(100, Number(opts.hardness ?? 60))) / 100
  const img = getImageData(stroke.canvas)
  applyDab(img.data, img.width, img.height, x, y, radius * (0.5 + 0.5 * hardness), mode, opts, weight)
  putImageData(stroke.canvas, img)
}

function applyStrokeDab(p: PointerInfo) {
  if (!stroke) return
  const opts = getOptions('adjustment-brush') as Record<string, any> | undefined ?? {}
  const mode = (opts.mode ?? 'exposure') as AdjMode
  const size = Math.max(1, Number(opts.size ?? 40))
  const radius = size / 2
  const weight = clamp01(Number(opts.opacity ?? 50) / 100) * clamp01(Number(opts.flow ?? 100) / 100)
  const hardness = Math.max(0, Math.min(100, Number(opts.hardness ?? 60))) / 100
  const img = getImageData(stroke.canvas)
  walkDabsEach(stroke.lastX, stroke.lastY, p.docX, p.docY, Math.max(1, size * 0.25), (xx, yy) => {
    applyDab(img.data, img.width, img.height, xx, yy, radius * (0.5 + 0.5 * hardness), mode, opts, weight)
  })
  stroke.lastX = p.docX; stroke.lastY = p.docY
  putImageData(stroke.canvas, img)
}

export const adjustmentBrushTool: Tool = {
  id: 'adjustment-brush',
  cursor: 'none',
  requiresLayer: true,

  onPointerDown(p: PointerInfo) {
    if (p.button !== 0) return
    const doc = engine.activeDoc
    const layer = engine.activeLayer
    if (!doc || !layer) return
    const l = engine.mutateLayerPixels(layer.id)
    if (!l || !l.canvas) return
    stroke = { layerId: layer.id, canvas: l.canvas, lastX: p.docX, lastY: p.docY }
    applyDabAt(p.docX, p.docY)
    engine.requestRender()
    engine.pokeOverlay()
  },

  onPointerMove(p: PointerInfo) {
    if (!stroke) return
    applyStrokeDab(p)
    engine.requestRender()
    engine.pokeOverlay()
  },

  onPointerUp() {
    if (!stroke) return
    stroke = null
    engine.pushHistory('Adjustment Brush')
    engine.emit()
    engine.pokeOverlay()
  },

  renderOverlay(ctx, view, w, h, mouse) {
    void w; void h
    if (mouse) {
      const opts = getOptions('adjustment-brush') as Record<string, any> | undefined ?? {}
      const size = Math.max(2, (Number(opts.size ?? 40) / 2) * view.zoom)
      drawBrushCursor(ctx, mouse, size, view.zoom)
    }
  },
}
