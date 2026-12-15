'use client'
// Chay's Photo Studio — main application shell
import { useEffect, useRef, useState, type ComponentType } from 'react'
import * as Icons from 'lucide-react'
import { MenuBar, type AppTheme } from './menu-bar'
import { FireworksToolbar } from './fireworks-toolbar'
import { Toolbar } from '../toolbar/toolbar'
import { WorkspaceToolbox } from '../toolbar/workspace-toolbox'
import { ToolOptionsBar } from '../toolbar/tool-options-bar'
import { CanvasWorkspace } from '../workspace/canvas-workspace'
import { PanelDock, LeftDock } from '../panels/panel-dock'
import { TopDock } from '../panels/top-dock'
import { FloatingPanels } from '../panels/floating-panels'
import { NativeModuleShell } from '../panels/native-module-shell'
import { DialogManager } from '../dialogs/dialog-manager'
import { CommandPalette } from '../command-palette'
import { WelcomeScreen } from './welcome-screen'
import { useKeyboardShortcuts } from '../../keyboard-shortcuts'
import { useEditorStore, isInspectorPreset, type WorkspacePreset } from '../../store'
import { engine } from '../../engine/engine'
import { openFiles, placeImageAsSmartLayer } from '../../engine/io'
import { findImageFrameAtScreen } from '../../tools/frame-tool'
import { isDocumentImportFile, isSupportedImportFile } from '../../formats/photopea-formats'
import { startAutoSave } from '../../engine/autosave'
import { dataUrlToCanvas } from '../../image-ops'
import { fileToCanvas } from '../../utils/canvas'
import { dispatchEditorKey, getViewport, setCursorCallbacks, setVirtualInputState } from '../../engine/render'
import { corpusRenderGpu } from '../../engine/gl/corpus-hook'
import { clearChunkReloadGuard } from '../../utils/chunk-recovery'
import { TOOL_DEFS } from '../../constants/tools'
import { setActiveTool } from '../../tools/registry'
import type { ToolId } from '../../types'
import { PanelRight, Wrench, ImagePlus, X } from 'lucide-react'
import { cn } from '@/lib/utils'

const THEME_KEY = 'chays-photo-studio-theme'
const LAST_NON_FIREWORKS_THEME_KEY = 'chays-photo-studio-last-non-fireworks-theme'

function isAppTheme(value: string | null): value is AppTheme {
  return value === 'dark' || value === 'light' || value === 'oled' || value === 'photoshop' || value === 'fireworks'
}

function readSavedTheme(): AppTheme | null {
  if (typeof window === 'undefined') return null
  const saved = window.localStorage.getItem(THEME_KEY)
  return isAppTheme(saved) ? saved : null
}

function readLastNonFireworksTheme(): AppTheme {
  if (typeof window === 'undefined') return 'dark'
  const saved = window.localStorage.getItem(LAST_NON_FIREWORKS_THEME_KEY)
  if (isAppTheme(saved) && saved !== 'fireworks') return saved
  const theme = readSavedTheme()
  return theme && theme !== 'fireworks' ? theme : 'dark'
}

export function EditorApp() {
  const hasDoc = useEditorStore(s => !!s.activeDocId)
  const workspacePreset = useEditorStore(s => s.workspacePreset)
  const [theme, setTheme] = useState<AppTheme>(() => {
    // Entering the Fireworks template applies its Expanded Mode chrome, but an
    // explicit theme choice made while inside it survives a reload.
    const saved = readSavedTheme()
    if (saved) return saved
    if (typeof window !== 'undefined' && useEditorStore.getState().workspacePreset === 'fireworks') return 'fireworks'
    return 'dark'
  })
  const storeSetWorkspacePreset = useEditorStore(s => s.setWorkspacePreset)
  const lastNonFireworksTheme = useRef<AppTheme>(readLastNonFireworksTheme())
  const changeTheme = (next: AppTheme) => {
    if (next !== 'fireworks') {
      lastNonFireworksTheme.current = next
      try { window.localStorage.setItem(LAST_NON_FIREWORKS_THEME_KEY, next) } catch { /* storage unavailable */ }
    }
    setTheme(next)
  }
  const changeWorkspacePreset = (preset: WorkspacePreset) => {
    if (preset === workspacePreset) return
    if (preset === 'fireworks') {
      if (theme !== 'fireworks') {
        lastNonFireworksTheme.current = theme
        try { window.localStorage.setItem(LAST_NON_FIREWORKS_THEME_KEY, theme) } catch { /* storage unavailable */ }
      }
      setTheme('fireworks')
    } else if (workspacePreset === 'fireworks' && theme === 'fireworks') {
      setTheme(lastNonFireworksTheme.current)
    }
    storeSetWorkspacePreset(preset)
  }
  const [mobileMode, setMobileMode] = useState(() => {
    if (typeof window === 'undefined') return false
    const saved = window.localStorage.getItem('zphoto-mobile-mode')
    if (saved === '1') return true
    if (saved === '0') return false
    return window.matchMedia?.('(pointer: coarse)').matches === true || window.innerWidth < 768
  })
  const [mobilePanels, setMobilePanels] = useState(false)
  const [mobileTools, setMobileTools] = useState(false)
  const [dropping, setDropping] = useState(false)

  useKeyboardShortcuts()

  // The editor booted: a chunk failure from now on may recover again.
  useEffect(() => { clearChunkReloadGuard() }, [])

  // Keep system-image paste mounted even on the Welcome screen. CanvasWorkspace
  // only exists while a document is open, so a listener there can never create
  // the first document from Ctrl+V.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      )) return

      const items = event.clipboardData?.items
      if (!items) return
      const imageItem = Array.from(items).find(item =>
        item.kind === 'file' && item.type.startsWith('image/'),
      )
      const file = imageItem?.getAsFile()
      if (!file) return

      event.preventDefault()
      void (async () => {
        try {
          const canvas = await fileToCanvas(file)
          if (!engine.activeDoc) {
            engine.newDocument({
              name: 'Pasted Image',
              width: canvas.width,
              height: canvas.height,
              fill: 'transparent',
            })
            const layer = engine.addLayerFromCanvas(canvas, 'Pasted Image', {
              center: false,
              historyLabel: 'Paste Image',
            })
            if (!layer) throw new Error('Could not add pasted image to the new document')
            useEditorStore.getState().pushToast(
              `Created a ${canvas.width} × ${canvas.height} transparent document from clipboard`,
              'success',
            )
          } else {
            const layer = engine.addLayerFromCanvas(canvas, 'Pasted Image')
            if (!layer) throw new Error('Could not paste image into the active document')
            useEditorStore.getState().pushToast('Pasted image as a new layer', 'success')
          }
        } catch {
          useEditorStore.getState().pushToast('Could not decode the pasted image', 'error')
        }
      })()
    }

    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme !== 'light' && theme !== 'fireworks')
    document.documentElement.classList.toggle('oled', theme === 'oled')
    document.documentElement.classList.toggle('photoshop-theme', theme === 'photoshop')
    document.documentElement.classList.toggle('fireworks-theme', theme === 'fireworks')
    document.documentElement.classList.toggle('zphoto', true)
    window.localStorage.setItem(THEME_KEY, theme)
    const desktop = (window as any).chaysPhotoStudio
    if (desktop?.platform === 'win32') void desktop.setTitleBarTheme?.(theme)
  }, [theme])

  useEffect(() => {
    window.localStorage.setItem('zphoto-mobile-mode', mobileMode ? '1' : '0')
    document.documentElement.classList.toggle('zphoto-mobile', mobileMode)
    if (!mobileMode) setVirtualInputState({ shift: false, alt: false, ctrl: false, pan: false })
    return () => document.documentElement.classList.remove('zphoto-mobile')
  }, [mobileMode])

  // Close the mobile sheets as part of the mode change rather than in the
  // effect above: resetting React state inside an effect causes a second
  // render and is flagged by react-hooks/set-state-in-effect.
  const changeMobileMode = (mobile: boolean) => {
    setMobileMode(mobile)
    if (!mobile) {
      setMobilePanels(false)
      setMobileTools(false)
    }
  }

  // engine → store bridge + ui bridge
  useEffect(() => {
    ;(window as any).__zphotoEngine = engine
    ;(window as any).__zphotoStore = useEditorStore
    // Render-corpus GPU/CDP cross-test hook (scripts/render-corpus/gpu-cdp.mjs).
    ;(window as any).__corpusRenderGpu = corpusRenderGpu
    const sync = () => useEditorStore.getState().syncFromEngine()
    sync()
    engine.ui = {
      openDialog: (type, props) => useEditorStore.getState().openDialog(type, props),
      toast: (msg, type) => useEditorStore.getState().pushToast(msg, type),
    }
    engine.loadPersistedActions()
    const unsub = engine.onChange(sync)
    const stopAutoSave = startAutoSave()
    setCursorCallbacks({
      onCursorMove: (x, y) => {
        // lightweight status update — direct store set to avoid full sync
        const s = useEditorStore.getState()
        if (s.cursor?.x !== Math.round(x) || s.cursor?.y !== Math.round(y)) {
          useEditorStore.setState({ cursor: { x, y } })
        }
      },
    })
    return () => {
      unsub()
      stopAutoSave()
    }
  }, [])

  // Protect unsaved work from accidental tab/window closes. Browsers display
  // their own confirmation text for beforeunload.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!engine.docs.some(d => d.dirty)) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  // drag & drop files (window-level, the app's single drop entry point):
  // a single image + an open document → Photoshop-style place as Smart Object
  // layer; otherwise open as documents (project files too). The depth counter
  // keeps the overlay stable while hovering nested elements.
  // INTERNAL result drags (AI Generate preview → canvas) carry the
  // 'text/x-chays-result' marker and are placed at the drop point.
  useEffect(() => {
    let depth = 0
    const isResultDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('text/x-chays-result')
    const placeGeneratedAtPoint = async (dataUrl: string, clientX: number, clientY: number) => {
      try {
        const canvas = await dataUrlToCanvas(dataUrl)
        let doc = engine.activeDoc
        if (!doc) {
          engine.newDocument({ name: 'Generated Image', width: canvas.width, height: canvas.height, fill: 'transparent' })
          doc = engine.activeDoc
          if (!doc) return
        }
        // drop point → document space (canvas-host coords → pan/zoom)
        const host = getViewport().host
        const rect = host?.getBoundingClientRect()
        const docX = rect ? (clientX - rect.left - doc.view.panX) / doc.view.zoom : doc.width / 2
        const docY = rect ? (clientY - rect.top - doc.view.panY) / doc.view.zoom : doc.height / 2
        const layer = engine.addLayerFromCanvas(canvas, 'Generated Image')
        if (layer && (canvas.width !== doc.width || canvas.height !== doc.height)) {
          // native-size layer: position its center on the drop point (kept
          // within the doc so the drop always lands visibly on canvas)
          const cx = Math.min(Math.max(docX, 0), doc.width)
          const cy = Math.min(Math.max(docY, 0), doc.height)
          layer.offsetX = Math.round(cx - canvas.width / 2)
          layer.offsetY = Math.round(cy - canvas.height / 2)
          engine.emit()
        }
        useEditorStore.getState().pushToast('Placed generated image at the drop point', 'success')
      } catch {
        useEditorStore.getState().pushToast("Couldn't place the generated image", 'error')
      }
    }
    const filesOf = (e: DragEvent) => Array.from(e.dataTransfer?.files ?? [])
    const onDrop = (e: DragEvent) => {
      e.preventDefault()
      depth = 0
      setDropping(false)
      // AI Generate result drag → place as a layer at the drop point
      if (isResultDrag(e)) {
        const stash = (window as any).__chaysDragResult as { dataUrl: string } | undefined
        ;(window as any).__chaysDragResult = null
        if (stash?.dataUrl) void placeGeneratedAtPoint(stash.dataUrl, e.clientX, e.clientY)
        return
      }
      const files = filesOf(e)
      if (!files.length) return
      const projects = files.filter(f => f.name.endsWith('.zproj.json'))
      const supported = (f: File) => isSupportedImportFile(f)
      const importable = files.filter(f => !f.name.endsWith('.zproj.json') && supported(f))
      const others = files.filter(f => !f.name.endsWith('.zproj.json') && !supported(f))
      if (others.length) useEditorStore.getState().pushToast(`Skipped ${others.length} unsupported file${others.length > 1 ? 's' : ''}`, 'error')
      if (projects.length) void openFiles(projects)
      // A PDF (and other complex documents) must be imported as a document so
      // its text, vectors, pages and form objects survive. Placing it through
      // the raster Smart Object path would flatten it to one page image.
      if (importable.length === 1 && engine.activeDoc && !isDocumentImportFile(importable[0])) {
        void placeImageAsSmartLayer(importable[0], findImageFrameAtScreen(e.clientX, e.clientY))
      } else if (importable.length) {
        void openFiles(importable)
      }
    }
    const onDragOver = (e: DragEvent) => {
      // FILE drags: the whole window is a drop target for opening images —
      // cancel + 'copy' so the browser lets the file land anywhere.
      // INTERNAL drags (toolbar tools, layers, timeline frames) carry only
      // text/plain: leave them to their own handlers. Stomping dropEffect
      // to 'copy' here made every effectAllowed='move' drag mismatch, so
      // Chromium refused to dispatch the drop event at all (drags "not
      // working" / flaky depending on whether the last event before the
      // release happened to be a dragenter).
      // AI result drags are also internal, but must land on the canvas:
      // cancel them so the browser dispatches the drop.
      if (isResultDrag(e)) {
        e.preventDefault()
        e.dataTransfer!.dropEffect = 'copy'
        return
      }
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    }
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault()
      depth++
      if (e.dataTransfer?.types?.includes('Files') || isResultDrag(e)) setDropping(true)
    }
    const onDragLeave = () => {
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDropping(false)
    }
    window.addEventListener('drop', onDrop)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragleave', onDragLeave)
    return () => {
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragleave', onDragLeave)
    }
  }, [])

  // deep link / browser-plugin import: `?url=<image>` opens that image
  // (used by the browser plugin's "Edit image in Chay's Photo Studio"
  // context menu and by external links). Runs once; the param is then
  // stripped so reloads don't re-import.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const raw = params.get('url') || params.get('image') || params.get('src')
    if (!raw) return
    for (const k of ['url', 'image', 'src']) params.delete(k)
    const qs = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash)
    const url = raw.startsWith('/') ? new URL(raw, window.location.origin).href : raw
    void (async () => {
      try {
        const res = await fetch(url, { mode: 'cors' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const blob = await res.blob()
        if (!blob.type.startsWith('image/')) throw new Error('not an image')
        const nameFromUrl = decodeURIComponent(url.split('/').pop()?.split('?')[0] || '')
        const file = new File([blob], nameFromUrl || 'image.png', { type: blob.type })
        await openFiles([file])
        useEditorStore.getState().pushToast('Opened image from link', 'success')
      } catch {
        useEditorStore.getState().pushToast("Couldn't load the image from that link — the site may block cross-origin requests. Save it to your device and drop it here instead.", 'error')
      }
    })()
  }, [])

  // Electron desktop launches: images opened via file association /
  // "Open with" arrive as `chays:open-file` DOM events carrying a
  // File or File[] (bridged by src/app/native-bridges.tsx). No-op
  // in the browser.
  useEffect(() => {
    const onOpenFile = (e: Event) => {
      const detail = (e as CustomEvent<File | File[]>).detail
      const files = detail instanceof File ? [detail] : Array.isArray(detail) ? detail.filter(f => f instanceof File) : []
      if (files.length) void openFiles(files)
    }
    window.addEventListener('chays:open-file', onOpenFile as EventListener)
    ;(window as unknown as { __chaysOpenFileReady?: boolean }).__chaysOpenFileReady = true
    return () => {
      ;(window as unknown as { __chaysOpenFileReady?: boolean }).__chaysOpenFileReady = false
      window.removeEventListener('chays:open-file', onOpenFile as EventListener)
    }
  }, [])

  // Suppress the browser/webview-native context menu across the whole editor
  // so the app's custom menus (canvas, layers, panels, toolbar) are the only
  // right-click surface — in Chrome, Edge, Electron and the Tauri webview.
  // Text-editing fields keep the native menu for copy/paste/select-all.
  useEffect(() => {
    const EDITABLE = 'input[type="text"], input[type="search"], input[type="email"], input[type="url"], input[type="tel"], input[type="password"], input[type="number"], textarea, [contenteditable=""], [contenteditable="true"]'
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest?.(EDITABLE)) return
      event.preventDefault()
    }
    window.addEventListener('contextmenu', onContextMenu)
    return () => window.removeEventListener('contextmenu', onContextMenu)
  }, [])

  // keep zoom display fresh
  useEffect(() => {
    const id = setInterval(() => {
      const doc = engine.activeDoc
      if (doc) {
        const s = useEditorStore.getState()
        if (Math.abs(s.zoom - doc.view.zoom) > 0.001) useEditorStore.setState({ zoom: doc.view.zoom })
      }
    }, 400)
    return () => clearInterval(id)
  }, [])

  const isWindowsElectron = typeof window !== 'undefined' && (window as any).chaysPhotoStudio?.platform === 'win32'

  return (
    <div className={cn("h-screen w-screen flex flex-col overflow-hidden bg-background text-foreground font-sans select-none", !mobileMode && isInspectorPreset(workspacePreset) && "zphoto-photoshop-workspace")} style={{ ['--ws-bg' as any]: 'var(--workspace)' }}>
      {isWindowsElectron && <div aria-hidden="true" className="h-8 w-full shrink-0" style={{ WebkitAppRegion: 'drag', backgroundColor: 'var(--background)' } as React.CSSProperties} />}
      <div className="relative z-50 shrink-0">
        <MenuBar theme={theme} setTheme={changeTheme} mobileMode={mobileMode} setMobileMode={changeMobileMode} setWorkspacePreset={changeWorkspacePreset} />
      </div>
      {!mobileMode && workspacePreset === 'fireworks' && <FireworksToolbar />}
      <div className={cn('relative z-0 flex-1 min-h-0 flex', mobileMode ? 'flex-col-reverse' : 'flex-row')}>
        {/* touch mode uses a compact top tool strip + panel drawers at any viewport width */}
        <div className="flex flex-1 min-h-0 min-w-0">
          {!mobileMode && workspacePreset !== 'paint' && (
            <div className={cn("hidden md:flex shrink-0", workspacePreset === 'gimp' && "w-[300px] border-r border-border/70", workspacePreset === 'fireworks' && "w-[84px]")}>
              <NativeModuleShell id="tools" axis="vertical" className={workspacePreset === 'fireworks' ? 'w-full' : undefined}>
                <WorkspaceToolbox embedded={workspacePreset === 'gimp'} />
              </NativeModuleShell>
              {workspacePreset === 'gimp' && (
                /* GIMP keeps the toolbox narrow and puts the tool options
                   beside it — a full-width column would leave the toolbox
                   floating in empty space. */
                <section aria-label="GIMP-style tool options" className="flex-1 min-w-0 min-h-0 flex flex-col bg-panel">
                  <div className="px-2 py-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase shrink-0">Tool Options</div>
                  <div className="flex-1 min-h-0 flex flex-col">
                    <ToolOptionsBar embedded layout="vertical" />
                  </div>
                </section>
              )}
            </div>
          )}
          {!mobileMode && <LeftDock />}
          <div data-workspace className="flex flex-1 min-w-0 flex-col">
            {mobileMode ? (
              <div>
                <Toolbar compact />
                <ToolOptionsBar mobile />
              </div>
            ) : (
              <>
                {workspacePreset === 'paint' && (
                  <section
                    aria-label="MS Paint ribbon"
                    data-workspace-ribbon="paint"
                    className="relative isolate hidden md:flex min-w-0 shrink-0 flex-col border-b border-border bg-panel shadow-sm"
                  >
                    {/* Tools and their options are normal-flow rows. No fixed
                        heights or z-index tricks: a wrapped group grows the
                        tools row and pushes the options row down instead of
                        overlapping it. */}
                    <div className="flex min-h-[4.5rem] min-w-0 shrink-0 items-stretch">
                      <div className="flex shrink-0 items-center border-r border-border px-3 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Tools</div>
                      <div className="flex min-w-0 flex-1 items-stretch">
                        <Toolbar compact clusterWindows />
                      </div>
                      <div className="flex shrink-0 items-center">
                        <PaintColorPalette />
                      </div>
                    </div>
                    <div className="min-h-9 shrink-0 border-t border-border/70">
                      <NativeModuleShell id="tool-options" axis="horizontal">
                        <ToolOptionsBar embedded />
                      </NativeModuleShell>
                    </div>
                  </section>
                )}
                <div className="md:hidden">
                  <Toolbar compact />
                  <ToolOptionsBar />
                </div>
                {workspacePreset !== 'gimp' && workspacePreset !== 'paint' && workspacePreset !== 'fireworks' && (
                  <div className="hidden md:block">
                    <NativeModuleShell id="tool-options" axis="horizontal">
                      <ToolOptionsBar embedded />
                    </NativeModuleShell>
                  </div>
                )}
              </>
            )}
            {!mobileMode && (
              <div className="hidden md:flex min-w-0 shrink-0 items-start">
                <TopDock side="top-left" />
                <div className="min-w-0 flex-1"><TopDock /></div>
                <TopDock side="top-right" />
              </div>
            )}
            {hasDoc ? <CanvasWorkspace mobile={mobileMode} /> : (
              <div className="flex-1 flex flex-col min-h-0">
                <WelcomeScreen />
                {mobileMode && <MobileStatusBar />}
              </div>
            )}
            {!mobileMode && (
              <div className="hidden md:flex min-w-0 shrink-0 items-end">
                <TopDock side="bottom-left" />
                <div className="min-w-0 flex-1"><TopDock side="bottom" /></div>
                <TopDock side="bottom-right" />
              </div>
            )}
          </div>
        </div>

        {!mobileMode && <PanelDock />}

        {mobileMode && mobilePanels && (
          <div className="fixed inset-0 z-40 flex">
            <div className="flex-1 bg-black/50" onClick={() => setMobilePanels(false)} />
            <div className="w-[88vw] max-w-sm h-full shadow-2xl animate-in slide-in-from-right-4">
              <PanelDock mobile />
            </div>
          </div>
        )}
      </div>

      {mobileMode && hasDoc && <MobileInputBar />}

      {/* Desktop can float panels; touch mode keeps all panels in the drawer. */}
      {!mobileMode && <FloatingPanels />}

      <Toasts mobileMode={mobileMode && hasDoc} />
      <DialogManager />

      {mobileMode && (
        <>
          <MobileToolsToggle
            onOpenPanels={() => setMobilePanels(v => !v)}
            panelsOpen={mobilePanels}
            onOpenTools={() => setMobileTools(v => !v)}
            toolsOpen={mobileTools}
            raised={hasDoc}
          />
          {mobileTools && <MobileToolsSheet onClose={() => setMobileTools(false)} />}
        </>
      )}

      {/* drop overlay (drag images onto the app) */}
      {dropping && (
        <div className="fixed inset-0 z-[90] pointer-events-none flex items-center justify-center p-4">
          <div className="absolute inset-4 border-2 border-dashed border-primary/70 rounded-xl bg-primary/5" />
          <div className="relative bg-panel/95 border rounded-lg px-8 py-5 text-center shadow-2xl">
            <ImagePlus size={26} className="mx-auto text-primary mb-2" aria-hidden />
            <div className="text-sm font-medium">Drop images or videos here</div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {engine.activeDoc
                ? 'A single image is placed as a Smart Object layer in this document'
                : 'Images and selected video frames open as new documents'}
            </div>
          </div>
        </div>
      )}
      <CommandPalette />
    </div>
  )
}

function Toasts({ mobileMode = false }: { mobileMode?: boolean }) {
  const toasts = useEditorStore(s => s.toasts)
  return (
    <div className={cn('fixed left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-2 items-center pointer-events-none', mobileMode ? 'bottom-20' : 'bottom-10')}>
      {toasts.map(t => (
        <div
          key={t.id}
          className={cn(
            'px-3 py-1.5 rounded-md border shadow-lg text-xs animate-in fade-in slide-in-from-bottom-2 pointer-events-auto',
            t.type === 'success' ? 'bg-primary text-primary-foreground border-primary' :
            t.type === 'error' ? 'bg-destructive text-white border-destructive' :
            'bg-popover text-popover-foreground border-border'
          )}
          role="status"
        >
          {t.msg}
        </div>
      ))}
    </div>
  )
}


function MobileInputBar() {
  const activeTool = useEditorStore(s => s.activeTool)
  const toolOptions = useEditorStore(s => s.toolOptions[s.activeTool])
  const setToolOption = useEditorStore(s => s.setToolOption)
  const [mods, setMods] = useState({ shift: false, alt: false, ctrl: false, pan: false })
  const def = TOOL_DEFS.find(t => t.id === activeTool)
  const sizeCtl = def?.options.find(o => o.key === 'size')
  const size = Number(toolOptions?.size ?? def?.defaults.size)

  useEffect(() => {
    setVirtualInputState(mods)
    return () => setVirtualInputState({ shift: false, alt: false, ctrl: false, pan: false })
  }, [mods])

  const toggle = (key: keyof typeof mods) => {
    setMods(m => ({ ...m, [key]: !m[key] }))
  }

  const send = (key: string) => dispatchEditorKey(key, { shift: mods.shift })

  const nudgeSize = (dir: -1 | 1) => {
    if (!def || !sizeCtl || !Number.isFinite(size)) return
    const step = size >= 200 ? 25 : size >= 100 ? 10 : size >= 50 ? 5 : size >= 10 ? 2 : 1
    const next = Math.max(sizeCtl.min ?? 1, Math.min(sizeCtl.max ?? 500, size + dir * step))
    setToolOption(activeTool, 'size', next)
  }

  const modifier = (key: keyof typeof mods, label: string, hint: string) => (
    <button
      type="button"
      className={cn(
        'h-10 min-w-12 px-2 rounded-md border text-[10px] font-semibold touch-manipulation transition-colors',
        mods[key]
          ? 'border-primary bg-primary/20 text-primary'
          : 'border-border bg-background/60 text-muted-foreground active:bg-accent',
      )}
      onClick={() => toggle(key)}
      aria-pressed={mods[key]}
      title={hint}
    >
      {label}
    </button>
  )

  const action = (label: string, key: string, Icon: ComponentType<{ size?: number }>, hint: string) => (
    <button
      type="button"
      className="h-10 min-w-11 px-2 rounded-md border border-border bg-background/60 text-muted-foreground active:bg-accent active:text-foreground flex items-center justify-center gap-1 touch-manipulation"
      onClick={() => send(key)}
      title={hint}
      aria-label={hint}
    >
      <Icon size={14} />
      <span className="text-[9px]">{label}</span>
    </button>
  )

  return (
    <div className="h-[58px] flex-shrink-0 border-t bg-panel/95 backdrop-blur supports-[backdrop-filter]:bg-panel/90">
      <div className="h-full flex items-center gap-1.5 overflow-x-auto zphoto-scroll px-2 py-1.5" role="toolbar" aria-label="Touch modifiers and tool actions">
        {modifier('shift', 'Shift', 'Virtual Shift — add selections, constrain movement, or use the tool’s Shift behavior')}
        {modifier('alt', 'Alt', 'Virtual Alt / Option — subtract selections, sample clone/heal sources, or use the tool’s Alt behavior')}
        {modifier('ctrl', 'Ctrl', 'Virtual Ctrl / Cmd — edit paths, multi-select, or use the tool’s Ctrl/Cmd behavior')}
        {modifier('pan', 'Pan', 'Pan the canvas with one finger without changing tools')}

        <div className="h-8 w-px bg-border shrink-0 mx-0.5" />

        {action('Cancel', 'Escape', Icons.X, 'Cancel the current tool operation (Escape)')}
        {action('Done', 'Enter', Icons.Check, 'Commit/finish the current tool operation (Enter)')}
        {action('Back', 'Backspace', Icons.Undo2, 'Remove the last point or perform the active tool’s Backspace action')}
        {action('Delete', 'Delete', Icons.Trash2, 'Delete the selected point/content or perform the active tool’s Delete action')}

        {sizeCtl && Number.isFinite(size) && (
          <>
            <div className="h-8 w-px bg-border shrink-0 mx-0.5" />
            <button type="button" className="h-10 min-w-10 rounded-md border bg-background/60 active:bg-accent" onClick={() => nudgeSize(-1)} title="Decrease brush/tool size" aria-label="Decrease tool size">
              <Icons.Minus size={15} className="mx-auto" />
            </button>
            <div className="min-w-10 text-center text-[9px] text-muted-foreground tabular-nums">
              <div className="font-medium text-foreground">{Math.round(size)}</div>
              <div>Size</div>
            </div>
            <button type="button" className="h-10 min-w-10 rounded-md border bg-background/60 active:bg-accent" onClick={() => nudgeSize(1)} title="Increase brush/tool size" aria-label="Increase tool size">
              <Icons.Plus size={15} className="mx-auto" />
            </button>
          </>
        )}

        <div className="h-8 w-px bg-border shrink-0 mx-0.5" />

        <button type="button" className="h-10 w-10 shrink-0 rounded-md border bg-background/60 active:bg-accent" onClick={() => send('ArrowLeft')} aria-label="Nudge left"><Icons.ArrowLeft size={14} className="mx-auto" /></button>
        <button type="button" className="h-10 w-10 shrink-0 rounded-md border bg-background/60 active:bg-accent" onClick={() => send('ArrowUp')} aria-label="Nudge up"><Icons.ArrowUp size={14} className="mx-auto" /></button>
        <button type="button" className="h-10 w-10 shrink-0 rounded-md border bg-background/60 active:bg-accent" onClick={() => send('ArrowDown')} aria-label="Nudge down"><Icons.ArrowDown size={14} className="mx-auto" /></button>
        <button type="button" className="h-10 w-10 shrink-0 rounded-md border bg-background/60 active:bg-accent" onClick={() => send('ArrowRight')} aria-label="Nudge right"><Icons.ArrowRight size={14} className="mx-auto" /></button>

        <button
          type="button"
          className="h-10 min-w-12 px-2 rounded-md border border-border bg-background/60 text-[9px] text-muted-foreground active:bg-accent"
          onClick={() => setMods({ shift: false, alt: false, ctrl: false, pan: false })}
          title="Release all virtual modifiers"
        >
          Clear
        </button>
      </div>
    </div>
  )
}

function MobileStatusBar() {
  return (
    <div className="h-7 flex items-center px-3 bg-panel border-t text-[10px] text-muted-foreground flex-shrink-0">
      Ready — open an image or create a document
    </div>
  )
}

function MobileToolsToggle({ onOpenPanels, panelsOpen, onOpenTools, toolsOpen, raised }: {
  onOpenPanels(): void
  panelsOpen: boolean
  onOpenTools(): void
  toolsOpen: boolean
  raised: boolean
}) {
  return (
    <div className={cn('fixed right-3 z-40 flex flex-col gap-2', raised ? 'bottom-[72px]' : 'bottom-11')}>
      <button
        className="w-11 h-11 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center active:scale-95 transition-transform"
        onClick={onOpenPanels}
        aria-label="Toggle panels"
        title="Panels"
      >
        <PanelRight size={18} />
      </button>
      <button
        className={cn(
          'w-11 h-11 rounded-full shadow-lg flex items-center justify-center active:scale-95 transition-transform',
          toolsOpen || panelsOpen ? 'bg-muted text-foreground' : 'bg-secondary text-secondary-foreground'
        )}
        onClick={onOpenTools}
        aria-label="Quick tools"
        aria-expanded={toolsOpen}
        title="Quick tools — jump to any tool"
      >
        <Wrench size={18} />
      </button>
    </div>
  )
}

/** bottom sheet with the full grouped tool list — the wrench button's payload */
function MobileToolsSheet({ onClose }: { onClose(): void }) {
  const activeTool = useEditorStore(s => s.activeTool)

  const groups: [number, ToolId[]][] = (() => {
    const map = new Map<number, ToolId[]>()
    for (const def of TOOL_DEFS) {
      if (!map.has(def.group)) map.set(def.group, [])
      map.get(def.group)!.push(def.id)
    }
    return [...map.entries()]
  })()

  const pick = (id: ToolId) => {
    activateTool(id)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-label="Quick tools">
      <div className="flex-1 bg-black/50" onClick={onClose} />
      <div className="bg-panel border-t rounded-t-xl max-h-[65vh] flex flex-col animate-in slide-in-from-bottom-4 duration-200 shadow-2xl">
        <div className="flex items-center px-4 h-10 border-b flex-shrink-0">
          <span className="text-xs font-semibold">Tools</span>
          <span className="flex-1" />
          <button
            type="button"
            className="h-7 w-7 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent"
            onClick={onClose}
            aria-label="Close quick tools"
          >
            <X size={15} />
          </button>
        </div>
        <div className="overflow-y-auto p-3 flex flex-col gap-3">
          {groups.map(([group, tools]) => (
            <div key={group} className="grid grid-cols-4 gap-1.5">
              {tools.map(id => {
                const def = TOOL_DEFS.find(t => t.id === id)!
                const Icon = (Icons as any)[def.icon] ?? Icons.MousePointer2
                return (
                  <button
                    key={id}
                    type="button"
                    className={cn(
                      'flex flex-col items-center gap-1 py-2.5 px-1 rounded-lg border transition-colors min-h-[64px]',
                      activeTool === id
                        ? 'border-primary/60 bg-primary/10 text-primary'
                        : 'border-border bg-background/40 text-muted-foreground hover:text-foreground hover:bg-accent/40'
                    )}
                    onClick={() => pick(id)}
                    aria-pressed={activeTool === id}
                  >
                    <Icon size={18} strokeWidth={1.75} />
                    <span className="text-[9px] leading-tight text-center truncate w-full">{def.label}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// export viewport accessor for menus
export function fitViewport() {
  getViewport().fit()
}

/** shared tool activation — store + tools registry + engine tracking */
function activateTool(id: ToolId) {
  useEditorStore.getState().setTool(id)
  setActiveTool(id)
  ;(engine as any)._activeToolId = id
}

/** Compact Paint-style foreground/background swatches and quick color palette. */
function PaintColorPalette() {
  const fg = useEditorStore(s => s.fgColor)
  const bg = useEditorStore(s => s.bgColor)
  const setFg = useEditorStore(s => s.setFgColor)
  const setBg = useEditorStore(s => s.setBgColor)
  const setTarget = useEditorStore(s => s.setActiveColorTarget)
  const swap = useEditorStore(s => s.swapColors)
  const colors = ['#000000','#ffffff','#7f7f7f','#c3c3c3','#880015','#ed1c24','#ff7f27','#fff200','#22b14c','#00a2e8','#3f48cc','#a349a4','#b97a57','#ffaec9','#ffc90e','#efe4b0','#b5e61d','#99d9ea','#7092be','#c8bfe7']
  return (
    <div aria-label="Paint color palette" className="flex shrink-0 items-center gap-2 border-l border-border px-2 py-1">
      <div className="relative h-9 w-12 shrink-0" aria-label="Foreground and background colors">
        <label className="absolute left-0 top-0 z-10 h-6 w-6 cursor-pointer rounded-sm border-2 border-foreground shadow-sm" style={{ backgroundColor: fg }} title="Foreground color">
          <input type="color" value={fg} onFocus={() => setTarget('fg')} onChange={e => { setTarget('fg'); setFg(e.target.value) }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Choose foreground color" />
        </label>
        <label className="absolute bottom-0 right-0 h-6 w-6 cursor-pointer rounded-sm border-2 border-foreground shadow-sm" style={{ backgroundColor: bg }} title="Background color">
          <input type="color" value={bg} onFocus={() => setTarget('bg')} onChange={e => { setTarget('bg'); setBg(e.target.value) }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Choose background color" />
        </label>
      </div>
      <div className="grid grid-cols-10 gap-0.5" aria-label="Quick colors">
        {colors.map(color => (
          <button key={color} type="button" onClick={() => { setTarget('fg'); setFg(color) }} title={color} aria-label={`Set foreground color to ${color}`} className="h-3.5 w-3.5 rounded-[2px] border border-black/30 shadow-sm hover:scale-125 focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary" style={{ backgroundColor: color }} />
        ))}
      </div>
      <button type="button" onClick={swap} title="Swap foreground and background colors" aria-label="Swap colors" className="rounded px-1 text-xs text-muted-foreground hover:bg-accent">⇄</button>
    </div>
  )
}
