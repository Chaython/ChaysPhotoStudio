'use client'
import { useEffect, useRef, useState, useCallback } from 'react'
import { getViewport, setCursorCallbacks, setCurrentToolIdProvider } from '../../engine/render'
import { useEditorStore } from '../../store'
import { engine } from '../../engine/engine'
import { setActiveTool, getActiveToolId } from '../../tools/registry'
import { pickLayerAt } from '../../tools/shared'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { CanvasLayerMenuContent } from './canvas-context-menu'
import { LayerContextMenuEditor } from './layer-context-menu-editor'
import { useLayerContextMenuPreferences } from './use-layer-context-menu-preferences'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { ZoomIn, ZoomOut, Maximize2, Frame } from 'lucide-react'
import { cn } from '@/lib/utils'
import { canvasPixelCapabilities, fileToCanvas } from '../../utils/canvas'
import { TOOL_MAP } from '../../constants/tools'
import { DocumentTabs } from './document-tabs'
import { FireworksDocumentBar, type FireworksViewMode } from './fireworks-document-bar'
import { optimizePaneLabel, previewPaneEncoding, type OptimizeFormat } from '../../fireworks-optimize'
import { NativeModuleShell } from '../panels/native-module-shell'

export function CanvasWorkspace({ mobile = false }: { mobile?: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const cursorRef = useRef<HTMLCanvasElement>(null)
  const activeDocId = useEditorStore(s => s.activeDocId)
  const activeTool = useEditorStore(s => s.activeTool)
  const renderTick = useEditorStore(s => s.renderTick)
  const workspacePreset = useEditorStore(s => s.workspacePreset)
  const [fireworksView, setFireworksView] = useState<FireworksViewMode>('original')
  const [contextPreferences, updateContextPreferences] = useLayerContextMenuPreferences()
  const [editingContextMenu, setEditingContextMenu] = useState(false)

  // The Optimize panel can jump straight to a clean preview.
  useEffect(() => {
    const onView = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail
      if (detail === 'original' || detail === 'preview' || detail === '2-up' || detail === '4-up') {
        setFireworksView(detail)
      }
    }
    window.addEventListener('zphoto:fireworks-view', onView as EventListener)
    return () => window.removeEventListener('zphoto:fireworks-view', onView as EventListener)
  }, [])

  useEffect(() => {
    const host = hostRef.current
    const main = mainRef.current
    const overlay = overlayRef.current
    const cursor = cursorRef.current
    if (!host || !main || !overlay) return
    const vp = getViewport()
    vp.mount(host, main, overlay, cursor ?? undefined)
    setCurrentToolIdProvider(() => {
      // read live from store (avoids stale closure)
      return useEditorStore.getState().activeTool
    })
    setCursorCallbacks({
      // lightweight status-bar updates — NEVER a full syncFromEngine here (it
      // re-renders every subscribed panel on each pointer move → paint lag)
      onCursorMove: (x, y) => {
        const s = useEditorStore.getState()
        const rx = Math.round(x), ry = Math.round(y)
        if (s.cursor?.x !== rx || s.cursor?.y !== ry) useEditorStore.setState({ cursor: { x: rx, y: ry } })
      },
      onZoomChange: (z) => {
        const s = useEditorStore.getState()
        if (Math.abs(s.zoom - z) > 0.0005) useEditorStore.setState({ zoom: z })
      },
    })
    ;(window as any).__zphotoViewport = vp
    return () => vp.unmount()
  }, [])

  // brush-size / tool-option changes must refresh the cursor ring immediately
  useEffect(() => {
    const vp = (window as any).__zphotoViewport
    vp?.pokeOverlay()
    const cc = cursorRef.current
    if (cc && vp?.cursorCanvas) {
      // force one cursor-layer repaint by nudging through a private render tick
      ;(vp as any).renderCursorNow?.()
    }
  }, [renderTick, activeTool])

  // fit docs the FIRST time they become visible; never re-fit afterwards —
  // each document's zoom/pan lives in doc.view and is sticky across tab
  // switches (autoFit false = the doc already has a concrete view). Ctrl+0
  // (Fit on Screen) is the explicit way to re-fit a document.
  useEffect(() => {
    const vp = (window as any).__zphotoViewport
    if (!vp || !activeDocId) return
    const doc = engine.docs.find(d => d.id === activeDocId)
    if (!doc || doc.view.autoFit === false) return
    requestAnimationFrame(() => vp.fit())
  }, [activeDocId])

  // tool switching side effects
  useEffect(() => {
    setActiveTool(activeTool)
    ;(engine as any)._activeToolId = activeTool
    const vp = (window as any).__zphotoViewport
    const cursor = TOOL_MAP[activeTool]?.cursor ?? 'default'
    vp?.setCursorCss(cursor)
  }, [activeTool])

  // (drag & drop lives at the app level — see editor-app.tsx: single window
  // entry point, smart-place vs open routing + the drop overlay)

  // ---- right-click layer context menu ----
  // Radix opens the menu on right-click over the canvas host; this handler
  // runs FIRST (Radix composes it before its own) and picks the subject: the
  // layer under the cursor (also made active, Photoshop-style) or the active
  // layer. Works with every tool — no tool consumes the right button — so the
  // layer menu is always one right-click away. The engine's Viewport lets the
  // event through un-prevented when a layer is active (see render.ts
  // onContextMenu) so Radix can open.
  const [ctxLayerId, setCtxLayerId] = useState<string | null>(null)
  const onCanvasContextMenu = useCallback((e: React.MouseEvent) => {
    const doc = engine.activeDoc
    if (!doc) return
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const docX = (e.clientX - rect.left - doc.view.panX) / doc.view.zoom
    const docY = (e.clientY - rect.top - doc.view.panY) / doc.view.zoom
    const hit = docX >= 0 && docY >= 0 && docX < doc.width && docY < doc.height ? pickLayerAt(docX, docY) : null
    const subject = hit ?? doc.activeLayerId
    if (!subject) { setCtxLayerId(null); return }
    engine.focusLayerFromContextMenu(subject)
    setCtxLayerId(subject)
  }, [])
  const ctxMenuEnabled = !!activeDocId
  const activeArtboardScope = !!engine.activeDoc?.activeArtboardId

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-workspace">
      {/* Touch mode always keeps document tabs in the simple swipeable strip, even on landscape tablets. */}
      {mobile ? (
        <DocumentTabs />
      ) : (
        <>
          <div className="md:hidden">
            <DocumentTabs />
          </div>
          <div className="hidden min-w-0 md:flex md:flex-col">
            <NativeModuleShell id="documents" axis="horizontal">
              <DocumentTabs embedded />
            </NativeModuleShell>
            {workspacePreset === 'fireworks' && (
              <FireworksDocumentBar view={fireworksView} onView={setFireworksView} />
            )}
          </div>
        </>
      )}

      {/* canvas host — wrapped as the right-click context-menu trigger (Move tool) */}
      <div className="relative flex-1 min-h-0 overflow-hidden" style={{ ['--workspace-bg' as any]: 'var(--ws-bg)' }}>
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div ref={hostRef} className="absolute inset-0 touch-none" onContextMenu={onCanvasContextMenu}>
              <canvas ref={mainRef} className="absolute inset-0" />
              <canvas ref={overlayRef} className="absolute inset-0 pointer-events-none" />
              <canvas ref={cursorRef} className="absolute inset-0 pointer-events-none" />
            </div>
          </ContextMenuTrigger>
          {ctxMenuEnabled && ctxLayerId && <CanvasLayerMenuContent
            layerId={ctxLayerId}
            preferences={contextPreferences}
            onCustomize={() => setEditingContextMenu(true)}
            allowOrdering={!activeArtboardScope}
            allowClipping={!activeArtboardScope}
          />}
        </ContextMenu>
        <LayerContextMenuEditor open={editingContextMenu} onOpenChange={setEditingContextMenu}
          preferences={contextPreferences} onChange={updateContextPreferences} />
        {!activeDocId && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <TextLayerEditor />
          </div>
        )}
        {activeDocId && <TextLayerEditor />}
        {workspacePreset === 'fireworks' && fireworksView !== 'original' && (
          <FireworksPreviewGrid view={fireworksView} />
        )}
        <ViewControls mobile={mobile} />
      </div>
      <StatusBar />
    </div>
  )
}

/** Fireworks Original/Preview/2-Up/4-Up views. The editor has one live
 *  viewport, so the comparison modes show flattened snapshots of the current
 *  composite in a lightweight grid. The live canvas keeps its zoom/pan and
 *  remains the source of truth; the overlay is pointer-transparent. */
function FireworksPreviewGrid({ view }: { view: FireworksViewMode }) {
  const panes = view === '4-up' ? 4 : view === '2-up' ? 2 : 1
  const canvases = useRef<(HTMLCanvasElement | null)[]>([])
  const previewRef = useRef<HTMLImageElement | null>(null)
  const encodePending = useRef(false)
  // The Optimize panel publishes its settings; preview panes caption them.
  const [optimize, setOptimize] = useState<{ format: OptimizeFormat; quality: number }>({ format: 'jpeg', quality: 80 })
  useEffect(() => {
    const onOptimize = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail as { format?: OptimizeFormat; quality?: number } | undefined
      if (!detail) return
      setOptimize(prev => ({
        format: detail.format ?? prev.format,
        quality: typeof detail.quality === 'number' ? detail.quality : prev.quality,
      }))
    }
    window.addEventListener('zphoto:fireworks-optimize', onOptimize as EventListener)
    return () => window.removeEventListener('zphoto:fireworks-optimize', onOptimize as EventListener)
  }, [])

  useEffect(() => {
    let raf = 0
    let last = 0
    const draw = (time: number) => {
      if (time - last >= 100) {
        last = time
        const source = getViewport().canvas
        if (source) {
          // Preview panes round-trip the snapshot through the selected lossy
          // format so the comparison reflects the Optimize settings; pane 0
          // stays the lossless original. PNG/GIF panes keep the raw snapshot.
          const enc = previewPaneEncoding(optimize.format, optimize.quality)
          if (panes > 1 && enc && !encodePending.current) {
            encodePending.current = true
            try {
              const off = document.createElement('canvas')
              off.width = source.width
              off.height = source.height
              const octx = off.getContext('2d')
              if (!octx) {
                encodePending.current = false
              } else {
                octx.drawImage(source, 0, 0)
                const img = new Image()
                img.onload = () => { previewRef.current = img; encodePending.current = false }
                img.onerror = () => { encodePending.current = false }
                img.src = off.toDataURL(enc.mime, enc.quality)
              }
            } catch {
              encodePending.current = false
            }
          }
          const preview = previewRef.current
          for (let i = 0; i < panes; i++) {
            const canvas = canvases.current[i]
            if (!canvas) continue
            const rect = canvas.getBoundingClientRect()
            const width = Math.max(1, Math.round(rect.width))
            const height = Math.max(1, Math.round(rect.height))
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width
              canvas.height = height
            }
            const ctx = canvas.getContext('2d')
            if (!ctx) continue
            ctx.clearRect(0, 0, width, height)
            const scale = Math.min(width / source.width, height / source.height)
            const w = source.width * scale
            const h = source.height * scale
            ctx.imageSmoothingQuality = 'high'
            const shown = i > 0 && preview ? preview : source
            ctx.drawImage(shown, (width - w) / 2, (height - h) / 2, w, h)
          }
        }
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [panes, optimize.format, optimize.quality])

  const label = (index: number) => optimizePaneLabel(index, panes, optimize.format, optimize.quality)

  return (
    <div className="pointer-events-none absolute inset-0 z-10 bg-workspace p-2" data-fireworks-preview>
      <div className={cn('grid h-full w-full gap-2', panes === 1 ? 'grid-cols-1' : 'grid-cols-2', panes === 4 && 'grid-rows-2')}>
        {Array.from({ length: panes }, (_, index) => (
          <div
            key={index}
            className="relative min-h-0 min-w-0 overflow-hidden border border-border bg-white shadow-sm"
            style={{ backgroundImage: 'conic-gradient(#e8e8e8 25%, #f8f8f8 0 50%, #e8e8e8 0 75%, #f8f8f8 0)', backgroundSize: '16px 16px' }}
          >
            <canvas
              ref={node => { canvases.current[index] = node }}
              className="absolute inset-0 h-full w-full"
              aria-hidden
            />
            <span className="absolute left-1 top-1 rounded-sm border border-border/80 bg-panel/90 px-1.5 py-0.5 text-[9px] font-medium text-foreground/80">
              {label(index)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** on-canvas view controls: zoom out/in, fit-to-page, fit-content (blank
 *  space), 100% — mirrored in View menu + shortcuts (Ctrl+0 / Ctrl+Shift+0) */
function ViewControls({ mobile = false }: { mobile?: boolean }) {
  const zoom = useEditorStore(s => s.zoom)
  const hasDoc = useEditorStore(s => !!s.activeDocId)
  const btn = cn(
    'flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10 rounded transition-colors disabled:opacity-40 disabled:pointer-events-none touch-manipulation',
    mobile ? 'h-10 w-10' : 'h-7 w-7',
  )
  return (
    <div
      className={cn(
        'absolute bottom-2 right-2 flex items-center gap-0.5 bg-black/65 backdrop-blur-sm border border-white/10 rounded-lg px-1 pointer-events-auto shadow-lg',
        mobile ? 'py-1' : 'py-0.5',
      )}
      role="group"
      aria-label="View zoom controls"
    >
      <button className={btn} disabled={!hasDoc} aria-label="Zoom out" title="Zoom out (Ctrl+-)" onClick={() => engine.zoomBy(1 / 1.25)}>
        <ZoomOut size={13} />
      </button>
      <button
        className={cn('px-1 text-[10px] font-mono text-white/85 hover:text-white hover:bg-white/10 rounded transition-colors touch-manipulation', mobile ? 'h-10 min-w-14' : 'h-7 min-w-11')}
        aria-label="Actual pixels (100%)"
        title="Actual pixels (Ctrl+1)"
        onClick={() => engine.setZoom(1)}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button className={btn} disabled={!hasDoc} aria-label="Zoom in" title="Zoom in (Ctrl+=)" onClick={() => engine.zoomBy(1.25)}>
        <ZoomIn size={13} />
      </button>
      <span className="w-px h-4 bg-white/15 mx-0.5" aria-hidden />
      <button
        className={btn}
        disabled={!hasDoc}
        aria-label="Fit to page"
        title="Fit to page — whole document in view (Ctrl+0)"
        onClick={() => { const v = (window as any).__zphotoViewport; v?.fit() }}
      >
        <Maximize2 size={13} />
      </button>
      <button
        className={btn}
        disabled={!hasDoc}
        aria-label="Fit blank space (content)"
        title="Fit content — zoom to the layers, skipping the blank background margins (Ctrl+Shift+0)"
        onClick={() => { const v = (window as any).__zphotoViewport; v?.fitContent() }}
      >
        <Frame size={13} />
      </button>
    </div>
  )
}

function StatusBar() {
  const cursor = useEditorStore(s => s.cursor)
  const doc = useEditorStore(s => s.docs.find(d => d.id === s.activeDocId))
  const hasSelection = useEditorStore(s => s.hasSelection)
  const progress = useEditorStore(s => s.progress)
  const setRightPanelTab = useEditorStore(s => s.setRightPanelTab)
  const renderTick = useEditorStore(s => s.renderTick)
  void renderTick // re-renders the GPU badge when the toggle changes state
  const gpuActive = engine.isGpuActive()
  const gpuInfo = engine.gpuInfo()
  const pixelCaps = canvasPixelCapabilities()
  const engineDoc = engine.activeDoc
  const workingBits = engineDoc?.workingBitDepth ?? 8
  const sourceBits = engineDoc?.sourceBitDepth ?? workingBits
  const workingSpace = engineDoc?.workingColorSpace === 'display-p3' ? 'Display-P3' : 'sRGB'
  const precisionLabel = `${workingBits}-bit ${workingSpace} storage`
  const sourcePrecisionLabel = sourceBits > workingBits ? ` · source ${sourceBits}-bit` : ''
  const gpu16 = gpuActive && gpuInfo.float16Fbo
  const float16CapabilityLabel = gpu16
    ? ' · 16F GPU composite'
    : (pixelCaps.float16Context || pixelCaps.float16ImageData || gpuInfo.float16Fbo)
      ? ' · 16F runtime available'
      : ''
  const precisionTitle = [
    `Editable raster/layer storage: ${workingBits}-bit/channel ${workingSpace}.`,
    sourceBits > workingBits ? `Imported source precision: ${sourceBits}-bit/channel. It is currently normalized to ${workingBits}-bit/channel for pixel editing.` : '',
    gpu16
      ? 'GPU compositing and supported adjustment-layer passes use RGBA16F intermediate framebuffers, then quantize once when resolving to the current 8-bit document/display canvas.'
      : gpuInfo.float16Fbo
        ? 'RGBA16F GPU intermediates are supported but GPU compositing is not currently active.'
        : '',
    pixelCaps.float16Context || pixelCaps.float16ImageData
      ? 'The runtime also exposes float16 Canvas/ImageData capability. Full 16-bit editable documents are not claimed yet because layer storage, masks, history, CPU filters, transforms and export still require coordinated high-precision storage support.'
      : '',
    pixelCaps.displayP3 ? 'Display-P3 canvas capability detected.' : '',
  ].filter(Boolean).join(' ')
  const measurement = (window as any).__zphotoMeasure as { length: number; angleDeg: number } | undefined
  return (
    <div className="h-7 flex items-center gap-4 px-3 bg-panel border-t text-[10px] text-muted-foreground flex-shrink-0 overflow-hidden">
      {progress?.active ? (
        <span className="text-primary font-medium animate-pulse">{progress.label}… {Math.round(progress.value * 100)}%</span>
      ) : (
        <>
          <button
            className="hover:text-foreground"
            onClick={() => setRightPanelTab('navigator')}
            title={doc ? `${doc.width} × ${doc.height} px at ${Math.round(engineDoc?.resolutionPpi ?? 72)} PPI · ${(doc.width / Math.max(1, engineDoc?.resolutionPpi ?? 72)).toFixed(2)} × ${(doc.height / Math.max(1, engineDoc?.resolutionPpi ?? 72)).toFixed(2)} in` : undefined}
          >
            {doc ? `${doc.width} × ${doc.height} px · ${Math.round(engineDoc?.resolutionPpi ?? 72)} PPI` : '—'}
          </button>
          <span className="hidden sm:inline">Fit: Ctrl+0 · Content: Ctrl+Shift+0 · Grid: Ctrl+'</span>
          <span className="font-mono">
            {cursor ? `X: ${Math.round(cursor.x)}  Y: ${Math.round(cursor.y)}` : 'X: —  Y: —'}
          </span>
          <span>{hasSelection ? 'Selection active' : 'No selection'}</span>
          {measurement && measurement.length > 0 && (
            <span className="font-mono hidden md:inline">M: {measurement.length.toFixed(1)}px ∠{measurement.angleDeg.toFixed(1)}°</span>
          )}
          <span className="ml-auto hidden md:inline flex items-center gap-1.5">
            {/* GPU acceleration indicator */}
            <span
              className={`inline-block w-1.5 h-1.5 rounded-full ${gpuActive ? 'bg-emerald-400' : 'bg-amber-400'}`}
              title={gpuInfo.supported ? `${gpuInfo.renderer}` : 'WebGL2 unavailable'}
              aria-hidden
            />
            {gpuActive ? 'GPU' : 'CPU'}
            <span className="text-muted-foreground/60" title={precisionTitle}>
              · {precisionLabel}{sourcePrecisionLabel}{float16CapabilityLabel} · non-destructive
            </span>
          </span>
        </>
      )}
    </div>
  )
}

// quick text layer editor shown when a text layer is active
function TextLayerEditor() {
  const activeLayerId = useEditorStore(s => s.activeLayerId)
  const tick = useEditorStore(s => s.renderTick)
  const [editing, setEditing] = useState(false)
  const doc = engine.activeDoc
  const layer = doc?.layers.find(l => l.id === activeLayerId)
  const isText = layer?.kind === 'text' && layer.text
  if (!isText) return null
  const t = layer!.text!
  return editing || t.content === '' ? (
    <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-panel border rounded-lg shadow-xl p-3 w-80 pointer-events-auto">
      <Textarea
        autoFocus
        defaultValue={t.content}
        className="h-24 text-xs bg-background"
        placeholder="Type text…"
        onKeyDown={e => {
          if (e.key === 'Escape') { setEditing(false); (e.target as HTMLTextAreaElement).blur() }
        }}
        onChange={e => {
          engine.setLayerProps(layer!.id, { text: { ...t, content: e.target.value } }, { history: false })
        }}
        onBlur={() => setEditing(false)}
      />
      <div className="flex gap-2 mt-2">
        <Button size="sm" variant="secondary" className="h-6 text-[11px]" onClick={() => { engine.setLayerProps(layer!.id, { text: { ...t, content: t.content } }); setEditing(false) }}>
          Done
        </Button>
      </div>
    </div>
  ) : (
    <button
      key={`${tick}-${t.content.length}`}
      className="absolute top-2 left-1/2 -translate-x-1/2 z-30 bg-panel/90 border rounded px-2.5 py-1 text-[10px] text-muted-foreground hover:text-foreground pointer-events-auto"
      onClick={() => setEditing(true)}
    >
      ✎ Edit text: “{t.content.slice(0, 30)}{t.content.length > 30 ? '…' : ''}”
    </button>
  )
}
