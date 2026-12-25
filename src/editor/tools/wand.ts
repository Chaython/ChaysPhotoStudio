// ============================================================
// Magic Wand / Select by Color.
//
// The selection itself is produced by the perceptual engine in
// image-ops/wand.ts (CIEDE2000 + GIMP's None/Lasso/Detach edge policy).
// This module adds the interaction layer:
//
//  · a click samples the colour and commits the selection
//  · changing any threshold option afterwards shows a *live preview* of
//    the pending selection (GIMP 3.0 behaviour) — the committed selection
//    is untouched until the next click
//  · Shift adds independent colour samples; Ctrl/Meta excludes a sampled colour
//  · Alt subtracts the clicked colour from the active selection
// ============================================================
import type { Tool, PointerInfo } from '../types'
import { engine } from '../engine/engine'
import { getOptions, combineMode, drawCross } from './shared'
import { useEditorStore } from '../store'

type WandRegionMode = 'contiguous' | 'global' | 'background'

function regionModeOf(opts: Record<string, any>): WandRegionMode {
  if (opts.selectionMode === 'background' || opts.selectionMode === 'global' || opts.selectionMode === 'contiguous') {
    return opts.selectionMode
  }
  return opts.contiguous === false ? 'global' : 'contiguous'
}

/** Most recent click; used as the preview anchor. */
let seed: { x: number; y: number } | null = null
/** Positive and negative click samples are kept as separate colour regions. */
let samplePoints: { x: number; y: number }[] = []
let excludeSamples: { x: number; y: number }[] = []
let lastSampleWasSubtract = false
/** Cached diagnostics are computed once per completed mask, not per frame. */
let previewStats: { selected: number; percent: number; limited: boolean } | null = null
/** Preview mask (document space, 0..255 alpha). */
let previewMask: Uint8ClampedArray | null = null
/** Reusable overlay canvas for the preview tint. */
let previewCanvas: HTMLCanvasElement | null = null
/** Cache key for the tinted preview (mask identity + zoom). */
let previewKey = ''
/** Guard against overlapping worker runs while the user drags a slider. */
let previewToken = 0
let previewAbortController: AbortController | null = null
let previewTimer: ReturnType<typeof setTimeout> | null = null
/** Options that force a preview refresh when they change. */
let lastOptionsKey = ''

function optionsKey(): string {
  const o = getOptions('magic-wand')
  return [
    o.tolerance, o.colorTolerance, o.luminanceTolerance, o.noiseAware, o.autoTolerance, o.maxRegionPixels,
    regionModeOf(o), o.diagonal, o.sample, o.sampleRadius, o.sampleMethod,
    o.edgeAware, o.edgeDetection, o.edgeSnap, o.preserveThinFeatures,
    o.adaptive, o.lockReference, o.matchAlpha, o.exactPixels, o.antiAlias, o.smooth, o.feather,
    JSON.stringify(samplePoints), JSON.stringify(excludeSamples),
  ].join('|')
}

function abortPreviewRequest() {
  const controller = previewAbortController
  previewAbortController = null
  controller?.abort()
}

function clearPreview() {
  abortPreviewRequest()
  seed = null
  samplePoints = []
  excludeSamples = []
  lastSampleWasSubtract = false
  previewStats = null
  previewMask = null
  previewKey = ''
  previewToken++
  if (previewTimer !== null) { clearTimeout(previewTimer); previewTimer = null }
  lastOptionsKey = optionsKey()
  engine.pokeOverlay()
}

/** Recompute the pending selection for the current options. */
async function refreshPreview() {
  abortPreviewRequest()
  const controller = new AbortController()
  previewAbortController = controller
  const token = ++previewToken
  const point = seed
  if (!point) { previewAbortController = null; return }
  const opts = getOptions('magic-wand')
  const regionMode = regionModeOf(opts)
  const mask = await engine.computeWandMask(point.x, point.y, {
    tolerance: opts.tolerance ?? 32,
    colorTolerance: opts.colorTolerance ?? opts.tolerance ?? 32,
    luminanceTolerance: opts.luminanceTolerance ?? opts.tolerance ?? 32,
    noiseAware: opts.noiseAware === true,
    maxRegionPixels: opts.maxRegionPixels ?? 5000000,
    samplePoints: samplePoints.length ? samplePoints : [point],
    excludeSamples,
    contiguous: regionMode !== 'global',
    selectionMode: regionMode,
    diagonal: opts.diagonal === true,
    sample: opts.sample ?? 'composite',
    antiAlias: opts.antiAlias !== false,
    sampleRadius: opts.sampleRadius ?? 1,
    sampleMethod: opts.sampleMethod ?? 'mean',
    edgeSnap: opts.edgeSnap !== false,
    preserveThinFeatures: opts.preserveThinFeatures !== false,
    edgeAware: opts.edgeAware ?? 35,
    edgeDetection: (opts.edgeDetection ?? 'lasso') as 'none' | 'lasso' | 'detach',
    adaptive: opts.adaptive !== false,
    lockReference: opts.lockReference === true,
    matchAlpha: opts.matchAlpha === true,
    exactPixels: opts.exactPixels === true,
    smooth: opts.smooth ?? 0,
    feather: opts.feather ?? 0,
    signal: controller.signal,
  })
  if (previewAbortController === controller) previewAbortController = null
  // A newer request (or a new click) superseded this one.
  if (controller.signal.aborted || token !== previewToken) return
  if (!mask) {
    previewMask = null
    previewStats = null
    previewKey = ''
    engine.pokeOverlay()
    return
  }
  previewMask = mask
  let selected = 0
  for (let i = 0; i < mask.length; i++) if (mask[i] >= 128) selected++
  const total = Math.max(1, mask.length)
  const limit = Math.max(1, Number(opts.maxRegionPixels) || 5000000)
  previewStats = {
    selected,
    percent: selected / total * 100,
    limited: selected >= limit,
  }
  previewKey = ''
  engine.pokeOverlay()
}

function schedulePreview() {
  previewToken++
  abortPreviewRequest()
  if (previewTimer !== null) clearTimeout(previewTimer)
  // Coalesce rapid slider changes into one worker run.
  previewTimer = setTimeout(() => { previewTimer = null; void refreshPreview() }, 90)
}

// Watch the tool options: any threshold change refreshes the live preview.
useEditorStore.subscribe((state, prev) => {
  // Seed points, sample lists and preview masks are document-space state.
  // Switching the active document keeps Magic Wand selected but invalidates
  // all of them; never paint or re-run the old document's pending preview.
  if (state.activeDocId !== prev.activeDocId) {
    clearPreview()
    return
  }
  if (state.toolOptions['magic-wand'] === prev.toolOptions['magic-wand']) return
  if (!seed) { lastOptionsKey = optionsKey(); return }
  const key = optionsKey()
  if (key === lastOptionsKey) return
  lastOptionsKey = key
  schedulePreview()
})

export const magicWandTool: Tool = {
  id: 'magic-wand',
  cursor: 'crosshair',

  onPointerDown(p: PointerInfo) {
    if (p.button !== 0) return
    const opts = getOptions('magic-wand')
    const regionMode = regionModeOf(opts)
    const point = { x: p.docX, y: p.docY }
    let colorTolerance = opts.colorTolerance ?? opts.tolerance ?? 32
    let luminanceTolerance = opts.luminanceTolerance ?? opts.tolerance ?? 32
    if (opts.autoTolerance === true && opts.exactPixels !== true) {
      const suggestion = engine.suggestWandTolerances(
        p.docX, p.docY, opts.sample ?? 'composite', Math.max(2, (opts.sampleRadius ?? 1) + 1),
      )
      if (suggestion) {
        colorTolerance = suggestion.colorTolerance
        luminanceTolerance = suggestion.luminanceTolerance
        useEditorStore.getState().setToolOption('magic-wand', 'colorTolerance', colorTolerance)
        useEditorStore.getState().setToolOption('magic-wand', 'luminanceTolerance', luminanceTolerance)
      }
    }
    const excludeClick = (p.ctrl || p.meta) && samplePoints.length > 0
    const subtractClick = p.alt
    if (subtractClick) {
      samplePoints = [point]
      excludeSamples = []
      lastSampleWasSubtract = true
    } else if (excludeClick) {
      excludeSamples = [...excludeSamples, point].slice(-8)
      lastSampleWasSubtract = false
    } else if (p.shift && samplePoints.length > 0 && !lastSampleWasSubtract) {
      samplePoints = [...samplePoints, point].slice(-8)
    } else {
      samplePoints = [point]
      excludeSamples = []
      lastSampleWasSubtract = false
    }
    seed = point
    previewStats = null
    lastOptionsKey = optionsKey()
    // The pending preview is superseded by the new click.
    previewToken++
    abortPreviewRequest()
    previewMask = null
    void engine.magicWand(p.docX, p.docY, {
      tolerance: opts.tolerance ?? 32,
      colorTolerance,
      luminanceTolerance,
      noiseAware: opts.noiseAware === true,
      maxRegionPixels: opts.maxRegionPixels ?? 5000000,
      samplePoints: samplePoints.length ? samplePoints : [point],
      excludeSamples,
      contiguous: regionMode !== 'global',
      selectionMode: regionMode,
      diagonal: opts.diagonal === true,
      sample: opts.sample ?? 'composite',
      antiAlias: opts.antiAlias !== false,
      sampleRadius: opts.sampleRadius ?? 1,
      sampleMethod: opts.sampleMethod ?? 'mean',
      edgeSnap: opts.edgeSnap !== false,
      preserveThinFeatures: opts.preserveThinFeatures !== false,
      edgeAware: opts.edgeAware ?? 35,
      edgeDetection: (opts.edgeDetection ?? 'lasso') as 'none' | 'lasso' | 'detach',
      adaptive: opts.adaptive !== false,
      lockReference: opts.lockReference === true,
      matchAlpha: opts.matchAlpha === true,
      exactPixels: opts.exactPixels === true,
      feather: opts.feather ?? 0,
      smooth: opts.smooth ?? 0,
      mode: subtractClick ? 'subtract' : (p.ctrl || p.meta ? (opts.mode ?? 'new') : combineMode(p, opts.mode ?? 'new')),
    })
    schedulePreview()
  },

  onDeactivate() {
    clearPreview()
  },

  renderOverlay(ctx, view, w, h, mouse) {
    void w; void h
    const doc = engine.activeDoc
    if (previewMask && doc) {
      // Tint the pending selection so the user can judge the threshold
      // before committing it. The tint is cached per (mask, zoom) so the
      // overlay does not rebuild a full-size ImageData on every frame.
      const zoom = view.zoom
      const key = `${previewMask.length}:${zoom.toFixed(4)}`
      if (key !== previewKey || !previewCanvas) {
        previewKey = key
        const cw = Math.max(1, Math.min(4096, Math.ceil(doc.width * zoom)))
        const ch = Math.max(1, Math.min(4096, Math.ceil(doc.height * zoom)))
        if (!previewCanvas) previewCanvas = document.createElement('canvas')
        previewCanvas.width = cw
        previewCanvas.height = ch
        const pctx = previewCanvas.getContext('2d')!
        const img = pctx.createImageData(cw, ch)
        const d = img.data
        const src = previewMask
        const sxScale = cw / doc.width
        const syScale = ch / doc.height
        for (let y = 0; y < doc.height; y++) {
          const sy = Math.min(ch - 1, Math.round(y * syScale))
          for (let x = 0; x < doc.width; x++) {
            const a = src[y * doc.width + x]
            if (a < 8) continue
            const sx = Math.min(cw - 1, Math.round(x * sxScale))
            const i = (sy * cw + sx) * 4
            d[i] = 232; d[i + 1] = 163; d[i + 2] = 61
            d[i + 3] = Math.round(a * 0.32)
          }
        }
        pctx.putImageData(img, 0, 0)
      }
      ctx.save()
      ctx.drawImage(previewCanvas, view.panX, view.panY, previewCanvas.width, previewCanvas.height)
      ctx.restore()
    }
    drawCross(ctx, mouse)
    if (!mouse) return
    const opts = getOptions('magic-wand')
    const regionMode = regionModeOf(opts)
    const sample = opts.exactPixels ? 'Exact'
      : `C${Math.round(opts.colorTolerance ?? opts.tolerance ?? 32)}/L${Math.round(opts.luminanceTolerance ?? opts.tolerance ?? 32)}`
    const sampler = opts.exactPixels ? 'Pixel' : (opts.sampleMethod ?? 'mean')
    const source = opts.sample === 'layer' ? 'Layer' : 'Merged'
    const edge = opts.edgeDetection === 'none' ? 'NoEdge'
      : opts.edgeDetection === 'detach' ? 'Detach' : 'Lasso'
    const stats = previewStats
      ? `${previewStats.selected.toLocaleString()}px ${previewStats.percent.toFixed(1)}%${previewStats.limited ? ' LIMIT' : previewStats.percent >= 80 && regionMode === 'contiguous' ? ' CHECK LEAK' : ''}`
      : ''
    const clicks = samplePoints.length > 1 || excludeSamples.length
      ? `${samplePoints.length} samples${excludeSamples.length ? ` -${excludeSamples.length}` : ''}`
      : '1 sample'
    const text = [sample, sampler, clicks, regionMode === 'global' ? 'Global' : regionMode === 'background' ? 'Background' : 'Contig', source, edge, stats].filter(Boolean).join(' · ')
    ctx.save()
    ctx.font = '10px ui-monospace, monospace'
    const tw = ctx.measureText(text).width + 10
    const x = mouse.x + 12, y = mouse.y + 14
    ctx.fillStyle = 'rgba(10,10,12,.78)'
    ctx.fillRect(x, y, tw, 17)
    ctx.fillStyle = '#f4c47c'
    ctx.fillText(text, x + 5, y + 12)
    ctx.restore()
  },
}
