'use client'
// Floating panel windows + shared window-drag controller.
//
// Layout: <FloatingPanels /> renders a fixed, click-through layer (z-30) above
// the workspace; each window is absolutely positioned from the store rect.
//
// Drag architecture: a single module-level "session" drives all window drags
// (move / resize) via window-level pointer listeners. Geometry during the drag
// is applied by DIRECT DOM mutation (no store churn); the final rect is
// committed to the store on release. Escape cancels back to the pre-drag state.
// `beginWindowDrag()` lets the dock hand off a tab-drag gesture: it floats the
// panel under the pointer and starts a session in the same gesture.
//
// Drop-to-dock: while a move session is active, all docks are drop targets.
// Docks highlight through the 'zphoto-dockdrop' CustomEvent, and the edge
// strips render a translucent indicator in this layer. The Paint ribbon is
// the broad top toolbox drop area: toolbox groups return to their ribbon
// home there, while other panels dock to Top.
import { memo, useEffect, useState } from 'react'
import { Pin, PinOff } from 'lucide-react'
import { useEditorStore, type PanelRect, type DockSide, type WorkspacePreset } from '../../store'
import { PANEL_MAP } from './panel-registry'
import { PanelContextMenu } from './panel-actions-menu'
import { beginWindowDrag, registerWindowDragStarter, type WindowDragHint } from './window-drag'
import { resolvePanelRibbonTarget } from './dock-resolution'
import { cn } from '@/lib/utils'

export { beginWindowDrag }

type ResizeEdge = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
type DragMode = 'move' | `resize-${ResizeEdge}`

export const DOCK_DROP_EVENT = 'zphoto-dockdrop'

interface DockDropDetail {
  active: boolean
  side?: DockSide
  home?: boolean
  strip?: DOMRect
}

/** depth of the canvas-edge strips that dock panels while the target itself
 *  is hidden (left rail closed / top strip empty) */
const EDGE_STRIP_W = 64

interface DropTarget {
  kind: 'home' | 'dock'
  side: DockSide | null
  strip: DOMRect | null
}

interface Session {
  id: string
  pointerId: number
  mode: DragMode
  startPointer: { x: number; y: number }
  startRect: PanelRect
  /** pre-drag rect — restored on Escape */
  origin: PanelRect | null
  /** true when the drag began from a dock tab (Escape re-docks) */
  originDocked: boolean
  /** native workspace module pulled from its built-in home position */
  originHome: boolean
  el: HTMLElement | null
  chromeApplied: boolean
  last: { x: number; y: number; w: number; h: number }
  dropTarget: DropTarget | null
  dropTargetKey: string
}

let session: Session | null = null

const clampNum = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

function findWindowEl(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-floating-panel="${CSS.escape(id)}"]`)
}

function setDockDrop(target: DropTarget | null) {
  const detail: DockDropDetail = {
    active: !!target,
    side: target?.kind === 'dock' ? target.side ?? undefined : undefined,
    home: target?.kind === 'home',
    strip: target?.strip ?? undefined,
  }
  window.dispatchEvent(new CustomEvent<DockDropDetail>(DOCK_DROP_EVENT, { detail }))
}

// ---- drop zone detection -------------------------------------------------------

/** The virtual corner zones take priority, including where they overlap a
 *  full-width dock. Keep them separate from the Paint ribbon home target so
 *  all eight dock destinations remain reachable. */
function cornerDockZoneAt(x: number, y: number): DropTarget | null {
  const ws = document.querySelector('[data-workspace]')?.getBoundingClientRect()
  if (!ws) return null
  const inRect = (r: DOMRect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  const w = Math.min(110, Math.max(56, ws.width * .22))
  const h = Math.min(100, Math.max(52, ws.height * .20))
  const corners: { side: DockSide; r: DOMRect }[] = [
    { side: 'top-left', r: new DOMRect(ws.left, ws.top, w, h) },
    { side: 'top-right', r: new DOMRect(ws.right-w, ws.top, w, h) },
    { side: 'bottom-left', r: new DOMRect(ws.left, ws.bottom-h, w, h) },
    { side: 'bottom-right', r: new DOMRect(ws.right-w, ws.bottom-h, w, h) },
  ]
  for (const {side,r} of corners) if (inRect(r)) return {kind:'dock', side, strip:r}
  return null
}

/** which dock would the pointer (x, y) drop into? Every panel — including
 *  Color — can dock into any area (right / left / top / floating). */
function dockZoneAt(x: number, y: number): DropTarget | null {
  const ws = document.querySelector('[data-workspace]')?.getBoundingClientRect()
  const inRect = (r: DOMRect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  const existing = (side: DockSide) => document.querySelector(`[data-panel-dock="${side}"]`)?.getBoundingClientRect()
  const corner = cornerDockZoneAt(x, y)
  if (corner) return corner
  for (const side of ['top-left','top-right','bottom-left','bottom-right'] as DockSide[]) {
    const rect = existing(side)
    if (rect && rect.width && rect.height && inRect(rect)) return {kind:'dock', side, strip:null}
  }
  for (const side of ['right','left','top','bottom'] as DockSide[]) {
    const rect = existing(side)
    if (rect && rect.height >= 8 && rect.width >= 8 && inRect(rect)) return {kind:'dock', side, strip:null}
  }
  if (!ws) return null
  const edge = EDGE_STRIP_W
  if (x >= ws.left && x <= ws.right && y >= ws.top && y <= ws.top+edge)
    return {kind:'dock', side:'top', strip:new DOMRect(ws.left,ws.top,ws.width,edge)}
  if (x >= ws.left && x <= ws.right && y >= ws.bottom-edge && y <= ws.bottom)
    return {kind:'dock', side:'bottom', strip:new DOMRect(ws.left,ws.bottom-edge,ws.width,edge)}
  if (y >= ws.top && y <= ws.bottom && x >= ws.left && x <= ws.left+edge)
    return {kind:'dock', side:'left', strip:new DOMRect(ws.left,ws.top,edge,ws.height)}
  if (y >= ws.top && y <= ws.bottom && x >= ws.right-edge && x <= ws.right)
    return {kind:'dock', side:'right', strip:new DOMRect(ws.right-edge,ws.top,edge,ws.height)}
  return null
}

/** The entire Paint ribbon is the top toolbox drop area. Toolbox groups
 *  return to their ribbon home there; every other panel docks to Top. */
function paintRibbonZoneAt(
  x: number,
  y: number,
  id: string,
  workspacePreset: WorkspacePreset,
): DropTarget | null {
  if (workspacePreset !== 'paint') return null
  const ribbon = document.querySelector('[data-workspace-ribbon="paint"]')
  if (!ribbon) return null
  const rect = ribbon.getBoundingClientRect()
  const target = resolvePanelRibbonTarget(id, workspacePreset, rect, x, y)
  return target
    ? { kind: target.kind, side: target.side, strip: target.rect }
    : null
}

function dropTargetAt(
  x: number,
  y: number,
  id: string,
  workspacePreset: WorkspacePreset,
): DropTarget | null {
  // Corner docks remain exclusive even where they overlap the Paint ribbon.
  // The rest of the ribbon acts as the broad Top toolbox drop area.
  const corner = cornerDockZoneAt(x, y)
  if (corner) return corner
  return paintRibbonZoneAt(x, y, id, workspacePreset) ?? dockZoneAt(x, y)
}

function dropTargetKey(target: DropTarget | null): string {
  if (!target) return ''
  const strip = target.strip
    ? `${target.strip.left},${target.strip.top},${target.strip.width},${target.strip.height}`
    : ''
  return `${target.kind}:${target.side ?? ''}:${strip}`
}

function updateSessionTarget(
  s: Session,
  x: number,
  y: number,
  workspacePreset: WorkspacePreset,
) {
  const target = dropTargetAt(x, y, s.id, workspacePreset)
  const key = dropTargetKey(target)
  // DOMRects are recreated per call — compare geometry, not references, so
  // the event only fires when the target actually changes.
  if (key !== s.dropTargetKey) {
    s.dropTarget = target
    s.dropTargetKey = key
    setDockDrop(target)
  }
}

// ---- session event handlers (window-level) -----------------------------------

function onSessionMove(e: PointerEvent) {
  const s = session
  if (!s || e.pointerId !== s.pointerId) return
  const state = useEditorStore.getState()
  if (state.workspaceLayoutLocks[state.workspacePreset].panels || state.pinnedPanels.includes(s.id)) {
    // Locked layout or a window pinned mid-drag: snap back, never reposition.
    commitSession(true)
    return
  }
  // Browser context menus and React reparenting can outlive the pointer
  // capture of the original dock tab. A stale mouse drag must never be
  // updated by hover or right-click movement after the left button releases.
  if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
    // The button was released somewhere we never saw it (often outside the
    // window). Keep whatever the gesture achieved — snapping back to the
    // start rect reads as "the resize reset itself".
    commitSession(false)
    return
  }
  const vw = window.innerWidth
  const vh = window.innerHeight
  const def = PANEL_MAP[s.id]
  const minW = def?.minFloat.w ?? 200
  const minH = def?.minFloat.h ?? 160
  const dx = e.clientX - s.startPointer.x
  const dy = e.clientY - s.startPointer.y

  let { x, y, w, h } = s.last
  if (s.mode === 'move') {
    x = clampNum(s.startRect.x + dx, -s.startRect.w + 80, Math.max(-s.startRect.w + 80, vw - 80))
    y = clampNum(s.startRect.y + dy, 48, Math.max(48, vh - 40))
  } else {
    const edge = s.mode.slice('resize-'.length) as ResizeEdge
    if (edge.includes('e')) {
      w = clampNum(s.startRect.w + dx, minW, Math.max(minW, vw - s.startRect.x))
    }
    if (edge.includes('s')) {
      h = clampNum(s.startRect.h + dy, minH, Math.max(minH, vh - s.startRect.y))
    }
    if (edge.includes('w')) {
      w = clampNum(s.startRect.w - dx, minW, vw)
      x = s.startRect.x + (s.startRect.w - w)
      x = clampNum(x, -w + 80, s.startRect.x + s.startRect.w - minW)
    }
    if (edge.includes('n')) {
      h = clampNum(s.startRect.h - dy, minH, vh)
      y = s.startRect.y + (s.startRect.h - h)
      y = clampNum(y, 48, s.startRect.y + s.startRect.h - minH)
    }
  }
  s.last = { x, y, w, h }

  if (!s.el) s.el = findWindowEl(s.id)
  const el = s.el
  if (el) {
    if (!s.chromeApplied) {
      s.chromeApplied = true
      el.setAttribute(s.mode === 'move' ? 'data-dragging' : 'data-resizing', '1')
    }
    // direct DOM mutation — the store only sees the final rect on release
    el.style.left = `${x}px`
    el.style.top = `${y}px`
    el.style.width = `${w}px`
    if (s.mode !== 'move') el.style.height = `${h}px`
  }

  // drop targets (move only)
  if (s.mode === 'move') {
    updateSessionTarget(s, e.clientX, e.clientY, state.workspacePreset)
  }
}

function onSessionEnd(e: PointerEvent) {
  const s = session
  if (!s || e.pointerId !== s.pointerId) return
  // A canceled gesture (browser takeover, focus loss mid-drag, pointer leaving
  // the window) keeps the rect the gesture reached; canceling here snaps the
  // window back to its start size, which reads as an unexpected reset.
  if (e.type === 'pointercancel') {
    commitSession(false)
    return
  }
  // Pointer IDs are reused across mouse buttons. A secondary-button release
  // from a context menu must not commit a previously started drag to the dock
  // currently under the pointer.
  if (e.pointerType === 'mouse' && e.button !== 0) {
    commitSession(true)
    return
  }
  const state = useEditorStore.getState()
  if (s.mode === 'move') {
    updateSessionTarget(s, e.clientX, e.clientY, state.workspacePreset)
  }
  commitSession(false)
}

function onSessionKey(e: KeyboardEvent) {
  if (!session) return
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    commitSession(true)
  }
}

function teardownListeners() {
  window.removeEventListener('pointermove', onSessionMove)
  window.removeEventListener('pointerup', onSessionEnd)
  window.removeEventListener('pointercancel', onSessionEnd)
  window.removeEventListener('keydown', onSessionKey, true)
}

function releaseChrome(s: Session) {
  const el = s.el ?? findWindowEl(s.id)
  el?.removeAttribute('data-dragging')
  el?.removeAttribute('data-resizing')
}

function commitSession(cancel: boolean) {
  const s = session
  if (!s) return
  session = null
  teardownListeners()
  setDockDrop(null)
  releaseChrome(s)
  const store = useEditorStore.getState()
  // Pointer-up may be the first event after another control locks the layout
  // or pins the window. Never leave the directly mutated DOM off the saved
  // position.
  if (store.workspaceLayoutLocks[store.workspacePreset].panels || store.pinnedPanels.includes(s.id)) cancel = true

  if (cancel) {
    if (s.originHome) {
      store.homePanel(s.id)
      return
    }
    if (s.originDocked || !s.origin) {
      // drag started from a dock tab → Escape puts it back in its dock
      store.dockPanel(s.id)
      return
    }
    const el = s.el ?? findWindowEl(s.id)
    if (el) {
      el.style.left = `${s.origin.x}px`
      el.style.top = `${s.origin.y}px`
      el.style.width = `${s.origin.w}px`
      el.style.height = `${s.origin.h}px`
    }
    store.movePanel(s.id, s.origin.x, s.origin.y)
    store.resizePanel(s.id, s.origin.w, s.origin.h)
    return
  }

  if (s.mode === 'move' && s.dropTarget?.kind === 'home') {
    store.homePanel(s.id) // drop over the Paint ribbon → restore its ribbon group
    return
  }
  if (s.mode === 'move' && s.dropTarget?.kind === 'dock' && s.dropTarget.side) {
    store.dockPanel(s.id, s.dropTarget.side) // drop over a dock zone → dock on that side
    return
  }
  if (s.mode === 'move') {
    store.movePanel(s.id, s.last.x, s.last.y)
  } else {
    store.setPanelRect(s.id, s.last)
  }
}

function startSession(
  id: string,
  pointerId: number,
  mode: DragMode,
  startPointer: { x: number; y: number },
  startRect: PanelRect,
  opts: { origin?: PanelRect | null; originDocked?: boolean; originHome?: boolean } = {},
) {
  const state = useEditorStore.getState()
  if (state.workspaceLayoutLocks[state.workspacePreset].panels || state.pinnedPanels.includes(id)) return
  if (session) commitSession(false) // one gesture at a time
  session = {
    id,
    pointerId,
    mode,
    startPointer,
    startRect,
    origin: opts.origin ?? startRect,
    originDocked: opts.originDocked ?? false,
    originHome: opts.originHome ?? false,
    el: findWindowEl(id),
    chromeApplied: false,
    last: { x: startRect.x, y: startRect.y, w: startRect.w, h: startRect.h },
    dropTarget: null,
    dropTargetKey: '',
  }
  window.addEventListener('pointermove', onSessionMove)
  window.addEventListener('pointerup', onSessionEnd)
  window.addEventListener('pointercancel', onSessionEnd)
  window.addEventListener('keydown', onSessionKey, true)
}

/**
 * Hand-off entry point for the dock: float `id` under the pointer and continue
 * the current gesture as a window title-bar drag. Called when a tab drag
 * exceeds the pull threshold.
 */
function beginWindowDragImpl(
  id: string,
  e: { clientX: number; clientY: number; pointerId: number },
  hint?: WindowDragHint,
) {
  const def = PANEL_MAP[id]
  if (!def && !hint?.defaultFloat) return
  const store = useEditorStore.getState()
  if (store.workspaceLayoutLocks[store.workspacePreset].panels || store.pinnedPanels.includes(id)) return
  const existing = store.panels.floating[id]
  const hadExplicitDock = !!store.panels.dockSide[id]
  const hasHome = hint?.home ?? !!def?.home
  const wasHome = !existing && !hadExplicitDock && hasHome
  const vw = window.innerWidth
  const vh = window.innerHeight
  const w = existing?.w ?? hint?.defaultFloat?.w ?? def?.defaultFloat.w ?? 280
  const h = existing?.h ?? hint?.defaultFloat?.h ?? def?.defaultFloat.h ?? 360
  const x = clampNum(e.clientX - 12, -w + 80, Math.max(-w + 80, vw - 80))
  const y = clampNum(e.clientY - 8, 48, Math.max(48, vh - 60))
  if (existing) {
    store.movePanel(id, x, y)
    store.focusPanel(id)
  } else {
    store.floatPanel(id, { x, y, w, h })
  }
  const rect = useEditorStore.getState().panels.floating[id]
  if (!rect) return
  startSession(id, e.pointerId, 'move', { x: e.clientX, y: e.clientY }, rect, {
    origin: null,
    originDocked: !existing && !wasHome,
    originHome: wasHome,
  })
}

registerWindowDragStarter(beginWindowDragImpl)

// ---- components ----------------------------------------------------------------

const TITLEBAR_H = 28

interface FloatingWindowProps {
  id: string
}

const FloatingWindow = memo(function FloatingWindow({ id }: FloatingWindowProps) {
  const panelsLocked = useEditorStore(s => s.workspaceLayoutLocks[s.workspacePreset].panels)
  const pinned = useEditorStore(s => s.pinnedPanels.includes(id))
  const rect = useEditorStore(s => s.panels.floating[id])
  const def = PANEL_MAP[id]
  if (!rect || !def) return null
  const Icon = def.icon
  const Content = def.render

  const focus = () => useEditorStore.getState().focusPanel(id)

  const onTitlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panelsLocked || pinned || e.button !== 0) return
    if ((e.target as HTMLElement).closest('button')) return // chrome buttons handle themselves
    const r = useEditorStore.getState().panels.floating[id]
    if (!r) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    startSession(id, e.pointerId, 'move', { x: e.clientX, y: e.clientY }, r)
  }

  const startResize = (mode: DragMode) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (panelsLocked || pinned || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const r = useEditorStore.getState().panels.floating[id]
    if (!r) return
    e.currentTarget.setPointerCapture(e.pointerId)
    startSession(id, e.pointerId, mode, { x: e.clientX, y: e.clientY }, r)
  }

  return (
    <div
      data-floating-panel={id}
      data-pinned={pinned ? '1' : undefined}
      className={cn(
        'panel-window pointer-events-auto bg-panel border border-border rounded-md shadow-2xl',
        'animate-in fade-in zoom-in-95 duration-150',
        pinned && 'border-primary/50 ring-1 ring-primary/25'
      )}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.collapsed ? TITLEBAR_H : rect.h,
        zIndex: rect.z,
      }}
      onPointerDown={focus}
    >
      {/* title bar = drag handle; right-click exposes all window actions */}
      <PanelContextMenu id={id}>
        <div
          className={cn(
            'panel-window-titlebar h-7 flex items-center gap-1 px-1.5 border-b bg-panel/80 flex-shrink-0',
            (panelsLocked || pinned) && 'cursor-default',
          )}
          title={pinned
            ? `${def.label} — pinned in place; double-click to collapse · use the pin button or right-click to unpin`
            : panelsLocked
              ? `${def.label} — panel position locked; right-click for options`
              : `${def.label} — drag to move · pin to keep it in place · double-click to collapse · right-click for panel options`}
          onPointerDown={onTitlePointerDown}
          onDoubleClick={event => {
            if ((event.target as HTMLElement).closest('button')) return
            if (panelsLocked) return
            useEditorStore.getState().collapsePanel(id, !rect.collapsed)
          }}
        >
          <Icon size={11} className="text-primary shrink-0" />
          <span className="text-[11px] font-medium truncate flex-1 pl-0.5">{def.label}</span>
          <button
            type="button"
            onClick={event => { event.stopPropagation(); useEditorStore.getState().togglePanelPinned(id) }}
            onPointerDown={event => event.stopPropagation()}
            className={cn(
              'rounded p-0.5 shrink-0 transition-colors hover:bg-accent',
              pinned ? 'text-primary' : 'text-muted-foreground/60 hover:text-foreground',
            )}
            title={pinned ? 'Unpin window — allow dragging and resizing again' : 'Pin in place — lock this window where it is'}
            aria-label={pinned ? `Unpin ${def.label} window` : `Pin ${def.label} window in place`}
            aria-pressed={pinned}
          >
            {pinned ? <PinOff size={11} /> : <Pin size={11} />}
          </button>
        </div>
      </PanelContextMenu>

      {/* content (unmounted while collapsed — re-mounted expands) */}
      {!rect.collapsed && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <Content />
        </div>
      )}

      {/* eight-way resize handles — every floating panel behaves like a real
          window unless the layout is locked or the window is pinned */}
      {!rect.collapsed && !panelsLocked && !pinned && (
        <>
          <ResizeHandle edge="n" onPointerDown={startResize('resize-n')} />
          <ResizeHandle edge="ne" onPointerDown={startResize('resize-ne')} />
          <ResizeHandle edge="e" onPointerDown={startResize('resize-e')} />
          <ResizeHandle edge="se" onPointerDown={startResize('resize-se')} />
          <ResizeHandle edge="s" onPointerDown={startResize('resize-s')} />
          <ResizeHandle edge="sw" onPointerDown={startResize('resize-sw')} />
          <ResizeHandle edge="w" onPointerDown={startResize('resize-w')} />
          <ResizeHandle edge="nw" onPointerDown={startResize('resize-nw')} />
        </>
      )}
    </div>
  )
})


function ResizeHandle({ edge, onPointerDown }: {
  edge: ResizeEdge
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void
}) {
  const classes: Record<ResizeEdge, string> = {
    n: 'top-0 left-3 right-3 h-[5px] cursor-ns-resize',
    ne: 'top-0 right-0 w-3 h-3 cursor-nesw-resize',
    e: 'top-3 bottom-3 right-0 w-[5px] cursor-ew-resize',
    se: 'bottom-0 right-0 w-3 h-3 cursor-nwse-resize',
    s: 'bottom-0 left-3 right-3 h-[5px] cursor-ns-resize',
    sw: 'bottom-0 left-0 w-3 h-3 cursor-nesw-resize',
    w: 'top-3 bottom-3 left-0 w-[5px] cursor-ew-resize',
    nw: 'top-0 left-0 w-3 h-3 cursor-nwse-resize',
  }
  return (
    <div
      className={`absolute z-30 ${classes[edge]}`}
      style={{ touchAction: 'none' }}
      onPointerDown={onPointerDown}
      aria-hidden
    />
  )
}

export const FloatingPanels = memo(function FloatingPanels() {
  const floating = useEditorStore(s => s.panels.floating)
  const ids = Object.keys(floating)
  return (
    <div className="fixed inset-0 z-30 pointer-events-none" aria-label="Floating panel windows">
      {ids.map(id => <FloatingWindow key={id} id={id} />)}
      <DockStripIndicator />
    </div>
  )
})

/** translucent strip over a dock edge or the Paint ribbon while a window drag
 *  is parked in that target */
const DockStripIndicator = memo(function DockStripIndicator() {
  const [zone, setZone] = useState<
    { kind: 'home'; strip: DOMRect } |
    { kind: 'dock'; strip: DOMRect; side: DockSide } |
    null
  >(null)
  useEffect(() => {
    const onDropEvt = (e: Event) => {
      const d = (e as CustomEvent<DockDropDetail>).detail
      if (!d?.active || !d.strip) {
        setZone(null)
      } else if (d.home) {
        setZone({ kind: 'home', strip: d.strip })
      } else if (typeof d.side === 'string') {
        setZone({ kind: 'dock', strip: d.strip, side: d.side })
      } else {
        setZone(null)
      }
    }
    window.addEventListener(DOCK_DROP_EVENT, onDropEvt as EventListener)
    return () => window.removeEventListener(DOCK_DROP_EVENT, onDropEvt as EventListener)
  }, [])
  if (!zone) return null
  return (
    <div
      className="absolute z-40 pointer-events-none"
      style={{
        left: zone.strip.left, top: zone.strip.top, width: zone.strip.width, height: zone.strip.height,
        boxShadow: 'inset 0 0 0 2px color-mix(in oklab, var(--primary) 70%, transparent)',
        background: 'color-mix(in oklab, var(--primary) 10%, transparent)',
      }}
      aria-hidden
    >
      <div
        className={
          zone.kind === 'dock' && zone.side === 'top'
            ? 'absolute left-3 top-1/2 -translate-y-1/2 whitespace-nowrap px-2 py-1 rounded bg-primary/20 border border-primary/60 text-primary text-[11px] font-medium shadow-lg'
            : 'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap px-2 py-1 rounded bg-primary/20 border border-primary/60 text-primary text-[11px] font-medium shadow-lg'
        }
      >
        {zone.kind === 'home'
          ? 'Return to ribbon'
          : 'Dock ' + zone.side.replaceAll('-', ' ')}
      </div>
    </div>
  )
})

/** dev/test helper — is a window drag session active? */
export function isWindowDragActive(): boolean {
  return session !== null
}
