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
//  · Shift/Alt pick the combine mode, matching every other selection tool
// ============================================================
import type { Tool, PointerInfo } from '../types'
import { engine } from '../engine/engine'
import { getOptions, combineMode, drawCross } from './shared'
import { useEditorStore } from '../store'

/** Last sampled seed — the preview re-runs the wand from this point. */
let seed: { x: number; y: number } | null = null
/** Preview mask (document space, 0..255 alpha). */
let previewMask: Uint8ClampedArray | null = null
/** Reusable overlay canvas for the preview tint. */
let previewCanvas: HTMLCanvasElement | null = null
/** Cache key for the tinted preview (mask identity + zoom). */
let previewKey = ''
/** Guard against overlapping worker runs while the user drags a slider. */
let previewToken = 0
let previewTimer: ReturnType<typeof setTimeout> | null = null
/** Options that force a preview refresh when they change. */
let lastOptionsKey = ''

function optionsKey(): string {
  const o = getOptions('magic-wand')
  return [
    o.tolerance, o.contiguous, o.diagonal, o.sample, o.sampleRadius, o.sampleMethod,
    o.edgeAware, o.edgeDetection, o.edgeSnap, o.preserveThinFeatures,
    o.adaptive, o.matchAlpha, o.exactPixels,
    o.antiAlias, o.smooth, o.feather,
  ].join('|')
}

function clearPreview() {
  seed = null
  previewMask = null
  previewKey = ''
  previewToken++
  if (previewTimer !== null) { clearTimeout(previewTimer); previewTimer = null }
  lastOptionsKey = optionsKey()
  engine.pokeOverlay()
}

/** Recompute the pending selection for the current options. */
async function refreshPreview() {
  const token = ++previewToken
  const point = seed
  if (!point) return
  const opts = getOptions('magic-wand')
  const mask = await engine.computeWandMask(point.x, point.y, {
    tolerance: opts.tolerance ?? 32,
    contiguous: opts.contiguous !== false,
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
    matchAlpha: opts.matchAlpha === true,
    exactPixels: opts.exactPixels === true,
  })
  // A newer request (or a new click) superseded this one.
  if (token !== previewToken) return
  if (!mask) { previewMask = null; previewKey = ''; engine.pokeOverlay(); return }
  // Feather / smooth are applied by the engine on commit; the preview shows
  // the raw threshold result so the user sees what the threshold selects.
  previewMask = mask
  previewKey = ''
  engine.pokeOverlay()
}

function schedulePreview() {
  if (previewTimer !== null) clearTimeout(previewTimer)
  // Coalesce rapid slider changes into one worker run.
  previewTimer = setTimeout(() => { previewTimer = null; void refreshPreview() }, 90)
}

// Watch the tool options: any threshold change refreshes the live preview.
useEditorStore.subscribe((state, prev) => {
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
    seed = { x: p.docX, y: p.docY }
    lastOptionsKey = optionsKey()
    // The pending preview is superseded by the new click.
    previewToken++
    previewMask = null
    void engine.magicWand(p.docX, p.docY, {
      tolerance: opts.tolerance ?? 32,
      contiguous: opts.contiguous !== false,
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
      matchAlpha: opts.matchAlpha === true,
      exactPixels: opts.exactPixels === true,
      feather: opts.feather ?? 0,
      smooth: opts.smooth ?? 0,
      mode: combineMode(p, opts.mode ?? 'new'),
    })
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
    const sample = opts.exactPixels ? 'Exact' : `Tol ${Math.round(opts.tolerance ?? 32)}`
    const sampler = opts.exactPixels ? 'Pixel' : (opts.sampleMethod ?? 'mean')
    const source = opts.sample === 'layer' ? 'Layer' : 'Merged'
    const edge = opts.edgeDetection === 'none' ? 'NoEdge'
      : opts.edgeDetection === 'detach' ? 'Detach' : 'Lasso'
    const text = `${sample} · ${sampler} · ${opts.contiguous === false ? 'Global' : 'Contig'} · ${source} · ${edge}`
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
