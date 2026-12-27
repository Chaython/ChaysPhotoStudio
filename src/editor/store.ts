'use client'
// Zustand store — UI state + lightweight mirrors of engine state
import { create } from 'zustand'
import type { DialogInstance, DialogType, ToolId, PsAction, ChannelView, ChannelTarget, ToolbarSection, ToolbarLayout } from './types'
import { TOOL_DEFS, TOOL_MAP } from './constants/tools'
import { DOCKABLE_PANEL_IDS, isDockablePanelId } from './constants/panel-ids'
import { TOOL_CLUSTERS, TOOL_CLUSTER_MAP, isToolClusterPanelId, toolClusterIdFromPanelId } from './constants/tool-clusters'
import { engine } from './engine/engine'
import { layerPdfSourcePageNumber } from './formats/pdf-page-groups'

export interface LayerMeta {
  id: string
  name: string
  kind: string
  visible: boolean
  opacity: number
  blendMode: string
  locked: boolean
  clipped: boolean
  /** Optional artboard this layer belongs to; undefined = appears in all artboards. */
  artboardId?: string
  /** Sanitized one-based page number in the original PDF, when available. */
  pdfSourcePageNumber?: number
  /** True when the layer carries PDF provenance, even without a valid page. */
  hasPdfSource?: boolean
  hasMask: boolean
  maskEnabled: boolean
  hasVectorMask: boolean
  vectorMaskEnabled: boolean
  smartFilterCount: number
  adjustmentType: string | null
  hasBlendIf: boolean
  hasFx: boolean
  /** Original Photoshop folder path; grouping remains read-only. */
  psdGroupPath?: string[]
  /** 'detect' = lifted from an AI-detected object box */
  origin: string | null
  thumbV: number
}

export interface DocMeta { id: string; name: string; width: number; height: number; dirty: boolean }

export interface ToastMsg { id: number; msg: string; type: 'info' | 'success' | 'error'; time: number }

/** geometry of a floating panel window (viewport coords, px) */
export interface PanelRect {
  x: number
  y: number
  w: number
  h: number
  z: number
  collapsed: boolean
}

/** Inspector grouping is part of the panel layout, not an unexportable UI preference. */
export const PHOTOSHOP_INSPECTOR_UPPER_TABS = ['color', 'adjustments', 'properties', 'navigator', 'histogram'] as const
export const PHOTOSHOP_INSPECTOR_LOWER_TABS = ['layers', 'channels', 'paths', 'history', 'actions'] as const
/** Illustrator Essentials-inspired stacks: Properties is the first-stop control
 *  surface, with color/navigation nearby and object structure/history below. */
export const ILLUSTRATOR_INSPECTOR_UPPER_TABS = ['properties', 'color', 'navigator', 'tool-presets'] as const
export const ILLUSTRATOR_INSPECTOR_LOWER_TABS = ['layers', 'paths', 'history', 'actions', 'layer-comps'] as const
/** GIMP single-window-inspired: brush/pattern docks on top, the Layers/
 *  Channels/Paths/Undo dock below. */
export const GIMP_INSPECTOR_UPPER_TABS = ['color', 'tool-presets', 'patterns', 'clone-source'] as const
export const GIMP_INSPECTOR_LOWER_TABS = ['layers', 'channels', 'paths', 'history'] as const
/** Fireworks Expanded Mode: Optimize/History/Align on top, Pages/States/Layers
 *  below; the Properties inspector docks as a bottom strip instead. */
export const FIREWORKS_INSPECTOR_UPPER_TABS = ['optimize', 'history', 'align'] as const
export const FIREWORKS_INSPECTOR_LOWER_TABS = ['pages', 'states', 'layers'] as const

/** Default inspector tab groups for a workspace template. */
export function inspectorTemplateTabs(preset: WorkspacePreset): { upperTabs: string[]; lowerTabs: string[] } {
  switch (preset) {
    case 'illustrator':
      return { upperTabs: [...ILLUSTRATOR_INSPECTOR_UPPER_TABS], lowerTabs: [...ILLUSTRATOR_INSPECTOR_LOWER_TABS] }
    case 'gimp':
      return { upperTabs: [...GIMP_INSPECTOR_UPPER_TABS], lowerTabs: [...GIMP_INSPECTOR_LOWER_TABS] }
    case 'fireworks':
      return { upperTabs: [...FIREWORKS_INSPECTOR_UPPER_TABS], lowerTabs: [...FIREWORKS_INSPECTOR_LOWER_TABS] }
    default:
      return { upperTabs: [...PHOTOSHOP_INSPECTOR_UPPER_TABS], lowerTabs: [...PHOTOSHOP_INSPECTOR_LOWER_TABS] }
  }
}

export interface PhotoshopInspectorLayout {
  upperTab: string
  lowerTab: string
  upperTabs: string[]
  lowerTabs: string[]
  /** Optional second vertical inspector column, kept in the panel layout. */
  sideTabs: string[]
  sideTab: string
  /** Optional lower group within the secondary inspector column. */
  sideLowerTabs: string[]
  sideLowerTab: string
  sideSplit: boolean
  sideUpperPercent: number
  sideOpen: boolean
  sideWidth: number
  upperPercent: number
  collapsed: boolean
}
function defaultInspector(preset: WorkspacePreset = 'photoshop'): PhotoshopInspectorLayout {
  const { upperTabs, lowerTabs } = inspectorTemplateTabs(preset)
  return {
    upperTab: upperTabs[0] ?? 'color', lowerTab: lowerTabs[0] ?? 'layers',
    upperTabs, lowerTabs,
    sideTabs: [], sideTab: '', sideLowerTabs: [], sideLowerTab: '',
    sideSplit: false, sideUpperPercent: 50, sideOpen: false, sideWidth: 280,
    upperPercent: 40, collapsed: false,
  }
}

/** The two tab groups are user layouts: no tabs may be duplicated or lost.
 * Legacy layouts with only upperTab/lowerTab gain the original tab ordering.
 * `preset` selects the template tabs that must stay present; `null` validates
 * structurally without forcing any template's tabs (portable saved layouts). */
function normalizePhotoshopInspector(input: unknown, preset: WorkspacePreset | null = 'photoshop'): PhotoshopInspectorLayout {
  const fallback = defaultInspector(preset ?? 'photoshop')
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fallback
  const data = input as Partial<PhotoshopInspectorLayout>
  const allowed = new Set<string>(DOCKABLE_PANEL_IDS)
  const seen = new Set<string>()
  const clean = (candidate: unknown): string[] => {
    if (!Array.isArray(candidate)) return []
    const result: string[] = []
    for (const id of candidate.slice(0, 64)) {
      if (typeof id !== 'string' || !allowed.has(id) || seen.has(id)) continue
      result.push(id)
      seen.add(id)
    }
    return result
  }
  // Read the secondary column first: tabs intentionally moved there must not
  // get reintroduced into the original Photoshop template stacks on load.
  const sideTabs = clean(data.sideTabs ?? fallback.sideTabs)
  const sideLowerTabs = clean(data.sideLowerTabs ?? fallback.sideLowerTabs)
  const upperTabs = clean(data.upperTabs ?? fallback.upperTabs)
  const lowerTabs = clean(data.lowerTabs ?? fallback.lowerTabs)
  if (preset) {
    const template = inspectorTemplateTabs(preset)
    for (const id of template.upperTabs) if (!seen.has(id)) { upperTabs.push(id); seen.add(id) }
    for (const id of template.lowerTabs) if (!seen.has(id)) { lowerTabs.push(id); seen.add(id) }
  }
  // Keep both primary stacks navigable even for malformed imported layouts.
  if (!upperTabs.length) {
    const id = lowerTabs.length > 1 ? lowerTabs.shift() : sideTabs.shift()
    if (id) upperTabs.push(id)
  }
  if (!lowerTabs.length) {
    const id = upperTabs.length > 1 ? upperTabs.pop() : sideTabs.shift()
    if (id) lowerTabs.push(id)
  }
  return {
    upperTabs, lowerTabs, sideTabs, sideLowerTabs,
    sideTab: typeof data.sideTab === 'string' && sideTabs.includes(data.sideTab)
      ? data.sideTab : sideTabs[0] ?? '',
    sideLowerTab: typeof data.sideLowerTab === 'string' && sideLowerTabs.includes(data.sideLowerTab)
      ? data.sideLowerTab : sideLowerTabs[0] ?? '',
    // Imported layouts must never strand a lower-group tab behind a closed split.
    sideSplit: data.sideSplit === true || sideLowerTabs.length > 0,
    sideUpperPercent: typeof data.sideUpperPercent === 'number' && Number.isFinite(data.sideUpperPercent)
      ? clampNum(Math.round(data.sideUpperPercent), 22, 70) : fallback.sideUpperPercent,
    sideOpen: data.sideOpen === true,
    sideWidth: typeof data.sideWidth === 'number' && Number.isFinite(data.sideWidth)
      ? clampNum(Math.round(data.sideWidth), 220, 420) : fallback.sideWidth,
    upperTab: typeof data.upperTab === 'string' && upperTabs.includes(data.upperTab)
      ? data.upperTab : upperTabs[0] ?? fallback.upperTab,
    lowerTab: typeof data.lowerTab === 'string' && lowerTabs.includes(data.lowerTab)
      ? data.lowerTab : lowerTabs[0] ?? fallback.lowerTab,
    upperPercent: typeof data.upperPercent === 'number' && Number.isFinite(data.upperPercent)
      ? clampNum(Math.round(data.upperPercent), 22, 70) : fallback.upperPercent,
    collapsed: data.collapsed === true,
  }
}

/** Dock actions and Window-menu navigation must update the same tab selections
 * that the inspector persists, even after a tab was moved between stacks.
 * Only inspector workspaces track tab membership; classic leaves it untouched. */
function withPhotoshopInspectorTab(current: PhotoshopInspectorLayout, tab: string, preset: WorkspacePreset): PhotoshopInspectorLayout {
  if (!isInspectorPreset(preset) || !isDockablePanelId(tab)) return current
  if (current.upperTabs.includes(tab)) return { ...current, upperTab: tab, collapsed: false }
  if (current.lowerTabs.includes(tab)) return { ...current, lowerTab: tab, collapsed: false }
  // If the user explicitly hid column two, Window → Show Panel should reveal
  // its tabs in the folded lower stack rather than reopening that column.
  if (current.sideTabs.includes(tab)) return { ...current, sideTab: tab, collapsed: false }
  if (current.sideLowerTabs.includes(tab)) return { ...current, sideLowerTab: tab, collapsed: false }
  // Window → Show Panel, Add Panel and Dock Right can bring any registered
  // panel into the inspector. Persist the new tab in the lower stack; otherwise
  // it disappears when the user selects a different panel or reloads.
  return normalizePhotoshopInspector({
    ...current, lowerTabs: [...current.lowerTabs, tab], lowerTab: tab, collapsed: false,
  }, preset)
}

// ---- floating panel layout persistence ---------------------------------------
const PANEL_LAYOUT_KEY = 'zphoto-panel-layout'
const WORKSPACE_PRESET_KEY = 'zphoto-workspace-preset'
const WORKSPACE_LAYOUTS_KEY = 'zphoto-workspace-layouts-v1'
const SAVED_LAYOUTS_KEY = 'zphoto-saved-layouts-v1'
const WORKSPACE_LOCKS_KEY = 'zphoto-workspace-layout-locks-v1'
export type WorkspaceLayoutLockKind = 'tools' | 'panels'
export type WorkspaceLayoutLocks = Record<WorkspacePreset, Record<WorkspaceLayoutLockKind, boolean>>
function readWorkspaceLocks(): WorkspaceLayoutLocks {
  const defaults = {} as WorkspaceLayoutLocks
  for (const preset of WORKSPACE_PRESETS) defaults[preset] = { tools: false, panels: false }
  try {
    const saved = JSON.parse(localStorage.getItem(WORKSPACE_LOCKS_KEY) || '{}')
    for (const preset of WORKSPACE_PRESETS) {
      for (const kind of ['tools', 'panels'] as const) defaults[preset][kind] = saved?.[preset]?.[kind] === true
    }
  } catch { /* old clients/private browsing start with unlocked layouts */ }
  return defaults
}
function persistWorkspaceLocks(locks: WorkspaceLayoutLocks) {
  try { localStorage.setItem(WORKSPACE_LOCKS_KEY, JSON.stringify(locks)) }
  catch { throw Error('Cannot save workspace lock settings. Check browser storage permissions.') }
}

// ---- pinned floating windows -------------------------------------------------
// A pinned window stays exactly where it was placed: title-bar drags, resize
// handles and drop-to-dock gestures are ignored until it is unpinned. Pins are
// per window id and persist across sessions and workspace switches.
const PINNED_PANELS_KEY = 'zphoto-pinned-panels-v1'
function readPinnedPanels(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(PINNED_PANELS_KEY) || '[]')
    return Array.isArray(saved) ? [...new Set(saved.filter((id): id is string => typeof id === 'string' && id.length > 0))] : []
  } catch { return [] }
}
function persistPinnedPanels(ids: string[]) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(PINNED_PANELS_KEY, JSON.stringify(ids)) }
  catch { /* Storage can be disabled (private browsing); pins stay in-session only. */ }
}
const LEGACY_CLASSIC_BACKUP_KEY = 'zphoto-classic-layout-backup'

/** Workspace templates: Classic plus application-inspired arrangements. */
export type WorkspacePreset = 'classic' | 'photoshop' | 'illustrator' | 'gimp' | 'fireworks' | 'paint'
export const WORKSPACE_PRESETS: readonly WorkspacePreset[] = ['classic', 'photoshop', 'illustrator', 'gimp', 'fireworks', 'paint']
export const WORKSPACE_PRESET_LABELS: Record<WorkspacePreset, string> = {
  classic: 'Classic / custom',
  photoshop: 'Photoshop-style',
  illustrator: 'Illustrator-style',
  gimp: 'GIMP-style',
  fireworks: 'Fireworks-style',
  paint: 'MS Paint-style',
}
/** Workspaces built on the stacked inspector dock (single-column toolbox,
 *  stacked panel groups on the right). Classic keeps the tabbed dock. */
export const INSPECTOR_PRESETS: readonly WorkspacePreset[] = ['photoshop', 'illustrator', 'gimp', 'fireworks']
export const isInspectorPreset = (preset: WorkspacePreset): boolean =>
  (INSPECTOR_PRESETS as readonly string[]).includes(preset)
/** Header shown above the inspector stacks for each template. */
export const INSPECTOR_HEADER_LABELS: Record<WorkspacePreset, string> = {
  classic: 'Panels',
  photoshop: 'Essentials',
  illustrator: 'Illustrator',
  gimp: 'GIMP',
  fireworks: 'Fireworks',
  paint: 'Paint',
}

function loadWorkspacePreset(): WorkspacePreset {
  if (typeof window === 'undefined') return 'classic'
  try {
    const saved = localStorage.getItem(WORKSPACE_PRESET_KEY)
    return (WORKSPACE_PRESETS as readonly string[]).includes(saved ?? '') ? saved as WorkspacePreset : 'classic'
  } catch { return 'classic' }
}
export const DOCK_WIDTH_DEFAULT = 264
export const DOCK_WIDTH_MIN = 220
export const DOCK_WIDTH_MAX = 460
/** height of the horizontal top-dock strip (below the tool options bar) */
export const TOP_HEIGHT_DEFAULT = 232
export const TOP_HEIGHT_MIN = 44
export const TOP_HEIGHT_MAX = 480
export type DockSide = 'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
export const HORIZONTAL_DOCKS: readonly DockSide[] = ['top-left', 'top', 'top-right', 'bottom-left', 'bottom', 'bottom-right']
export const NATIVE_PANEL_IDS = ['tools', 'tool-options', 'documents'] as const
export type NativePanelId = typeof NATIVE_PANEL_IDS[number]
export const isNativePanelId = (id: string): id is NativePanelId =>
  (NATIVE_PANEL_IDS as readonly string[]).includes(id)

const clampNum = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** Keep user-defined dock sizes when migrating layouts from earlier releases. */
export function restoreDockHeightOverrides(saved: {
  dockHeights?: Record<string, number> | null
  topHeight?: number
  bottomHeight?: number
}): Partial<Record<DockSide, number>> {
  const result: Partial<Record<DockSide, number>> = {}
  if (saved.dockHeights && typeof saved.dockHeights === 'object' && !Array.isArray(saved.dockHeights)) {
    for (const [side, value] of Object.entries(saved.dockHeights)) {
      if (HORIZONTAL_DOCKS.includes(side as DockSide) && typeof value === 'number' && Number.isFinite(value))
        result[side as DockSide] = clampNum(Math.round(value), TOP_HEIGHT_MIN, TOP_HEIGHT_MAX)
    }
    return result
  }
  // Only interpret legacy slots when the new map is ABSENT, not when the
  // user explicitly reset a strip to automatic sizing (dockHeights: {}).
  if (typeof saved.topHeight === 'number' && Number.isFinite(saved.topHeight) &&
      saved.topHeight !== TOP_HEIGHT_DEFAULT)
    result.top = clampNum(Math.round(saved.topHeight), TOP_HEIGHT_MIN, TOP_HEIGHT_MAX)
  if (typeof saved.bottomHeight === 'number' && Number.isFinite(saved.bottomHeight) &&
      saved.bottomHeight !== 192)
    result.bottom = clampNum(Math.round(saved.bottomHeight), TOP_HEIGHT_MIN, TOP_HEIGHT_MAX)
  return result
}

export function restoreManualDockWidth(saved: number | undefined, manual: boolean | undefined, right = false): boolean {
  if (typeof manual === 'boolean') return manual
  if (typeof saved !== 'number' || !Number.isFinite(saved)) return false
  // 318px was the Photoshop workspace default, not necessarily a user resize.
  return saved !== DOCK_WIDTH_DEFAULT && !(right && saved === 318)
}


function loadPanelLayout(rawOverride: string | null = null, preset: WorkspacePreset | null = null): {
  floating: Record<string, PanelRect>
  zTop: number
  dockWidth: number
  leftWidth: number
  leftWidthManual: boolean
  dockWidthManual: boolean
  leftOpen: boolean
  leftTab: string
  rightTab: string
  colorPanelOpen: boolean
  photoshopInspector: PhotoshopInspectorLayout
  dockSide: Record<string, DockSide>
  topOrder: string[]
  topHeight: number
  bottomHeight: number
  dockHeights: Partial<Record<DockSide, number>>
} | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = rawOverride ?? localStorage.getItem(PANEL_LAYOUT_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as {
      floating?: Record<string, Partial<PanelRect>>
      zTop?: number
      dockWidth?: number
      leftWidth?: number
      leftWidthManual?: boolean
      dockWidthManual?: boolean
      leftOpen?: boolean
      leftTab?: string
      rightTab?: string
      colorPanelOpen?: boolean
      photoshopInspector?: Partial<PhotoshopInspectorLayout>
      dockSide?: Record<string, string>
      topOrder?: unknown
      topHeight?: number
      bottomHeight?: number
      dockHeights?: Record<string, number>
    }
    const vw = window.innerWidth
    const vh = window.innerHeight
    const floating: Record<string, PanelRect> = {}
    for (const [id, r] of Object.entries(data.floating ?? {})) {
      if (!r || typeof r.x !== 'number' || typeof r.y !== 'number') continue
      const w = clampNum(Math.round(r.w ?? 280), 180, Math.max(180, vw))
      const h = clampNum(Math.round(r.h ?? 360), 120, Math.max(120, vh))
      floating[id] = {
        x: clampNum(Math.round(r.x), -w + 80, Math.max(-w + 80, vw - 80)),
        y: clampNum(Math.round(r.y), 48, Math.max(48, vh - 60)),
        w,
        h,
        z: typeof r.z === 'number' ? r.z : 1,
        collapsed: !!r.collapsed,
      }
    }
    const dockSide: Record<string, DockSide> = {}
    for (const [id, side] of Object.entries(data.dockSide ?? {})) {
      if (side === 'left' || side === 'right' || HORIZONTAL_DOCKS.includes(side as DockSide)) dockSide[id] = side as DockSide
    }
    const topOrder = Array.isArray(data.topOrder)
      ? data.topOrder.filter((id): id is string => typeof id === 'string').slice(0, 32)
      : []
    const dockHeights = restoreDockHeightOverrides(data)
    const rightTabRaw = typeof data.rightTab === 'string' ? data.rightTab : 'layers'
    return {
      rightTab: rightTabRaw,
      colorPanelOpen: data.colorPanelOpen !== false,
      photoshopInspector: normalizePhotoshopInspector(data.photoshopInspector ?? (() => {
        // Compatibility with split preference from the original Essentials dock.
        try { return { upperPercent: Number(localStorage.getItem('zphoto-photoshop-inspector-split')) || 40 } }
        catch { return {} }
      })(), preset),
      floating,
      zTop: typeof data.zTop === 'number' ? data.zTop : Object.values(floating).reduce((m, r) => Math.max(m, r.z), 0),
      dockWidth: clampNum(Math.round(data.dockWidth ?? DOCK_WIDTH_DEFAULT), DOCK_WIDTH_MIN, DOCK_WIDTH_MAX),
      leftWidth: clampNum(Math.round(data.leftWidth ?? DOCK_WIDTH_DEFAULT), DOCK_WIDTH_MIN, DOCK_WIDTH_MAX),
      leftWidthManual: restoreManualDockWidth(data.leftWidth, data.leftWidthManual),
      dockWidthManual: restoreManualDockWidth(data.dockWidth, data.dockWidthManual, true),
      leftOpen: !!data.leftOpen,
      leftTab: typeof data.leftTab === 'string' ? data.leftTab : '',
      dockSide,
      topOrder: topOrder.filter(id => dockSide[id] === 'top'),
      topHeight: clampNum(Math.round(data.topHeight ?? TOP_HEIGHT_DEFAULT), TOP_HEIGHT_MIN, TOP_HEIGHT_MAX),
      bottomHeight: clampNum(Math.round(data.bottomHeight ?? 192), TOP_HEIGHT_MIN, TOP_HEIGHT_MAX),
      dockHeights,
    }
  } catch {
    return null
  }
}

function persistPanelLayout(panels: EditorStore['panels']) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify({
      floating: panels.floating,
      zTop: panels.zTop,
      dockWidth: panels.dockWidth,
      leftWidth: panels.leftWidth,
      leftWidthManual: panels.leftWidthManual,
      dockWidthManual: panels.dockWidthManual,
      leftOpen: panels.leftOpen,
      leftTab: panels.leftTab,
      rightTab: panels.rightTab,
      colorPanelOpen: panels.colorPanelOpen,
      photoshopInspector: panels.photoshopInspector,
      dockSide: panels.dockSide,
      topOrder: panels.topOrder,
      topHeight: panels.topHeight,
      bottomHeight: panels.bottomHeight,
      dockHeights: panels.dockHeights,
    }))
  } catch {
    /* noop */
  }
}

const defaultOptions = () => {
  const out: Record<string, Record<string, any>> = {}
  for (const t of TOOL_DEFS) out[t.id] = { ...t.defaults }
  return out
}

// ---- customizable shortcuts + toolbar layout persistence (TASK 17) ------------
const SHORTCUTS_KEY = 'zphoto-shortcuts'
const SHORTCUT_PROFILES_KEY = 'zphoto-shortcut-profiles-v1'
const PERSONAL_SHORTCUT_BACKUP_KEY = 'zphoto-personal-shortcuts-backup-v1'
const TOOLBAR_KEY = 'zphoto-toolbar'

function loadShortcutOverrides(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = JSON.parse(localStorage.getItem(SHORTCUTS_KEY) || '{}')
    if (!raw || typeof raw !== 'object') return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string' && v) out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

function persistShortcutOverrides(overrides: Record<string, string>) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(SHORTCUTS_KEY, JSON.stringify(overrides)) } catch { /* noop */ }
}

type WorkspaceShortcutProfiles = Partial<Record<WorkspacePreset, Record<string, string>>>
function loadShortcutProfiles(): WorkspaceShortcutProfiles {
  try {
    const raw = JSON.parse(localStorage.getItem(SHORTCUT_PROFILES_KEY) || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const profiles: WorkspaceShortcutProfiles = {}
    for (const preset of WORKSPACE_PRESETS) {
      const candidate = raw[preset]
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue
      const clean: Record<string, string> = {}
      for (const [key, value] of Object.entries(candidate)) {
        if (typeof value === 'string' && value.length <= 80) clean[key] = value
      }
      profiles[preset] = clean
    }
    return profiles
  } catch { return {} }
}
function persistShortcutProfiles(profiles: WorkspaceShortcutProfiles) {
  try { localStorage.setItem(SHORTCUT_PROFILES_KEY, JSON.stringify(profiles)) }
  catch { throw Error('Unable to save workspace shortcut profiles. Check browser storage permissions.') }
}

/** Familiar application key assignments. Unlisted commands keep the editor's
 *  shared command defaults; users can customize each workspace independently. */
export function defaultWorkspaceShortcutProfile(preset: WorkspacePreset): Record<string, string> {
  const tools: Record<string, Record<string, string>> = {
    // Photoshop-style single-key tool families (repeated presses cycle
    // between tools that share the application's flyout shortcut).
    photoshop: {
      undo: 'ctrl+z', redo: 'ctrl+shift+z',
      deselect: 'ctrl+d', reselect: 'ctrl+shift+d', invertSelection: 'ctrl+shift+i',
      duplicateLayer: 'ctrl+j', mergeDown: 'ctrl+e',
      'tool:move': 'v',
      'tool:marquee-rect': 'm', 'tool:marquee-ellipse': 'm',
      'tool:marquee-row': 'm', 'tool:marquee-column': 'm',
      'tool:lasso': 'l', 'tool:polygon-lasso': 'l', 'tool:magnetic-lasso': 'l',
      'tool:selection-brush': 'l', 'tool:quick-mask': 'q',
      'tool:object-select': 'w', 'tool:quick-select': 'w', 'tool:magic-wand': 'w',
      'tool:crop': 'c', 'tool:perspective-crop': 'c',
      'tool:eyedropper': 'i', 'tool:color-sampler': 'i',
      'tool:remove': 'j', 'tool:spot-healing': 'j', 'tool:healing-brush': 'j', 'tool:patch': 'j', 'tool:red-eye': 'j',
      'tool:brush': 'b', 'tool:pencil': 'b', 'tool:mixer-brush': 'b', 'tool:color-replacement': 'b',
      'tool:clone-stamp': 's', 'tool:pattern-stamp': 's',
      'tool:history-brush': 'y', 'tool:art-history-brush': 'y',
      'tool:eraser': 'e', 'tool:background-eraser': 'e', 'tool:magic-eraser': 'e',
      'tool:gradient': 'g', 'tool:paint-bucket': 'g',
      'tool:dodge': 'o', 'tool:burn': 'o', 'tool:sponge': 'o',
      'tool:pen': 'p', 'tool:pen-freeform': 'p', 'tool:pen-curvature': 'p',
      'tool:text': 't', 'tool:type-mask-horizontal': 't', 'tool:type-mask-vertical': 't',
      'tool:path-select': 'a', 'tool:direct-select': 'a',
      'tool:shape': 'u', 'tool:hand': 'h', 'tool:zoom': 'z', 'tool:rotate-view': 'r', 'tool:frame': 'k',
    },
    illustrator: {
      // Illustrator uses its own Select-menu conventions for vector work.
      undo: 'ctrl+z', redo: 'ctrl+shift+z',
      deselect: 'ctrl+shift+a', invertSelection: 'ctrl+shift+i',
      'tool:move': 'v',
      'tool:path-select': 'a', 'tool:direct-select': 'a',
      'tool:pen': 'p', 'tool:pen-freeform': 'p', 'tool:pen-curvature': 'p',
      'tool:text': 't', 'tool:shape': 'm',
      'tool:brush': 'b', 'tool:pencil': 'n',
      'tool:eyedropper': 'i', 'tool:color-sampler': 'i',
      'tool:hand': 'h', 'tool:zoom': 'z',
      'tool:gradient': 'g',
    },
    gimp: {
      // GIMP 3.0 default keybindings (matching standard GIMP shortcuts)
      // Edit menu
      undo: 'ctrl+z', redo: 'ctrl+y', redoAlt: 'ctrl+shift+z',
      cut: 'ctrl+x', copy: 'ctrl+c', paste: 'ctrl+v', pasteInPlace: 'ctrl+shift+v', clearSelection: 'backspace', fillWithFg: 'ctrl+,', fillWithBg: 'ctrl+.',
      // Select menu
      all: 'ctrl+a', none: 'ctrl+shift+a', invert: 'ctrl+i', float: 'ctrl+shift+l', byColor: 'shift+o', sharpen: 'shift+s', shrink: 'ctrl+shift+s', grow: 'ctrl+g', border: 'ctrl+b', feather: 'shift+f', toPath: 'shift+p',
      // Layer menu
      newLayer: 'ctrl+shift+n', duplicateLayer: 'ctrl+shift+d', deleteLayer: 'delete', mergeDown: 'ctrl+m', mergeVisible: 'ctrl+shift+m', flatten: 'ctrl+shift+f', layerToImageSize: 'ctrl+shift+i', scaleLayer: 'ctrl+alt+t', layerBoundarySize: 'ctrl+shift+b', transparency: 'ctrl+shift+o', addAlpha: 'ctrl+shift+a', mask: 'ctrl+shift+m', transform: 'ctrl+t', transformAgain: 'ctrl+shift+t', transformAgainDuplicate: 'ctrl+alt+shift+t',
      // View menu
      zoomIn: 'ctrl++', zoomOut: 'ctrl+-', zoomFit: 'ctrl+0', zoom100: 'ctrl+1', showGrid: 'ctrl+shift+g', snapToGrid: 'ctrl+shift+;', showGuides: 'ctrl+;', snapToGuides: 'ctrl+shift+;', fullscreen: 'f11',
      // Image menu
      cropToSelection: 'ctrl+shift+x', canvasSize: 'ctrl+alt+c', printSize: 'ctrl+alt+p',
      // Colors menu
      levels: 'ctrl+l', curves: 'ctrl+shift+m', hueSaturation: 'ctrl+u', colorBalance: 'ctrl+b', brightnessContrast: 'ctrl+shift+b', desaturate: 'ctrl+shift+d', posterize: 'ctrl+shift+p', threshold: 'ctrl+alt+shift+t',
      // Filters menu
      blur: 'shift+u', enhance: 'shift+e', noise: 'shift+n', edgeDetect: 'ctrl+shift+e', generic: 'ctrl+f', repeatLast: 'ctrl+f',
      // Tools - selection
      'tool:move': 'm',
      'tool:marquee-rect': 'r', 'tool:marquee-ellipse': 'e', 'tool:marquee-row': 'ctrl+r', 'tool:marquee-column': 'ctrl+e',
      'tool:lasso': 'f', 'tool:polygon-lasso': 'ctrl+f', 'tool:magnetic-lasso': 'shift+f', 'tool:selection-brush': 'shift+b', 'tool:quick-mask': 'q',
      'tool:object-select': 'o', 'tool:quick-select': 'shift+o', 'tool:magic-wand': 'z',
      'tool:scissors-select': 'i', 'tool:foreground-select': 'ctrl+i',
      // Tools - transform (GIMP uses Shift+letter)
      'tool:alignment': 'q', 'tool:rotate': 'shift+r', 'tool:scale': 'shift+t', 'tool:shear': 'shift+s', 'tool:perspective': 'shift+p', 'tool:unified-transform': 'shift+t', 'tool:handle-transform': 'shift+l', 'tool:flip': 'shift+f', 'tool:cage-transform': 'shift+c', 'tool:warp-transform': 'shift+w',
      // Tools - color
      'tool:eyedropper': 'o', 'tool:color-sampler': 'ctrl+o',
      // Tools - measure
      'tool:measure': 'k', 'tool:zoom': 'z',
      // Tools - crop
      'tool:crop': 'shift+c', 'tool:perspective-crop': 'ctrl+shift+c',
      // Tools - text
      'tool:text': 't',
      // Tools - paint
      'tool:brush': 'p', 'tool:pencil': 'n', 'tool:mixer-brush': 'shift+p', 'tool:color-replacement': 'ctrl+p', 'tool:airbrush': 'a', 'tool:ink': 'k', 'tool:mypaint-brush': 'ctrl+n',
      // Tools - erasers
      'tool:eraser': 'shift+e', 'tool:background-eraser': 'ctrl+shift+e', 'tool:magic-eraser': 'alt+shift+e',
      // Tools - retouch
      'tool:clone-stamp': 'c', 'tool:pattern-stamp': 'ctrl+c', 'tool:healing-brush': 'h', 'tool:spot-healing': 'shift+h', 'tool:remove': 'ctrl+h', 'tool:patch': 'ctrl+shift+h', 'tool:content-aware-move': 'ctrl+alt+h', 'tool:red-eye': 'shift+r',
      'tool:blur': 'shift+u', 'tool:sharpen': 'ctrl+shift+u', 'tool:smudge': 's', 'tool:dodge': 'shift+d', 'tool:burn': 'ctrl+shift+d', 'tool:sponge': 'ctrl+d',
      // Tools - fill
      'tool:gradient': 'l', 'tool:paint-bucket': 'shift+b',
      // Tools - vector
      'tool:pen': 'b', 'tool:pen-freeform': 'ctrl+b', 'tool:pen-curvature': 'shift+b', 'tool:path-select': 'ctrl+b', 'tool:direct-select': 'alt+b',
      'tool:shape': 'shift+u',
      // Tools - navigation
      'tool:hand': 'h', 'tool:rotate-view': 'shift+z',
      // Web tools
      'tool:slice': 'k', 'tool:slice-select': 'ctrl+k', 'tool:hotspot': 'shift+k', 'tool:frame': 'ctrl+k',
      'tool:artboard': 'shift+a', 'tool:count': 'ctrl+k',
    },
    fireworks: {
      undo: 'ctrl+z', redo: 'ctrl+y',
      deselect: 'ctrl+d',
      invertSelection: 'ctrl+shift+i', duplicateLayer: 'ctrl+shift+d',
      'tool:move': 'v', 'tool:path-select': 'a', 'tool:direct-select': 'a',
      'tool:crop': 'c', 'tool:frame': 'k', 'tool:slice': 'k', 'tool:slice-select': 'k', 'tool:hotspot': 'k', 'tool:quick-mask': 'q',
      'tool:text': 't', 'tool:pen': 'p', 'tool:pen-freeform': 'p',
      'tool:shape': 'u', 'tool:brush': 'b', 'tool:pencil': 'n',
      'tool:eyedropper': 'i', 'tool:color-sampler': 'i',
      'tool:zoom': 'z', 'tool:hand': 'h', 'tool:rotate-view': 'r',
    },
    classic: {},
  }
  // Tool activation accepts plain letters and Shift+letter; commands use
  // the full canonical Ctrl/Alt/Shift combo format from shortcuts.ts.
  return Object.fromEntries(Object.entries(tools[preset] ?? {}).filter(([key, combo]) =>
    key.startsWith('tool:')
      ? /^(?:[a-z]|shift\+[a-z])$/.test(combo)
      : /^[a-z0-9]+(?:\+[a-z0-9]+)*$/.test(combo)
  ))
}

/** Merge newly added factory bindings into a saved profile without
 * overwriting any binding the user has already customized. */
function loadActiveWorkspaceShortcutOverrides(): Record<string, string> {
  const preset = loadWorkspacePreset()
  return { ...defaultWorkspaceShortcutProfile(preset), ...loadShortcutOverrides() }
}

function loadPersonalShortcutBackup(): Record<string, string> | null {
  try {
    const raw = JSON.parse(localStorage.getItem(PERSONAL_SHORTCUT_BACKUP_KEY) || 'null')
    if (!raw || raw.version !== 1 || !raw.overrides || typeof raw.overrides !== 'object') return null
    return Object.fromEntries(Object.entries(raw.overrides).filter(([, value]) => typeof value === 'string')) as Record<string, string>
  } catch { return null }
}
function savePersonalShortcutBackup(overrides: Record<string, string>) {
  try {
    // First snapshot wins: subsequent workspace changes cannot replace the
    // user's original custom bindings with an application template.
    if (!localStorage.getItem(PERSONAL_SHORTCUT_BACKUP_KEY)) {
      localStorage.setItem(PERSONAL_SHORTCUT_BACKUP_KEY, JSON.stringify({
        version: 1, savedAt: new Date().toISOString(), overrides,
      }))
    }
  } catch { /* do not block workspace switching when storage is unavailable */ }
}

/** default toolbar: ToolDef groups → sections, preserving TOOL_DEFS order.
 *  Application-inspired templates reorder the same registered tools into
 *  familiar flyout groupings; nothing is removed from any template. */
export function defaultToolbarLayout(preset: WorkspacePreset = 'classic'): ToolbarSection[] {
  // Flyout-group templates by workspace. Every registered editor tool stays
  // accessible exactly once, with new tools appended automatically by the sanitizer.
  const flyoutTemplates: Partial<Record<WorkspacePreset, ToolId[][]>> = {
    // Photoshop Essentials-style flyouts.
    photoshop: [
      ['move', 'artboard'],
      ['marquee-rect', 'marquee-ellipse', 'marquee-row', 'marquee-column'],
      ['lasso', 'polygon-lasso', 'magnetic-lasso', 'selection-brush', 'quick-mask'],
      ['object-select', 'quick-select', 'magic-wand'],
      ['crop', 'perspective-crop', 'slice', 'slice-select', 'hotspot', 'frame'],
      ['eyedropper', 'color-sampler', 'measure', 'count'],
      ['remove', 'spot-healing', 'healing-brush', 'patch', 'content-aware-move', 'red-eye'],
      ['brush', 'pencil', 'mixer-brush', 'color-replacement'],
      ['clone-stamp', 'pattern-stamp'],
      ['history-brush', 'art-history-brush'],
      ['eraser', 'background-eraser', 'magic-eraser'],
      ['gradient', 'paint-bucket'],
      ['blur', 'sharpen', 'smudge'],
      ['dodge', 'burn', 'sponge', 'adjustment-brush'],
      ['pen', 'pen-freeform', 'pen-curvature'],
      ['add-point', 'delete-point', 'convert-point'],
      ['text', 'type-mask-horizontal', 'type-mask-vertical'],
      ['note'],
      ['path-select', 'direct-select'],
      ['shape', 'star', 'custom-shape'],
      ['hand', 'rotate-view'],
      ['zoom'],
    ],
    // Illustrator-style: selection up top, artboards next to Move, drawing
    // (pen/type/shape) before painting, retouching grouped in one flyout.
    illustrator: [
      // Illustrator's primary rail: selection, vector construction, type,
      // paint, color and navigation. Photoshop-only tools remain reachable
      // in secondary flyouts so no registered tool is lost.
      ['move', 'artboard'],
      ['path-select', 'direct-select'],
      ['lasso', 'polygon-lasso', 'magic-wand'],
      ['pen', 'pen-freeform', 'pen-curvature'],
      ['text'],
      ['shape'],
      ['brush', 'pencil'],
      ['eyedropper'],
      ['gradient', 'paint-bucket', 'live-paint-bucket'],
      ['hand'],
      ['zoom'],
      // Additional selection tools.
      ['add-point', 'delete-point', 'convert-point'],
      ['note'],
      ['star', 'custom-shape'],
      // Additional selection tools.
      ['marquee-rect', 'marquee-ellipse', 'marquee-row', 'marquee-column', 'magnetic-lasso', 'selection-brush', 'quick-mask', 'object-select', 'quick-select'],
      // Artboard-adjacent and web/export utilities.
      ['crop', 'perspective-crop', 'slice', 'slice-select', 'hotspot', 'frame', 'measure', 'count'],
      // Alternate text modes and raster paint tools.
      ['type-mask-horizontal', 'type-mask-vertical', 'mixer-brush', 'color-replacement', 'history-brush', 'art-history-brush'],
      // Raster cleanup and tonal tools retained for compatibility.
      ['eraser', 'background-eraser', 'magic-eraser'],
      ['clone-stamp', 'pattern-stamp', 'remove', 'healing-brush', 'spot-healing', 'patch', 'content-aware-move', 'red-eye'],
      ['blur', 'sharpen', 'smudge', 'dodge', 'burn', 'sponge', 'adjustment-brush'],
    ],
    // GIMP-style: selection suite first (rect/ellipse/free/fuzzy), then
    // measure/crop/text/fill, the paint tools family, and Paths at the end.
    // Grid layout (2 columns) matching GIMP 3.0 toolbox arrangement
    gimp: [
      ['move', 'alignment'],
      ['marquee-rect', 'marquee-ellipse'],
      ['marquee-row', 'marquee-column'],
      ['lasso', 'polygon-lasso'],
      ['magnetic-lasso', 'selection-brush'],
      ['scissors-select', 'foreground-select'],
      ['magic-wand', 'object-select'],
      ['quick-select', 'quick-mask'],
      ['eyedropper', 'color-sampler'],
      ['zoom', 'measure'],
      ['count', 'crop'],
      ['perspective-crop', 'rotate'],
      ['scale', 'shear'],
      ['perspective', 'unified-transform'],
      ['handle-transform', 'flip'],
      ['cage-transform', 'warp-transform'],
      ['text', 'path-select'],
      ['direct-select', 'pen'],
      ['add-point', 'delete-point', 'convert-point'],
      ['pen-freeform', 'pen-curvature'],
      ['paint-bucket', 'gradient'],
      ['pencil', 'brush'],
      ['airbrush', 'ink'],
      ['mypaint-brush', 'mixer-brush'],
      ['color-replacement', 'history-brush'],
      ['art-history-brush', 'eraser'],
      ['background-eraser', 'magic-eraser'],
      ['clone-stamp', 'healing-brush'],
      ['spot-healing', 'remove'],
      ['patch', 'content-aware-move'],
      ['red-eye', 'blur'],
      ['sharpen', 'smudge'],
      ['dodge', 'burn', 'adjustment-brush'],
      ['sponge', 'hand'],
      ['artboard', 'slice'],
      ['slice-select', 'hotspot'],
      ['frame', 'shape'],
      ['frame', 'shape', 'star', 'custom-shape', 'note'],
    ],
    // MS Paint-style ribbon: the toolbox clusters are the single source of
    // truth, so the Groups menu, floating windows and More menu stay in sync.
    // The sanitizer appends every advanced tool to a trailing group.
    paint: TOOL_CLUSTERS.map(cluster => [...cluster.tools]),
    // Fireworks-style: Pointer/Subselect, the select suite, crop and the web
    // Slice/Hotspot export tools, then drawing, rubber stamp and fill.
    fireworks: [
      ['move', 'path-select', 'direct-select'],
      ['marquee-rect', 'marquee-ellipse', 'marquee-row', 'marquee-column', 'lasso', 'polygon-lasso', 'magnetic-lasso', 'selection-brush', 'quick-mask', 'object-select', 'quick-select', 'magic-wand'],
      ['crop', 'perspective-crop'],
      ['slice', 'slice-select', 'hotspot', 'artboard', 'count', 'frame'],
      ['eyedropper', 'color-sampler', 'measure'],
      ['text', 'type-mask-horizontal', 'type-mask-vertical'],
      ['pen', 'pen-freeform', 'pen-curvature'],
      ['add-point', 'delete-point', 'convert-point'],
      ['shape', 'star', 'custom-shape', 'note'],
      ['brush', 'pencil', 'mixer-brush', 'color-replacement', 'history-brush', 'art-history-brush'],
      ['eraser', 'background-eraser', 'magic-eraser'],
      ['clone-stamp', 'pattern-stamp', 'remove', 'healing-brush', 'spot-healing', 'patch', 'content-aware-move', 'red-eye'],
      ['blur', 'sharpen', 'smudge', 'dodge', 'burn', 'sponge', 'adjustment-brush'],
      ['paint-bucket', 'gradient'],
      ['hand', 'zoom'],
    ],
  }
  const groups = flyoutTemplates[preset]
  if (groups) {
    const sections = sanitizeToolbarLayout(groups.map(ids => ids.length === 1
      ? { kind: 'single' as const, tool: ids[0] }
      : { kind: 'group' as const, tools: ids }))
    return sections
  }
  const map = new Map<number, ToolId[]>()
  for (const def of TOOL_DEFS) {
    if (!map.has(def.group)) map.set(def.group, [])
    map.get(def.group)!.push(def.id)
  }
  // The classic (default) workspace lists every tool as an individual button
  // by default — groups are expanded into single sections instead of collapsed
  // into one flyout button per group. Group order and separators are preserved
  // (toolbar.tsx derives group boundaries/labels from each section's tool).
  // Other presets without a flyout template keep the grouped sections.
  const expandGroups = preset === 'classic'
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .flatMap(([, ids]): ToolbarSection[] =>
      expandGroups
        ? ids.map(tool => ({ kind: 'single' as const, tool }))
        : ids.length === 1
          ? [{ kind: 'single', tool: ids[0] }]
          : [{ kind: 'group', tools: ids }]
    )
}

/** Number of toolbox columns the GIMP template opens with. */
export const DEFAULT_GIMP_TOOLBOX_COLUMNS = 2

/** Default toolbox layout of a workspace template.
 *
 *  GIMP ships a *multi-column* toolbox (a grid of tool groups, like GIMP 3),
 *  every other template uses the classic single-column rail. `null` in the
 *  store means "no customisation — use this". */
export function defaultToolbarLayoutForPreset(preset: WorkspacePreset = 'classic'): ToolbarLayout {
  const sections = defaultToolbarLayout(preset)
  return preset === 'gimp'
    ? { mode: 'grid', gridColumns: DEFAULT_GIMP_TOOLBOX_COLUMNS, gridRowHeight: 1, sections }
    : { mode: 'rail', sections }
}

/** Upgrade a stored toolbox layout to the shape the active template expects.
 *
 *  Layouts saved before the multi-column toolbox existed have no
 *  `gridColumns`; for GIMP those are migrated to the grid layout. A layout
 *  that carries an explicit column count is a deliberate user choice and is
 *  kept as-is. */
export function normalizeToolbarForPreset(
  layout: ToolbarLayout | null, preset: WorkspacePreset,
): ToolbarLayout | null {
  if (!layout) return null
  if (preset === 'gimp' && layout.mode === 'rail' && layout.gridColumns === undefined) {
    return { ...layout, mode: 'grid', gridColumns: DEFAULT_GIMP_TOOLBOX_COLUMNS }
  }
  return layout
}

/** sanitize a persisted/edited layout: unknown ids dropped, every tool
 *  exactly once (missing ones appended in a trailing group so new tools
 *  always surface after an app update), empty groups dropped. A flyout
 *  reduced to one tool KEEPS its group shape (it renders as a plain
 *  button — but other tools can still be moved into it). */
export function sanitizeToolbarLayout(sections: ToolbarSection[]): ToolbarSection[] {
  const seen = new Set<ToolId>()
  const out: ToolbarSection[] = []
  for (const sec of sections) {
    if (!sec || typeof sec !== 'object') continue
    if (sec.kind === 'single') {
      if (seen.has(sec.tool) || !TOOL_MAP[sec.tool]) continue
      seen.add(sec.tool)
      out.push({ kind: 'single', tool: sec.tool })
    } else if (sec.kind === 'group' && Array.isArray(sec.tools)) {
      const tools = sec.tools.filter((t: ToolId) => typeof t === 'string' && !seen.has(t) && TOOL_MAP[t])
      tools.forEach(t => seen.add(t))
      if (tools.length) out.push({ kind: 'group', tools })
    }
  }
  const missing = TOOL_DEFS.filter(t => !seen.has(t.id)).map(t => t.id)
  if (missing.length) out.push({ kind: 'group', tools: missing })
  return out
}

function loadToolbarLayout(): ToolbarLayout | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(TOOLBAR_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    // Handle legacy format (ToolbarSection[] array)
    if (Array.isArray(data)) {
      const clean = sanitizeToolbarLayout(data)
      return clean.length ? { mode: 'rail', sections: clean } : null
    }
    // Handle new format (ToolbarLayout object)
    if (data && typeof data === 'object' && 'mode' in data && 'sections' in data) {
      const layout = data as ToolbarLayout
      const clean = sanitizeToolbarLayout(layout.sections)
      return clean.length ? { ...layout, sections: clean } : null
    }
    return null
  } catch {
    return null
  }
}

function persistToolbarLayout(layout: ToolbarLayout | null) {
  if (typeof localStorage === 'undefined') return
  try {
    if (!layout) localStorage.removeItem(TOOLBAR_KEY)
    else localStorage.setItem(TOOLBAR_KEY, JSON.stringify(layout))
  } catch { /* noop */ }
}

export type SavedLayoutKind = 'tools' | 'panels' | 'both'
export interface SavedWorkspaceLayout {
  version: 1
  name: string
  kind: SavedLayoutKind
  panels?: EditorStore['panels']
  toolbar?: ToolbarLayout | null
}
function readWorkspaceRecord(preset: WorkspacePreset): { panels: ReturnType<typeof loadPanelLayout>; toolbar: ToolbarLayout | null } | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const all = JSON.parse(localStorage.getItem(WORKSPACE_LAYOUTS_KEY) || '{}')
    const data = all?.[preset]
    if (!data || typeof data !== 'object') {
      // Prior builds only saved the Classic arrangement when Photoshop was
      // selected. Preserve that backup when migrating from the old system.
      if (preset === 'classic') {
        const legacy = localStorage.getItem(LEGACY_CLASSIC_BACKUP_KEY)
        const panels = legacy ? loadPanelLayout(legacy, preset) : null
        if (panels) return { panels, toolbar: loadToolbarLayout() }
      }
      return null
    }
    // Handle both legacy (ToolbarSection[]) and new (ToolbarLayout) formats
    let toolbar: ToolbarLayout | null = null
    if (data.toolbar) {
      if (Array.isArray(data.toolbar)) {
        const clean = sanitizeToolbarLayout(data.toolbar)
        toolbar = clean.length ? { mode: 'rail', sections: clean } : null
      } else if (typeof data.toolbar === 'object' && 'mode' in data.toolbar && 'sections' in data.toolbar) {
        const layout = data.toolbar as ToolbarLayout
        const clean = sanitizeToolbarLayout(layout.sections)
        toolbar = clean.length ? { ...layout, sections: clean } : null
      }
    }
    return {
      panels: typeof data.panels === 'object' && data.panels !== null
        ? loadPanelLayout(JSON.stringify(data.panels), preset) : null,
      toolbar,
    }
  } catch { return null }
}
function saveWorkspaceRecord(preset: WorkspacePreset, panels: EditorStore['panels'], toolbar: ToolbarLayout | null) {
  try {
    const all = JSON.parse(localStorage.getItem(WORKSPACE_LAYOUTS_KEY) || '{}')
    all[preset] = { panels, toolbar }
    localStorage.setItem(WORKSPACE_LAYOUTS_KEY, JSON.stringify(all))
  } catch { /* private browsing can block persistence */ }
}
function readSavedLayouts(): SavedWorkspaceLayout[] {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_LAYOUTS_KEY) || '[]')
    if (!Array.isArray(saved)) return []
    const validated: SavedWorkspaceLayout[] = []
    for (const item of saved.slice(0, 100)) {
      try { validated.push(validateLayoutImport(item)) } catch { /* ignore corrupt entries */ }
    }
    return validated
  } catch { return [] }
}
function saveNamedLayouts(layouts: SavedWorkspaceLayout[]) {
  // A save/export manager must never tell the user an operation succeeded if
  // private browsing, quota limits, or disabled storage rejected the write.
  if (layouts.length > 100) throw Error('Maximum 100 saved layouts; remove an unused layout before adding another')
  try { localStorage.setItem(SAVED_LAYOUTS_KEY, JSON.stringify(layouts)) }
  catch { throw Error('Unable to save layouts to browser storage. Check available space and storage permissions, or export a backup.') }
}
function clonePanelLayout(panels: EditorStore['panels']): EditorStore['panels'] {
  return { ...panels, floating: { ...panels.floating }, dockSide: { ...panels.dockSide },
    topOrder: [...panels.topOrder], dockHeights: { ...panels.dockHeights },
    photoshopInspector: { ...panels.photoshopInspector } }
}
/** Normalize an imported toolbar payload.
 *
 * Saved layouts used to store the toolbar as a bare section array; the
 * GIMP-style toolbox stores `{ mode, sections }`. Both are valid on disk,
 * so an import (and the validation of a layout read back from storage)
 * has to accept either shape. */
function normalizeImportedToolbar(value: unknown): ToolbarLayout | null {
  if (value === null) return null
  if (Array.isArray(value)) {
    const clean = sanitizeToolbarLayout(value as ToolbarSection[])
    return clean.length ? { mode: 'rail', sections: clean } : null
  }
  if (value && typeof value === 'object' && Array.isArray((value as ToolbarLayout).sections)) {
    const layout = value as ToolbarLayout
    const clean = sanitizeToolbarLayout(layout.sections)
    return clean.length ? { ...layout, sections: clean } : null
  }
  throw Error('Invalid tool layout')
}
function validateLayoutImport(value: unknown): SavedWorkspaceLayout {
  if (!value || typeof value !== 'object') throw Error('Not a workspace layout')
  const raw = value as Record<string, any>
  if (raw.version !== 1 || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100 ||
      !['tools', 'panels', 'both'].includes(raw.kind)) throw Error('Unsupported layout format')
  if (raw.kind !== 'tools' && (!raw.panels || typeof raw.panels !== 'object' || Array.isArray(raw.panels)))
    throw Error('Missing panel layout')
  if (raw.kind !== 'tools' && (!raw.panels.dockSide || typeof raw.panels.dockSide !== 'object' ||
      Array.isArray(raw.panels.dockSide) || !raw.panels.floating ||
      typeof raw.panels.floating !== 'object' || Array.isArray(raw.panels.floating)))
    throw Error('Invalid panel layout structure')
  // A tools layout must carry a toolbar. It may be the legacy section array
  // or the current { mode, sections } object — both are on disk in the wild.
  if (raw.kind !== 'panels' && raw.toolbar === undefined) throw Error('Invalid tool layout')
  if (raw.kind !== 'panels' && raw.toolbar !== null &&
      !Array.isArray(raw.toolbar) && !(typeof raw.toolbar === 'object' && Array.isArray(raw.toolbar.sections)))
    throw Error('Invalid tool layout')
  if (raw.panels && raw.kind !== 'tools') {
    for (const field of ['zTop', 'dockWidth', 'leftWidth', 'topHeight', 'bottomHeight']) {
      const value = raw.panels[field]
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value)))
        throw Error('Invalid panel dimension: ' + field)
    }
    for (const rect of Object.values(raw.panels.floating as Record<string, any>)) {
      if (!rect || typeof rect !== 'object' || !Number.isFinite((rect as any).x) ||
          !Number.isFinite((rect as any).y) ||
          (rect as any).w !== undefined && !Number.isFinite((rect as any).w) ||
          (rect as any).h !== undefined && !Number.isFinite((rect as any).h))
        throw Error('Invalid floating panel geometry')
    }
  }
  // Saved layouts are workspace-independent: validate structure without
  // forcing the active workspace's template tabs into the imported layout.
  const panels = raw.kind === 'tools' ? undefined : loadPanelLayout(JSON.stringify(raw.panels), null)
  if (raw.kind !== 'tools' && !panels) throw Error('Invalid panel layout')
  const toolbar = raw.kind === 'panels' ? undefined : normalizeImportedToolbar(raw.toolbar)
  return { version: 1, name: raw.name.trim(), kind: raw.kind,
    ...(panels ? { panels: { ...defaultPanelState(), ...panels } } : {}),
    ...(raw.kind !== 'panels' ? { toolbar } : {}) }
}

function defaultPanelState(): EditorStore['panels'] {
  return {
    rightTab: 'layers', leftTab: '', leftOpen: false, leftWidth: DOCK_WIDTH_DEFAULT,
    leftWidthManual: false, dockWidthManual: false,
    colorPanelOpen: true, photoshopInspector: defaultInspector(), floating: {}, dockSide: {}, topOrder: [],
    topHeight: TOP_HEIGHT_DEFAULT, bottomHeight: 192,
    dockHeights: {}, zTop: 0, dockWidth: DOCK_WIDTH_DEFAULT,
  }
}

/** Workspace panel templates: stacked inspector dock, reset floating/dock
 *  overrides. Photoshop keeps its historical 318px dock; the Fireworks template
 *  additionally docks the Properties panel as a bottom strip like the original. */
export function presetPanelState(preset: WorkspacePreset, current: EditorStore['panels']): EditorStore['panels'] {
  const panels: EditorStore['panels'] = {
    ...current,
    rightTab: 'layers', leftTab: '', leftOpen: false,
    floating: {}, dockSide: {}, topOrder: [], topHeight: TOP_HEIGHT_DEFAULT,
    // Keep the existing editor chrome, but size the shared docks like the
    // corresponding application's standard desktop workspace.
    bottomHeight: preset === 'fireworks' ? 210 : 192,
    dockHeights: preset === 'fireworks' ? { bottom: 210 } : {}, photoshopInspector: defaultInspector(preset),
    dockWidth: preset === 'paint' ? 260
      : preset === 'photoshop' ? 318
      : preset === 'illustrator' ? 300
      : preset === 'gimp' ? 286
      : preset === 'fireworks' ? 270
      : DOCK_WIDTH_DEFAULT,
    dockWidthManual: false, leftWidthManual: false,
    leftWidth: preset === 'gimp' ? 260 : DOCK_WIDTH_DEFAULT,
  }
  if (preset === 'fireworks') {
    // Fireworks places its Properties inspector below the canvas, not in the
    // right panel stack; every other registered panel stays reachable in the
    // inspector via Window → Show Panel or the + menu.
    panels.dockSide = { properties: 'bottom' }
  }
  return panels
}

interface EditorStore {
  workspacePreset: WorkspacePreset
  setWorkspacePreset(preset: WorkspacePreset): void
  workspaceLayoutLocks: WorkspaceLayoutLocks
  setWorkspaceLayoutLock(kind: WorkspaceLayoutLockKind, locked: boolean): void
  /** Floating windows pinned in place (drag/resize/dock gestures ignored). */
  pinnedPanels: string[]
  togglePanelPinned(id: string): void
  /** Reapply this workspace's original panel and tool templates without touching saved profiles. */
  resetWorkspaceLayout(): void
  savedLayouts: SavedWorkspaceLayout[]
  saveNamedLayout(name: string, kind: SavedLayoutKind): void
  applyNamedLayout(name: string): void
  renameNamedLayout(oldName: string, newName: string): void
  deleteNamedLayout(name: string): void
  importNamedLayout(json: string): string
  exportNamedLayout(name: string): string
  activeTool: ToolId
  toolOptions: Record<string, Record<string, any>>
  fgColor: string
  bgColor: string
  activeColorTarget: 'fg' | 'bg'
  dialogs: DialogInstance[]
  toasts: ToastMsg[]
  renderTick: number
  progress: { active: boolean; label: string; value: number } | null
  // mirrors
  docs: DocMeta[]
  activeDocId: string | null
  layers: LayerMeta[]
  activeLayerId: string | null
  selectedLayerIds: string[]
  historyIndex: number
  historyLabels: string[]
  channelView: ChannelView
  channelTarget: ChannelTarget
  channelEditingTarget: string | null
  savedChannels: { id: string; name: string }[]
  hasSelection: boolean
  recording: boolean
  actions: PsAction[]
  zoom: number
  cursor: { x: number; y: number } | null
  // ---- timeline (Task 9-c) — NOT persisted ----
  /** animation playback running (setTimeout chain in scheduleTimelineStep) */
  timelinePlaying: boolean
  /** active frame index (mirrors engine.activeFrameIndex) */
  timelineActiveFrame: number
  /** loop playback at the last frame (default true) */
  timelineLoop: boolean
  timelineFrames: { id: string; name: string; delayMs: number }[]
  panels: {
    rightTab: string
    /** active tab in the left dock ('' = none yet) */
    leftTab: string
    /** left dock expanded (false = slim rail) */
    leftOpen: boolean
    /** left dock width in px (desktop) */
    leftWidth: number
    leftWidthManual: boolean
    dockWidthManual: boolean
    colorPanelOpen: boolean
    photoshopInspector: PhotoshopInspectorLayout
    /** floating panel windows by panel id — presence = floating */
    floating: Record<string, PanelRect>
    /** last dock side per panel id — where a floating window docks back to */
    dockSide: Record<string, DockSide>
    /** panels docked into the horizontal top strip, in order */
    topOrder: string[]
    /** top strip height in px (desktop) */
    topHeight: number
    /** bottom strip height in px (desktop) */
    bottomHeight: number
    /** Only manually resized horizontal strips appear here; others fit content. */
    dockHeights: Partial<Record<DockSide, number>>
    /** monotonically increasing z counter for focus stacking */
    zTop: number
    /** right dock width in px (desktop) */
    dockWidth: number
  }
  /** view preferences (rulers/guides/snap/grid) — persisted to localStorage.
   *  gridSize is in DOC pixels; 0 = adaptive (auto step by zoom).
   *  rulerUnits: the rulers' measurement scale (doc stays in px; CSS
   *  reference 96 px/inch). showPixelGrid: 1-doc-px cell grid at high zoom. */
  view: {
    showRulers: boolean; showGuides: boolean; snapGuides: boolean
    showGrid: boolean; snapGrid: boolean; gridSize: number
    showGridLabels: boolean
    rulerUnits: 'px' | 'in' | 'cm' | 'mm'
    showPixelGrid: boolean
  }
  // actions
  setTool(t: ToolId): void
  setToolOption(tool: ToolId, key: string, value: any): void
  setFgColor(c: string): void
  setBgColor(c: string): void
  swapColors(): void
  setActiveColorTarget(t: 'fg' | 'bg'): void
  openDialog(type: DialogType, props?: Record<string, any>): void
  closeDialog(id?: string): void
  pushToast(msg: string, type?: 'info' | 'success' | 'error'): void
  dismissToast(id: number): void
  bump(): void
  setProgress(p: { active: boolean; label: string; value: number } | null): void
  setRightPanelTab(tab: string): void
  setPhotoshopInspector(patch: Partial<PhotoshopInspectorLayout>): void
  movePhotoshopInspectorTab(id: string, target: 'upper' | 'lower' | 'side' | 'side-lower', beforeId?: string): void
  setLeftPanelTab(tab: string): void
  setLeftDockOpen(open: boolean): void
  toggleColorPanel(): void
  /** pop a panel out into a floating window (rect optional — defaults cascade) */
  floatPanel(id: string, rect?: Partial<PanelRect>): void
  /** dock a panel into `side` (default: the side it came from) — works on
   *  floating windows AND docked tabs (moves them between docks) */
  dockPanel(id: string, side?: DockSide): void
  /** reveal a panel wherever it lives (focus window / activate its dock tab) */
  revealPanel(id: string): void
  /** return movable workspace chrome to its built-in location */
  homePanel(id: string): void
  movePanel(id: string, x: number, y: number): void
  resizePanel(id: string, w: number, h: number): void
  /** atomically commit floating geometry (used by north/west/corner resizes) */
  setPanelRect(id: string, rect: Pick<PanelRect, 'x' | 'y' | 'w' | 'h'>): void
  /** bring a floating window to front (z bump) */
  focusPanel(id: string): void
  collapsePanel(id: string, collapsed: boolean): void
  setDockWidth(px: number): void
  setLeftDockWidth(px: number): void
  resetDockWidthAuto(): void
  resetLeftDockWidthAuto(): void
  setHorizontalDockHeight(side: DockSide, px: number): void
  resetHorizontalDockHeight(side: DockSide): void
  resetPanelLayout(): void
  setViewPref(key: 'showRulers' | 'showGuides' | 'snapGuides' | 'showGrid' | 'snapGrid' | 'showGridLabels' | 'showPixelGrid', value: boolean): void
  setViewPref(key: 'rulerUnits', value: 'px' | 'in' | 'cm' | 'mm'): void
  setGridSize(px: number): void
  // ---- customizable shortcuts + toolbar (TASK 17) ----
  /** effective shortcut overrides — keys are CommandId or `tool:${ToolId}` */
  shortcutOverrides: Record<string, string>
  /** True when the pre-profile personal shortcut backup exists. */
  shortcutBackupAvailable: boolean
  restorePersonalShortcutBackup(): void
  /** set (or clear with null → default) one shortcut binding */
  setShortcutOverride(id: string, combo: string | null): void
  resetShortcutOverrides(): void
  /** Restore the active application's factory shortcut profile. */
  resetWorkspaceShortcutProfile(): void
  /** custom toolbar layout — null = factory default layout */
  toolbarLayout: ToolbarLayout | null
  setToolbarLayout(layout: ToolbarLayout | null): void
  resetToolbarLayout(): void
  // ---- timeline actions (Task 9-c) ----
  /** apply frame i to the real layers + set the active-frame mirror */
  setTimelineFrame(i: number): void
  toggleTimelinePlay(): void
  timelineNext(): void
  timelinePrev(): void
  toggleTimelineLoop(): void
  /** hard-stop playback (doc switch / close / unmount) — clears the timer */
  stopTimeline(): void
  syncFromEngine(): void
}

let toastSeq = 1

export const useEditorStore = create<EditorStore>((set, get) => ({
  workspacePreset: loadWorkspacePreset(),
  workspaceLayoutLocks: readWorkspaceLocks(),
  pinnedPanels: readPinnedPanels(),
  togglePanelPinned: (id) => set(s => {
    const pinned = s.pinnedPanels.includes(id)
    const pinnedPanels = pinned ? s.pinnedPanels.filter(p => p !== id) : [...s.pinnedPanels, id]
    persistPinnedPanels(pinnedPanels)
    return { pinnedPanels }
  }),
  setWorkspaceLayoutLock: (kind, locked) => set(s => {
    const preset = s.workspacePreset
    if (s.workspaceLayoutLocks[preset][kind] === locked) return {}
    const workspaceLayoutLocks = {
      ...s.workspaceLayoutLocks,
      [preset]: { ...s.workspaceLayoutLocks[preset], [kind]: locked },
    }
    persistWorkspaceLocks(workspaceLayoutLocks)
    return { workspaceLayoutLocks }
  }),
  activeTool: 'move',
  toolOptions: defaultOptions(),
  fgColor: '#ffffff',
  bgColor: '#000000',
  activeColorTarget: 'fg',
  dialogs: [],
  toasts: [],
  renderTick: 0,
  progress: null,
  docs: [],
  activeDocId: null,
  layers: [],
  activeLayerId: null,
  selectedLayerIds: [],
  historyIndex: -1,
  historyLabels: [],
  channelView: 'rgb',
  channelTarget: 'composite',
  channelEditingTarget: null,
  savedChannels: [],
  hasSelection: false,
  recording: false,
  actions: [],
  zoom: 1,
  cursor: null,
  timelinePlaying: false,
  timelineActiveFrame: 0,
  timelineLoop: true,
  timelineFrames: [],
  // Workspace-specific records are authoritative; the legacy global key is a
  // migration fallback only and must never silently overwrite an edited workspace.
  panels: { ...defaultPanelState(), ...(readWorkspaceRecord(loadWorkspacePreset())?.panels ?? loadPanelLayout(null, loadWorkspacePreset()) ?? (isInspectorPreset(loadWorkspacePreset()) ? presetPanelState(loadWorkspacePreset(), defaultPanelState()) : {})) },
  view: {
    // rulers ON by default for fresh users; anyone with persisted prefs
    // keeps their saved choice (the loader merges over these defaults)
    showRulers: true,
    showGuides: true,
    snapGuides: true,
    showGrid: false,
    snapGrid: false,
    gridSize: 0,
    showGridLabels: true,
    rulerUnits: 'px',
    showPixelGrid: true,
    ...(typeof localStorage !== 'undefined'
      ? (() => {
        try { return JSON.parse(localStorage.getItem('zphoto-view-prefs') || '{}') } catch { return {} }
      })()
      : {}),
  },
  shortcutOverrides: loadActiveWorkspaceShortcutOverrides(),
  shortcutBackupAvailable: !!loadPersonalShortcutBackup(),
  toolbarLayout: normalizeToolbarForPreset(
    readWorkspaceRecord(loadWorkspacePreset()) ? readWorkspaceRecord(loadWorkspacePreset())!.toolbar : loadToolbarLayout(),
    loadWorkspacePreset(),
  ),
  savedLayouts: readSavedLayouts(),

  setWorkspacePreset: (preset) => set(s => {
    if (preset === s.workspacePreset) return {}
    // A template is applied on first entry only. Subsequent visits restore the
    // independent, last-edited panel and toolbar layouts of this workspace.
    saveWorkspaceRecord(s.workspacePreset, s.panels, s.toolbarLayout)
    // Preserve the user's original custom bindings once, then maintain an
    // independent editable profile for every workspace template.
    savePersonalShortcutBackup(s.shortcutOverrides)
    const shortcutProfiles = loadShortcutProfiles()
    shortcutProfiles[s.workspacePreset] = { ...s.shortcutOverrides }
    // Add newly introduced factory bindings to older saved profiles while
    // retaining every explicit user customization already stored there.
    const targetShortcutOverrides = {
      ...defaultWorkspaceShortcutProfile(preset),
      ...(shortcutProfiles[preset] ?? {}),
    }
    shortcutProfiles[preset] = { ...targetShortcutOverrides }
    persistShortcutProfiles(shortcutProfiles)
    persistShortcutOverrides(targetShortcutOverrides)
    const previous = readWorkspaceRecord(preset)
    const panels = previous?.panels
      ? { ...defaultPanelState(), ...previous.panels }
      : isInspectorPreset(preset) ? presetPanelState(preset, defaultPanelState()) : defaultPanelState()
    // null means "no customisation" — the toolbar then falls back to the
    // template default (a multi-column grid for GIMP, the rail elsewhere).
    const toolbarLayout = normalizeToolbarForPreset(previous?.toolbar ?? null, preset)
    try { localStorage.setItem(WORKSPACE_PRESET_KEY, preset) } catch { /* noop */ }
    persistPanelLayout(panels)
    persistToolbarLayout(toolbarLayout)
    return { workspacePreset: preset, panels, toolbarLayout, shortcutOverrides: targetShortcutOverrides,
      shortcutBackupAvailable: !!loadPersonalShortcutBackup() }
  }),
  resetWorkspaceLayout: () => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels || s.workspaceLayoutLocks[s.workspacePreset].tools) return {}
    // Explicit reset is the only action that discards this workspace's edited
    // toolbar and panel layout. Switching templates never implicitly resets it.
    const panels = isInspectorPreset(s.workspacePreset)
      ? presetPanelState(s.workspacePreset, defaultPanelState()) : defaultPanelState()
    const toolbarLayout = null
    persistPanelLayout(panels)
    persistToolbarLayout(toolbarLayout)
    saveWorkspaceRecord(s.workspacePreset, panels, toolbarLayout)
    return { panels, toolbarLayout }
  }),
  saveNamedLayout: (name, kind) => set(s => {
    const cleanName = name.trim()
    if (!cleanName || cleanName.length > 100) throw Error('Layout name must be 1–100 characters')
    const layout: SavedWorkspaceLayout = {
      version: 1, name: cleanName, kind,
      ...(kind !== 'tools' ? { panels: clonePanelLayout(s.panels) } : {}),
      ...(kind !== 'panels' ? { 
        toolbar: s.toolbarLayout 
          ? { ...s.toolbarLayout, sections: s.toolbarLayout.sections.map(section =>
              section.kind === 'single' ? { ...section } : { ...section, tools: [...section.tools] }) }
          : (() => {
              const fallback = defaultToolbarLayoutForPreset(s.workspacePreset)
              return { ...fallback, sections: fallback.sections.map(section =>
                section.kind === 'single' ? { ...section } : { ...section, tools: [...section.tools] }) }
            })()
      } : {}),
    }
    const savedLayouts = [...s.savedLayouts.filter(x => x.name !== cleanName), layout]
    saveNamedLayouts(savedLayouts)
    return { savedLayouts }
  }),
  renameNamedLayout: (oldName, newName) => set(s => {
    const cleanName = newName.trim()
    if (!cleanName || cleanName.length > 100) throw Error('Layout name must be 1–100 characters')
    const current = s.savedLayouts.find(x => x.name === oldName)
    if (!current) throw Error('Layout not found')
    if (cleanName === oldName) return {}
    if (s.savedLayouts.some(x => x.name === cleanName)) throw Error('A layout already uses that name')
    const savedLayouts = s.savedLayouts.map(x => x.name === oldName ? { ...x, name: cleanName } : x)
    saveNamedLayouts(savedLayouts)
    return { savedLayouts }
  }),
  deleteNamedLayout: (name) => set(s => {
    const savedLayouts = s.savedLayouts.filter(x => x.name !== name)
    saveNamedLayouts(savedLayouts)
    return { savedLayouts }
  }),
  applyNamedLayout: (name) => set(s => {
    const saved = s.savedLayouts.find(x => x.name === name)
    if (!saved) return {}
    const locks = s.workspaceLayoutLocks[s.workspacePreset]
    if ((saved.kind !== 'tools' && locks.panels) || (saved.kind !== 'panels' && locks.tools))
      throw Error('Unlock the corresponding workspace tool/panel layout before applying this preset.')
    const panels = saved.panels ? clonePanelLayout(saved.panels) : s.panels
    const toolbarLayout = saved.kind === 'panels' ? s.toolbarLayout : saved.toolbar ?? null
    persistPanelLayout(panels)
    persistToolbarLayout(toolbarLayout)
    saveWorkspaceRecord(s.workspacePreset, panels, toolbarLayout)
    return { panels, toolbarLayout }
  }),
  importNamedLayout: (json) => {
    if (json.length > 250_000) throw Error('Layout file exceeds 250 KB')
    const layout = validateLayoutImport(JSON.parse(json))
    let importedName = layout.name
    set(s => {
      // An imported file must never silently overwrite an existing layout.
      const names = new Set(s.savedLayouts.map(x => x.name))
      if (names.has(importedName)) {
        let index = 2
        let candidate: string
        do {
          const suffix = ` (${index++})`
          candidate = importedName.slice(0, 100 - suffix.length) + suffix
        } while (names.has(candidate))
        importedName = candidate
      }
      const savedLayouts = [...s.savedLayouts, { ...layout, name: importedName }]
      saveNamedLayouts(savedLayouts)
      return { savedLayouts }
    })
    return importedName
  },
  exportNamedLayout: (name) => {
    const layout = get().savedLayouts.find(x => x.name === name)
    if (!layout) throw Error('Layout not found')
    return JSON.stringify(layout, null, 2)
  },

  setTool: (t) => { set({ activeTool: t }) },
  setToolOption: (tool, key, value) => set(s => {
    const current = { ...(s.toolOptions[tool] ?? {}) }

    if (tool === 'magic-wand') {
      // Legacy presets only carry the old boolean `contiguous` toggle. Keep
      // both fields synchronized with the three-way Magic Wand region mode.
      if (key === 'selectionMode') {
        const selectionMode: 'contiguous' | 'global' | 'background' =
          value === 'global' || value === 'background' ? value : 'contiguous'
        return {
          toolOptions: {
            ...s.toolOptions,
            [tool]: { ...current, selectionMode, contiguous: selectionMode !== 'global' },
          },
        }
      }
      if (key === 'contiguous') {
        const selectionMode: 'contiguous' | 'global' = value === false ? 'global' : 'contiguous'
        return {
          toolOptions: {
            ...s.toolOptions,
            [tool]: { ...current, contiguous: value !== false, selectionMode },
          },
        }
      }
    }

    if (tool === 'clone-stamp') {
      const fallback = { rotate: 0, scale: 100, mirrored: false, showOverlay: true, overlayOpacity: 50, overlayAutoHide: true, overlayClipped: true, overlayBlend: 'normal', overlayInvert: false }
      const transforms = { ...(current.sourceTransforms ?? {}) }

      if (key === 'rotate' || key === 'scale' || key === 'mirrored' || key === 'showOverlay' || key === 'overlayOpacity' || key === 'overlayAutoHide' || key === 'overlayClipped' || key === 'overlayBlend' || key === 'overlayInvert') {
        const slot = String(Math.max(1, Math.min(5, Math.round(Number(current.sourceSlot) || 1))))
        transforms[slot] = { ...(transforms[slot] ?? fallback), [key]: value }
        return {
          toolOptions: {
            ...s.toolOptions,
            [tool]: { ...current, [key]: value, sourceTransforms: transforms },
          },
        }
      }

      if (key === 'sourceSlot') {
        const next = Math.max(1, Math.min(5, Math.round(Number(value) || 1)))
        const tr = transforms[String(next)] ?? fallback
        return {
          toolOptions: {
            ...s.toolOptions,
            [tool]: {
              ...current,
              sourceSlot: next,
              rotate: tr.rotate ?? 0,
              scale: tr.scale ?? 100,
              mirrored: tr.mirrored === true,
              showOverlay: tr.showOverlay !== false,
              overlayOpacity: Number.isFinite(tr.overlayOpacity) ? tr.overlayOpacity : 50,
              overlayAutoHide: tr.overlayAutoHide !== false,
              overlayClipped: tr.overlayClipped !== false,
              overlayBlend: typeof tr.overlayBlend === 'string' ? tr.overlayBlend : 'normal',
              overlayInvert: tr.overlayInvert === true,
              sourceTransforms: transforms,
            },
          },
        }
      }
    }

    return {
      toolOptions: { ...s.toolOptions, [tool]: { ...current, [key]: value } },
    }
  }),
  setFgColor: (c) => set({ fgColor: c }),
  setBgColor: (c) => set({ bgColor: c }),
  swapColors: () => set(s => ({ fgColor: s.bgColor, bgColor: s.fgColor })),
  setActiveColorTarget: (t) => set({ activeColorTarget: t }),

  openDialog: (type, props) => set(s => ({
    dialogs: [...s.dialogs, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, type, props }],
  })),
  closeDialog: (id) => set(s => ({
    dialogs: id ? s.dialogs.filter(d => d.id !== id) : s.dialogs.slice(0, -1),
  })),
  pushToast: (msg, type = 'info') => {
    const id = toastSeq++
    set(s => ({ toasts: [...s.toasts, { id, msg, type, time: Date.now() }] }))
    setTimeout(() => get().dismissToast(id), 3600)
  },
  dismissToast: (id) => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })),
  bump: () => set(s => ({ renderTick: s.renderTick + 1 })),
  setProgress: (p) => set({ progress: p }),
  setRightPanelTab: (tab) => set(s => {
    if (isInspectorPreset(s.workspacePreset) && s.workspaceLayoutLocks[s.workspacePreset].panels &&
        ![...s.panels.photoshopInspector.upperTabs, ...s.panels.photoshopInspector.lowerTabs,
          ...s.panels.photoshopInspector.sideTabs, ...s.panels.photoshopInspector.sideLowerTabs].includes(tab)) return {}
    const panels = { ...s.panels, rightTab: tab, photoshopInspector:
      withPhotoshopInspectorTab(s.panels.photoshopInspector, tab, s.workspacePreset) }
    persistPanelLayout(panels)
    return { panels }
  }),
  setPhotoshopInspector: (patch) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels && [
      'upperTabs', 'lowerTabs', 'sideTabs', 'sideLowerTabs',
      'upperPercent', 'sideWidth', 'sideOpen', 'sideSplit', 'sideUpperPercent',
    ].some(key => Object.prototype.hasOwnProperty.call(patch, key))) return {}
    const next = normalizePhotoshopInspector({ ...s.panels.photoshopInspector, ...patch },
      isInspectorPreset(s.workspacePreset) ? s.workspacePreset : null)
    if (JSON.stringify(next) === JSON.stringify(s.panels.photoshopInspector)) return {}
    const panels = { ...s.panels, photoshopInspector: next }
    persistPanelLayout(panels)
    return { panels }
  }),
  movePhotoshopInspectorTab: (id, target, beforeId) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    const current = s.panels.photoshopInspector
    const group = current.upperTabs.includes(id) ? 'upper'
      : current.lowerTabs.includes(id) ? 'lower'
      : current.sideTabs.includes(id) ? 'side'
      : current.sideLowerTabs.includes(id) ? 'side-lower' : null
    if (!group) return {}
    const source = group === 'upper' ? current.upperTabs
      : group === 'lower' ? current.lowerTabs
      : group === 'side' ? current.sideTabs : current.sideLowerTabs
    // Primary groups must always retain a selectable tab.
    if (group !== target && (group === 'upper' || group === 'lower') && source.length <= 1) return {}
    const upperTabs = current.upperTabs.filter(tab => tab !== id)
    const lowerTabs = current.lowerTabs.filter(tab => tab !== id)
    const sideTabs = current.sideTabs.filter(tab => tab !== id)
    const sideLowerTabs = current.sideLowerTabs.filter(tab => tab !== id)
    const dest = target === 'upper' ? upperTabs : target === 'lower' ? lowerTabs
      : target === 'side' ? sideTabs : sideLowerTabs
    const insertIndex = beforeId ? dest.indexOf(beforeId) : -1
    dest.splice(insertIndex >= 0 ? insertIndex : dest.length, 0, id)
    if (upperTabs.join('|') === current.upperTabs.join('|') &&
        lowerTabs.join('|') === current.lowerTabs.join('|') &&
        sideTabs.join('|') === current.sideTabs.join('|') &&
        sideLowerTabs.join('|') === current.sideLowerTabs.join('|')) return {}
    const next = normalizePhotoshopInspector({
      ...current, upperTabs, lowerTabs, sideTabs, sideLowerTabs,
      upperTab: target === 'upper' ? id : current.upperTab,
      lowerTab: target === 'lower' ? id : current.lowerTab,
      sideTab: target === 'side' ? id : current.sideTab,
      sideLowerTab: target === 'side-lower' ? id : current.sideLowerTab,
      sideOpen: target === 'side' || target === 'side-lower' ? true : current.sideOpen,
      sideSplit: target === 'side-lower' ? true : current.sideSplit,
    }, isInspectorPreset(s.workspacePreset) ? s.workspacePreset : null)
    const panels = { ...s.panels, photoshopInspector: next, rightTab: id }
    persistPanelLayout(panels)
    return { panels }
  }),
  setLeftPanelTab: (tab) => set(s => ({ panels: { ...s.panels, leftTab: tab } })),
  setLeftDockOpen: (open) => set(s => {
    if (s.panels.leftOpen === open) return {}
    const panels = { ...s.panels, leftOpen: open }
    persistPanelLayout(panels)
    return { panels }
  }),
  toggleColorPanel: () => set(s => ({ panels: { ...s.panels, colorPanelOpen: !s.panels.colorPanelOpen } })),

  floatPanel: (id, rect) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800
    const prev = s.panels.floating[id]
    const w = clampNum(rect?.w ?? prev?.w ?? 280, 180, Math.max(180, vw))
    const h = clampNum(rect?.h ?? prev?.h ?? 360, 120, Math.max(120, vh))
    const z = s.panels.zTop + 1
    const x = clampNum(rect?.x ?? prev?.x ?? (vw - w - 40), -w + 80, Math.max(-w + 80, vw - 80))
    const y = clampNum(rect?.y ?? prev?.y ?? 96, 48, Math.max(48, vh - 60))
    const panels = {
      ...s.panels,
      floating: {
        ...s.panels.floating,
        [id]: { x, y, w, h, z, collapsed: rect?.collapsed ?? prev?.collapsed ?? false },
      },
      topOrder: s.panels.topOrder.filter(tid => tid !== id),
      zTop: z,
    }
    persistPanelLayout(panels)
    return { panels }
  }),

  dockPanel: (id, side) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) {
      // Selecting existing tabs is still editing/navigation, not rearrangement.
      const target = side ?? s.panels.dockSide[id] ?? 'right'
      if (s.panels.floating[id] || target !== (s.panels.dockSide[id] ?? 'right')) return {}
      if (isInspectorPreset(s.workspacePreset) && target === 'right' &&
          ![...s.panels.photoshopInspector.upperTabs, ...s.panels.photoshopInspector.lowerTabs,
            ...s.panels.photoshopInspector.sideTabs, ...s.panels.photoshopInspector.sideLowerTabs].includes(id)) return {}
      return target === 'right' ? { panels: { ...s.panels, rightTab: id,
        photoshopInspector: withPhotoshopInspectorTab(s.panels.photoshopInspector, id, s.workspacePreset) } } : {}
    }
    // Every registered panel is treated identically. Explicit side wins;
    // otherwise a floating panel returns to its last dock, defaulting right.
    const eff: DockSide = side ?? s.panels.dockSide[id] ?? 'right'
    if (eff === (s.panels.dockSide[id] ?? 'right') && !s.panels.floating[id]) {
      const panels = {
        ...s.panels,
        // An explicit side assignment must be recorded so generic dock healing
        // keeps the panel where it was placed: a cluster's home is not a dock
        // tab, and a panel whose defaultDock is not right (e.g. Color defaults
        // left) would otherwise be healed back to its default rail.
        dockSide: (isToolClusterPanelId(id) || side !== undefined)
          ? { ...s.panels.dockSide, [id]: eff }
          : s.panels.dockSide,
        rightTab: eff === 'right' ? id : s.panels.rightTab,
        photoshopInspector: withPhotoshopInspectorTab(s.panels.photoshopInspector, id, eff === 'right' ? s.workspacePreset : 'classic'),
        leftTab: eff === 'left' ? id : s.panels.leftTab,
        leftOpen: eff === 'left' ? true : s.panels.leftOpen,
        topOrder: eff === 'top' && !s.panels.topOrder.includes(id)
          ? [...s.panels.topOrder, id]
          : s.panels.topOrder,
      }
      persistPanelLayout(panels)
      return { panels }
    }
    const floating = { ...s.panels.floating }
    delete floating[id]
    const panels = {
      ...s.panels,
      floating,
      dockSide: { ...s.panels.dockSide, [id]: eff },
      rightTab: eff === 'right' ? id : s.panels.rightTab,
      photoshopInspector: withPhotoshopInspectorTab(s.panels.photoshopInspector, id, eff === 'right' ? s.workspacePreset : 'classic'),
      leftTab: eff === 'left' ? id : s.panels.leftTab,
      leftOpen: eff === 'left' ? true : s.panels.leftOpen,
      topOrder: eff === 'top'
        ? (s.panels.topOrder.includes(id) ? s.panels.topOrder : [...s.panels.topOrder, id])
        : s.panels.topOrder.filter(tid => tid !== id),
    }
    persistPanelLayout(panels)
    return { panels }
  }),

  homePanel: (id) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    const floating = { ...s.panels.floating }
    delete floating[id]
    const dockSide = { ...s.panels.dockSide }
    delete dockSide[id]
    // A toolbox cluster's home is the Paint ribbon / Groups menu, not a dock
    // tab. Remove it from every inspector stack so returning it home cannot
    // leave a duplicate copy behind in the right dock.
    let inspector = s.panels.photoshopInspector
    if (isToolClusterPanelId(id)) {
      const without = (ids: string[]) => ids.filter(tab => tab !== id)
      inspector = normalizePhotoshopInspector({
        ...inspector,
        upperTabs: without(inspector.upperTabs),
        lowerTabs: without(inspector.lowerTabs),
        sideTabs: without(inspector.sideTabs),
        sideLowerTabs: without(inspector.sideLowerTabs),
      }, isInspectorPreset(s.workspacePreset) ? s.workspacePreset : null)
    }
    const panels = {
      ...s.panels,
      floating,
      dockSide,
      photoshopInspector: inspector,
      rightTab: s.panels.rightTab === id ? (inspector.lowerTab || 'layers') : s.panels.rightTab,
      leftTab: s.panels.leftTab === id ? '' : s.panels.leftTab,
      topOrder: s.panels.topOrder.filter(tid => tid !== id),
    }
    persistPanelLayout(panels)
    return { panels }
  }),

  revealPanel: (id) => {
    const state = get()
    const cluster = toolClusterIdFromPanelId(id)
    // Toolbox clusters have no permanent dock tab; revealing one at home
    // floats it so Window → Selection Tools is a useful command.
    if (cluster && !state.panels.floating[id] && !state.panels.dockSide[id]) {
      if (state.workspaceLayoutLocks[state.workspacePreset].panels) return
      get().floatPanel(id, TOOL_CLUSTER_MAP[cluster].defaultFloat)
      return
    }
    set(s => {
      if (isInspectorPreset(s.workspacePreset) && s.workspaceLayoutLocks[s.workspacePreset].panels &&
          ![...s.panels.photoshopInspector.upperTabs, ...s.panels.photoshopInspector.lowerTabs,
            ...s.panels.photoshopInspector.sideTabs, ...s.panels.photoshopInspector.sideLowerTabs].includes(id) &&
          (s.panels.dockSide[id] ?? 'right') === 'right') return {}
      if (s.panels.floating[id]) {
        const r = s.panels.floating[id]
        if (r.z === s.panels.zTop) return {}
        const z = s.panels.zTop + 1
        const panels = { ...s.panels, floating: { ...s.panels.floating, [id]: { ...r, z } }, zTop: z }
        persistPanelLayout(panels)
        return { panels }
      }
      // Native workspace modules are already visible at home until the user
      // explicitly docks/floats them; revealing one should not move it right.
      if (isNativePanelId(id) && !s.panels.dockSide[id]) return {}
      const side: DockSide = s.panels.dockSide[id] ?? 'right'
      if (HORIZONTAL_DOCKS.includes(side)) return {} // horizontal strips show their panels side by side
      const panels = {
        ...s.panels,
        rightTab: side === 'right' ? id : s.panels.rightTab,
        photoshopInspector: withPhotoshopInspectorTab(s.panels.photoshopInspector, id, side === 'right' ? s.workspacePreset : 'classic'),
        leftTab: side === 'left' ? id : s.panels.leftTab,
        leftOpen: side === 'left' ? true : s.panels.leftOpen,
      }
      persistPanelLayout(panels)
      return { panels }
    })
  },

  movePanel: (id, x, y) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels || s.pinnedPanels.includes(id)) return {}
    const r = s.panels.floating[id]
    if (!r) return {}
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800
    const panels = {
      ...s.panels,
      floating: {
        ...s.panels.floating,
        [id]: { ...r, x: clampNum(x, -r.w + 80, Math.max(-r.w + 80, vw - 80)), y: clampNum(y, 48, Math.max(48, vh - 60)) },
      },
    }
    persistPanelLayout(panels)
    return { panels }
  }),

  resizePanel: (id, w, h) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels || s.pinnedPanels.includes(id)) return {}
    const r = s.panels.floating[id]
    if (!r) return {}
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800
    const panels = {
      ...s.panels,
      floating: {
        ...s.panels.floating,
        [id]: { ...r, w: clampNum(w, 180, Math.max(180, vw)), h: clampNum(h, 100, Math.max(100, vh)) },
      },
    }
    persistPanelLayout(panels)
    return { panels }
  }),

  setPanelRect: (id, next) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels || s.pinnedPanels.includes(id)) return {}
    const r = s.panels.floating[id]
    if (!r) return {}
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800
    const w = clampNum(next.w, 180, Math.max(180, vw))
    const h = clampNum(next.h, 100, Math.max(100, vh))
    const x = clampNum(next.x, -w + 80, Math.max(-w + 80, vw - 80))
    const y = clampNum(next.y, 48, Math.max(48, vh - 60))
    const panels = {
      ...s.panels,
      floating: { ...s.panels.floating, [id]: { ...r, x, y, w, h } },
    }
    persistPanelLayout(panels)
    return { panels }
  }),

  focusPanel: (id) => set(s => {
    const r = s.panels.floating[id]
    if (!r || r.z === s.panels.zTop) return {}
    const z = s.panels.zTop + 1
    const panels = { ...s.panels, floating: { ...s.panels.floating, [id]: { ...r, z } }, zTop: z }
    persistPanelLayout(panels)
    return { panels }
  }),

  collapsePanel: (id, collapsed) => set(s => {
    const r = s.panels.floating[id]
    if (!r) return {}
    const panels = { ...s.panels, floating: { ...s.panels.floating, [id]: { ...r, collapsed } } }
    persistPanelLayout(panels)
    return { panels }
  }),

  setDockWidth: (px) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    const dockWidth = clampNum(Math.round(px), DOCK_WIDTH_MIN, DOCK_WIDTH_MAX)
    if (dockWidth === s.panels.dockWidth && s.panels.dockWidthManual) return {}
    const panels = { ...s.panels, dockWidth, dockWidthManual: true }
    persistPanelLayout(panels)
    return { panels }
  }),

  setLeftDockWidth: (px) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    const leftWidth = clampNum(Math.round(px), DOCK_WIDTH_MIN, DOCK_WIDTH_MAX)
    if (leftWidth === s.panels.leftWidth && s.panels.leftWidthManual) return {}
    const panels = { ...s.panels, leftWidth, leftWidthManual: true }
    persistPanelLayout(panels)
    return { panels }
  }),

  resetDockWidthAuto: () => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    if (!s.panels.dockWidthManual) return {}
    const panels = { ...s.panels, dockWidthManual: false }
    persistPanelLayout(panels)
    return { panels }
  }),

  resetLeftDockWidthAuto: () => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    if (!s.panels.leftWidthManual) return {}
    const panels = { ...s.panels, leftWidthManual: false }
    persistPanelLayout(panels)
    return { panels }
  }),

  // Size overrides are tied to a specific strip. Resizing top-left should
  // never force top-right or the center dock to consume the same height.
  setHorizontalDockHeight: (side, px) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    if (!HORIZONTAL_DOCKS.includes(side) || !Number.isFinite(px)) return {}
    const height = clampNum(Math.round(px), TOP_HEIGHT_MIN, TOP_HEIGHT_MAX)
    if (s.panels.dockHeights[side] === height) return {}
    const panels = { ...s.panels, dockHeights: { ...s.panels.dockHeights, [side]: height } }
    persistPanelLayout(panels)
    return { panels }
  }),

  resetHorizontalDockHeight: (side) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    if (s.panels.dockHeights[side] === undefined) return {}
    const dockHeights = { ...s.panels.dockHeights }
    delete dockHeights[side]
    const panels = { ...s.panels, dockHeights }
    persistPanelLayout(panels)
    return { panels }
  }),

  resetPanelLayout: () => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].panels) return {}
    const panels = isInspectorPreset(s.workspacePreset)
      ? presetPanelState(s.workspacePreset, defaultPanelState())
      : defaultPanelState()
    persistPanelLayout(panels)
    saveWorkspaceRecord(s.workspacePreset, panels, s.toolbarLayout)
    return { panels }
  }),
  setViewPref: (key: 'showRulers' | 'showGuides' | 'snapGuides' | 'showGrid' | 'snapGrid' | 'showGridLabels' | 'showPixelGrid' | 'rulerUnits', value: boolean | 'px' | 'in' | 'cm' | 'mm') => set(s => {
    const view = { ...s.view, [key]: value }
    try { localStorage.setItem('zphoto-view-prefs', JSON.stringify(view)) } catch { /* noop */ }
    return { view }
  }),

  setGridSize: (px) => set(s => {
    const view = { ...s.view, gridSize: Math.max(0, Math.round(px)) }
    try { localStorage.setItem('zphoto-view-prefs', JSON.stringify(view)) } catch { /* noop */ }
    return { view }
  }),

  // ---- customizable shortcuts + toolbar (TASK 17) ----
  restorePersonalShortcutBackup: () => set(() => {
    const backup = loadPersonalShortcutBackup()
    if (!backup) return {}
    persistShortcutOverrides(backup)
    const profiles = loadShortcutProfiles()
    profiles[useEditorStore.getState().workspacePreset] = { ...backup }
    persistShortcutProfiles(profiles)
    return { shortcutOverrides: backup, shortcutBackupAvailable: true }
  }),

  setShortcutOverride: (id, combo) => set(s => {
    const overrides = { ...s.shortcutOverrides }
    if (combo === null) {
      // A row-level reset returns to this application's factory binding,
      // not the generic classic-tool key when a workspace has its own map.
      const workspaceDefault = defaultWorkspaceShortcutProfile(s.workspacePreset)[id]
      if (workspaceDefault) overrides[id] = workspaceDefault
      else delete overrides[id]
    } else {
      overrides[id] = combo
    }
    persistShortcutOverrides(overrides)
    const profiles = loadShortcutProfiles()
    profiles[s.workspacePreset] = { ...overrides }
    persistShortcutProfiles(profiles)
    return { shortcutOverrides: overrides }
  }),

  resetShortcutOverrides: () => set(() => {
    try { localStorage.removeItem(SHORTCUTS_KEY) } catch { /* noop */ }
    return { shortcutOverrides: {} }
  }),

  resetWorkspaceShortcutProfile: () => set(s => {
    const defaults = defaultWorkspaceShortcutProfile(s.workspacePreset)
    const profiles = loadShortcutProfiles()
    profiles[s.workspacePreset] = { ...defaults }
    persistShortcutProfiles(profiles)
    persistShortcutOverrides(defaults)
    return { shortcutOverrides: defaults }
  }),

  setToolbarLayout: (layout) => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].tools) return {}
    // Handle both legacy (ToolbarSection[]) and new (ToolbarLayout) formats
    let toolbarLayout: ToolbarLayout | null = null
    if (layout) {
      if (Array.isArray(layout)) {
        const clean = sanitizeToolbarLayout(layout)
        toolbarLayout = clean.length ? { mode: 'rail', sections: clean } : null
      } else {
        const clean = sanitizeToolbarLayout(layout.sections)
        toolbarLayout = clean.length ? { ...layout, sections: clean } : null
      }
    }
    persistToolbarLayout(toolbarLayout)
    saveWorkspaceRecord(s.workspacePreset, s.panels, toolbarLayout)
    return { toolbarLayout }
  }),

  resetToolbarLayout: () => set(s => {
    if (s.workspaceLayoutLocks[s.workspacePreset].tools) return {}
    try { localStorage.removeItem(TOOLBAR_KEY) } catch { /* noop */ }
    saveWorkspaceRecord(s.workspacePreset, s.panels, null)
    return { toolbarLayout: null }
  }),

  // ---- timeline actions (Task 9-c) ----
  setTimelineFrame: (i) => {
    const doc = engine.activeDoc
    const n = doc?.frames?.length ?? 0
    if (!n) return
    const idx = clampNum(Math.round(i), 0, n - 1)
    engine.applyFrameToLayers(idx)
    set({ timelineActiveFrame: idx })
  },

  toggleTimelinePlay: () => {
    const s = get()
    const n = engine.activeDoc?.frames?.length ?? 0
    if (!n) { if (s.timelinePlaying) s.stopTimeline(); return }
    if (s.timelinePlaying) {
      s.stopTimeline()
    } else {
      set({ timelinePlaying: true })
      scheduleTimelineStep()
    }
  },

  timelineNext: () => {
    const s = get()
    const n = engine.activeDoc?.frames?.length ?? 0
    if (!n) return
    s.setTimelineFrame((s.timelineActiveFrame + 1) % n)
    if (s.timelinePlaying) scheduleTimelineStep()
  },

  timelinePrev: () => {
    const s = get()
    const n = engine.activeDoc?.frames?.length ?? 0
    if (!n) return
    s.setTimelineFrame((s.timelineActiveFrame - 1 + n) % n)
    if (s.timelinePlaying) scheduleTimelineStep()
  },

  toggleTimelineLoop: () => set(s => ({ timelineLoop: !s.timelineLoop })),

  stopTimeline: () => {
    clearTimelineTimer()
    set({ timelinePlaying: false })
  },

  syncFromEngine: () => {
    const doc = engine.activeDoc
    const frameCount = doc?.frames?.length ?? 0
    if (!frameCount && get().timelinePlaying) clearTimelineTimer()
    set(s => ({
      docs: engine.docs.map(d => ({ id: d.id, name: d.name, width: d.width, height: d.height, dirty: d.dirty })),
      activeDocId: engine.activeDoc?.id ?? null,
      layers: doc ? doc.layers.slice().reverse().map(l => ({
        id: l.id, name: l.name, kind: l.kind, visible: l.visible, opacity: l.opacity,
        blendMode: l.blendMode, locked: l.locked, clipped: l.clipped,
        artboardId: l.artboardId,
        pdfSourcePageNumber: layerPdfSourcePageNumber(l) ?? undefined,
        hasPdfSource: l.pdfSource?.sourceFormat === 'pdf' ? true : undefined,
        hasMask: !!l.mask, maskEnabled: l.maskEnabled,
        hasVectorMask: !!l.vectorMask, vectorMaskEnabled: l.vectorMask?.enabled !== false,
        smartFilterCount: l.smartFilters?.length ?? 0,
        adjustmentType: l.adjustment?.type ?? null, hasBlendIf: !!l.blendIf, hasFx: !!l.fx,
        origin: l.origin ?? null,
        psdGroupPath: l.psdGroupPath ? [...l.psdGroupPath] : undefined,
        thumbV: l._v + l._mv,
      })) : [],
      activeLayerId: doc?.activeLayerId ?? null,
      selectedLayerIds: doc
        ? (doc.selectedLayerIds === undefined
            ? (doc.activeLayerId ? [doc.activeLayerId] : [])
            : (doc.selectedLayerIds ?? []).filter(id => doc.layers.some(l => l.id === id)))
        : [],
      historyIndex: doc?.history.index ?? -1,
      historyLabels: doc?.history.states.map(h => h.label) ?? [],
      channelView: doc?.channelView ?? 'rgb',
      channelTarget: doc?.channelTarget ?? 'composite',
      channelEditingTarget: doc?.channelEditingTarget ?? null,
      savedChannels: doc?.savedChannels.map(c => ({ id: c.id, name: c.name })) ?? [],
      hasSelection: !!doc?.selection,
      recording: engine.isRecording,
      actions: engine.actions,
      zoom: doc?.view.zoom ?? 1,
      timelineActiveFrame: frameCount ? clampNum(engine.activeFrameIndex, 0, frameCount - 1) : 0,
      timelineFrames: doc?.frames?.map(f => ({ id: f.id, name: f.name, delayMs: f.delayMs })) ?? [],
      timelinePlaying: frameCount ? s.timelinePlaying : false,
      renderTick: s.renderTick + 1,
    }))
  },
}))

// ---- timeline playback driver (Task 9-c) ---------------------------------
// A setTimeout chain (not setInterval) so each step honors the CURRENT
// frame's delayMs — delay edits take effect mid-play. All timers are module
// level and cleared on stop / doc switch, so nothing leaks.
let _timelineTimer: ReturnType<typeof setTimeout> | null = null

function clearTimelineTimer() {
  if (_timelineTimer !== null) {
    clearTimeout(_timelineTimer)
    _timelineTimer = null
  }
}

function scheduleTimelineStep() {
  clearTimelineTimer()
  const st = useEditorStore.getState()
  if (!st.timelinePlaying) return
  const frames = engine.activeDoc?.frames
  const n = frames?.length ?? 0
  if (!n) { st.stopTimeline(); return }
  const i = clampNum(st.timelineActiveFrame, 0, n - 1)
  const delay = Math.max(20, frames![i]?.delayMs ?? 100)
  _timelineTimer = setTimeout(() => {
    const s2 = useEditorStore.getState()
    const fr = engine.activeDoc?.frames
    const n2 = fr?.length ?? 0
    if (!n2) { s2.stopTimeline(); return }
    if (!s2.timelinePlaying) return
    let next = s2.timelineActiveFrame + 1
    if (next >= n2) {
      if (!s2.timelineLoop) { s2.stopTimeline(); return }
      next = 0
    }
    s2.setTimelineFrame(next)
    scheduleTimelineStep()
  }, delay)
}

// Keep the active workspace's saved template-derived layout current after EVERY
// panel mutation, including simple tab selections, floating-window movement and
// color-panel toggles. Existing per-action legacy persistence remains intact for
// migration; this avoids a stale workspace snapshot after reload or a crash.
useEditorStore.subscribe((next, previous) => {
  if (next.workspacePreset !== previous.workspacePreset ||
      next.panels !== previous.panels ||
      next.toolbarLayout !== previous.toolbarLayout) {
    saveWorkspaceRecord(next.workspacePreset, next.panels, next.toolbarLayout)
  }
})

