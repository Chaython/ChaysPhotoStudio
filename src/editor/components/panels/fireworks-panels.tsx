'use client'
// ============================================================
// Fireworks Expanded Mode inspector panels
//  · Optimize — export format/quality settings for the active document
//  · Align    — object alignment against the selection, canvas or primary object
//  · Pages    — derived Canvas/artboard/PDF-source layer tree
//  · States   — frame-animation states (Fireworks "States")
//
// These are ordinary registered panels: they can live in either inspector
// stack, float as windows, or dock in any of the shared dock positions.
// ============================================================
import { useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical,
  AlignStartHorizontal, AlignStartVertical, ChevronDown, ChevronRight, Copy, Eye, EyeOff,
  FileText, Gauge, Image as ImageIcon, Layers, Layout, Lock, Plus, Search, Settings2, Shapes,
  SlidersHorizontal, Trash2, Type, type LucideIcon,
} from 'lucide-react'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { CanvasLayerMenuContent } from '../workspace/canvas-context-menu'
import { LayerContextMenuEditor } from '../workspace/layer-context-menu-editor'
import { useLayerContextMenuPreferences } from '../workspace/use-layer-context-menu-preferences'
import type { LayerContextMenuPreferences } from '../workspace/layer-context-menu-config'
import { engine } from '../../engine/engine'
import { useEditorStore, type LayerMeta } from '../../store'
import { normalizeArtboards, partitionLayersByArtboardForDisplay, MAX_ARTBOARDS } from '../../artboards'
import { estimateOptimizedSizeBytes, optimizeSizeLabel, type OptimizeFormat } from '../../fireworks-optimize'
import { partitionLayersByPdfSourcePage } from '../../formats/pdf-page-groups'
import type { LayerSelectionModifiers } from '../../layer-selection'
import { uid } from '../../utils/canvas'
import { cn } from '@/lib/utils'

type AlignKind = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'
type AlignReference = 'selection' | 'canvas' | 'primary'

const ALIGN_ACTIONS: { kind: AlignKind; label: string; icon: typeof AlignStartVertical }[] = [
  { kind: 'left', label: 'Align left edges', icon: AlignStartVertical },
  { kind: 'hcenter', label: 'Align horizontal centers', icon: AlignCenterVertical },
  { kind: 'right', label: 'Align right edges', icon: AlignEndVertical },
  { kind: 'top', label: 'Align top edges', icon: AlignStartHorizontal },
  { kind: 'vcenter', label: 'Align vertical centers', icon: AlignCenterHorizontal },
  { kind: 'bottom', label: 'Align bottom edges', icon: AlignEndHorizontal },
]

export function OptimizePanel() {
  const tick = useEditorStore(s => s.renderTick)
  const workspacePreset = useEditorStore(s => s.workspacePreset)
  const [format, setFormat] = useState<'jpeg' | 'png' | 'gif' | 'webp'>('jpeg')
  const [quality, setQuality] = useState(80)
  const [matte, setMatte] = useState('#ffffff')
  const doc = engine.activeDoc
  void tick

  const applyOptimize = (nextFormat: OptimizeFormat, nextQuality: number) => {
    setFormat(nextFormat)
    setQuality(nextQuality)
    window.dispatchEvent(new CustomEvent('zphoto:fireworks-optimize', { detail: { format: nextFormat, quality: nextQuality } }))
  }

  const estimate = useMemo(() => {
    if (!doc) return 0
    return estimateOptimizedSizeBytes(format, quality, doc.width * doc.height)
  }, [doc, format, quality])

  const sizeLabel = optimizeSizeLabel(estimate)

  if (!doc) {
    return <div className="p-3 text-[11px] text-muted-foreground">Open a document to optimize its export.</div>
  }

  return (
    <div className="p-2.5 space-y-2.5 text-[11px]">
      <div className="flex items-center gap-1.5">
        <Gauge size={13} className="text-primary" />
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Optimize</span>
      </div>

      <label className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-muted-foreground">Format</span>
        <select
          className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-1.5 text-[11px]"
          value={format}
          onChange={event => applyOptimize(event.target.value as OptimizeFormat, quality)}
          aria-label="Optimized export format"
        >
          <option value="jpeg">JPEG</option>
          <option value="png">PNG</option>
          <option value="gif">GIF</option>
          <option value="webp">WebP</option>
        </select>
      </label>

      {(format === 'jpeg' || format === 'webp') && (
        <label className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-muted-foreground">Quality</span>
          <input
            className="min-w-0 flex-1 accent-primary"
            type="range"
            min={10}
            max={100}
            value={quality}
            onChange={event => applyOptimize(format, Number(event.target.value))}
            aria-label="Optimized export quality"
          />
          <span className="w-8 text-right tabular-nums">{quality}</span>
        </label>
      )}

      {format === 'jpeg' && (
        <label className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-muted-foreground">Matte</span>
          <input
            className="h-7 w-10 rounded border border-border bg-background p-0.5"
            type="color"
            value={matte}
            onChange={event => setMatte(event.target.value)}
            aria-label="JPEG matte color"
          />
          <span className="font-mono text-[10px] text-muted-foreground">{matte.toUpperCase()}</span>
        </label>
      )}

      <div className="flex items-center justify-between rounded border border-border/70 bg-background/50 px-2 py-1.5">
        <span className="text-muted-foreground">Estimated size</span>
        <span className="font-medium tabular-nums">{sizeLabel}</span>
      </div>

      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          className="h-7 rounded border text-[10px] hover:bg-accent"
          onClick={() => useEditorStore.getState().openDialog('export')}
        >
          Export…
        </button>
        <button
          type="button"
          className="h-7 rounded border text-[10px] hover:bg-accent"
          onClick={() => window.dispatchEvent(new CustomEvent('zphoto:fireworks-view', { detail: 'preview' }))}
        >
          Preview
        </button>
      </div>
      <div className="text-[9px] leading-relaxed text-muted-foreground">
        Optimize settings are used by the Preview and 2-Up/4-Up document views. Use Export for the full
        format and metadata controls.
      </div>
      {workspacePreset === 'fireworks' && (
        <div className="border-t pt-2 text-[9px] text-muted-foreground">
          Expanded Mode keeps this panel above History and Align, just like Fireworks CS6.
        </div>
      )}
    </div>
  )
}

export function AlignPanel() {
  const tick = useEditorStore(s => s.renderTick)
  const [reference, setReference] = useState<AlignReference>('selection')
  const doc = engine.activeDoc
  void tick
  const selected = doc ? engine.selectedLayers('view') : []
  const canAlign = !!doc && selected.length > 0

  return (
    <div className="p-2.5 space-y-2.5 text-[11px]">
      <div className="flex items-center gap-1.5">
        <AlignStartVertical size={13} className="text-primary" />
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Align</span>
      </div>

      <label className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-muted-foreground">Relative to</span>
        <select
          className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-1.5 text-[11px]"
          value={reference}
          onChange={event => setReference(event.target.value as AlignReference)}
          aria-label="Align relative to"
        >
          <option value="selection">Selection</option>
          <option value="canvas">Canvas</option>
          <option value="primary">Primary object</option>
        </select>
      </label>

      <div className="grid grid-cols-3 gap-1" role="group" aria-label="Align selected layers">
        {ALIGN_ACTIONS.map(action => {
          const Icon = action.icon
          return (
            <button
              key={action.kind}
              type="button"
              disabled={!canAlign}
              title={action.label}
              aria-label={action.label}
              className="flex h-8 items-center justify-center rounded border border-border/70 text-muted-foreground hover:border-primary/50 hover:bg-accent hover:text-foreground disabled:opacity-35"
              onClick={() => engine.alignSelected(action.kind, reference, 'view')}
            >
              <Icon size={15} />
            </button>
          )
        })}
      </div>

      <div className="rounded border border-border/70 bg-background/50 px-2 py-1.5 text-[10px] text-muted-foreground">
        {canAlign
          ? `${selected.length} object${selected.length === 1 ? '' : 's'} selected · ${reference === 'canvas' ? 'aligning to canvas' : reference === 'primary' ? 'aligning to the primary object' : 'aligning within the selection bounds'}`
          : 'Select one or more objects to align.'}
      </div>
    </div>
  )
}

type PageTreeGroupKind = 'canvas' | 'artboard' | 'excluded' | 'pdf' | 'unknown' | 'untagged'

interface PageTreeGroup {
  key: string
  label: string
  detail: string
  kind: PageTreeGroupKind
  artboardId?: string | null
  pageNumber?: number
  children: LayerMeta[]
}

/** PDF provenance occurrences never own or mutate the shared Canvas layer. */
function isReadOnlyPageTreeGroup(group: PageTreeGroup): boolean {
  return group.kind === 'pdf' || group.kind === 'untagged'
}

/** Build collision-free internal keys from user-controlled artboard/layer ids. */
function pageTreeKey(...parts: Array<string | number | null | undefined>): string {
  return JSON.stringify(parts)
}

interface PageTreeKeyOptions {
  hasChildren: boolean
  expanded: boolean
  toggle?: () => void
  activate?: () => void
}

function handlePageTreeKeyDown(
  event: ReactKeyboardEvent<HTMLElement>,
  tree: RefObject<HTMLDivElement | null>,
  options: PageTreeKeyOptions,
) {
  const rows = Array.from(tree.current?.querySelectorAll<HTMLElement>(
    '[data-page-tree-row]:not([data-page-tree-readonly="true"])',
  ) ?? [])
  const index = rows.indexOf(event.currentTarget)
  const level = Number(event.currentTarget.getAttribute('aria-level') || 1)
  const focusAt = (target: number | undefined) => {
    if (target === undefined) return
    event.preventDefault()
    rows[target]?.focus()
  }
  if (event.key === 'ArrowDown') {
    focusAt(index + 1)
    return
  }
  if (event.key === 'ArrowUp') {
    focusAt(index - 1)
    return
  }
  if (event.key === 'Home') {
    focusAt(0)
    return
  }
  if (event.key === 'End') {
    focusAt(rows.length - 1)
    return
  }
  if (event.key === 'ArrowRight' && options.hasChildren) {
    event.preventDefault()
    if (!options.expanded) options.toggle?.()
    else {
      for (let cursor = index + 1; cursor < rows.length; cursor++) {
        const childLevel = Number(rows[cursor].getAttribute('aria-level') || 1)
        if (childLevel <= level) break
        focusAt(cursor)
        break
      }
    }
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    if (options.expanded && options.hasChildren) options.toggle?.()
    else {
      for (let cursor = index - 1; cursor >= 0; cursor--) {
        const parentLevel = Number(rows[cursor].getAttribute('aria-level') || 1)
        if (parentLevel < level) {
          focusAt(cursor)
          break
        }
      }
    }
    return
  }
  if (event.key === 'Escape' && options.expanded && options.hasChildren) {
    event.preventDefault()
    options.toggle?.()
    return
  }
  if (event.key === ' ') {
    event.preventDefault()
    if (options.hasChildren) options.toggle?.()
    else options.activate?.()
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    options.activate?.()
  }
}

const PAGE_TREE_GROUP_ICONS: Record<PageTreeGroupKind, LucideIcon> = {
  canvas: ImageIcon,
  artboard: Layout,
  excluded: EyeOff,
  pdf: FileText,
  unknown: SlidersHorizontal,
  untagged: Layers,
}

const PAGE_TREE_LAYER_ICONS: Record<string, LucideIcon> = {
  text: Type,
  shape: Shapes,
  smart: Layers,
  adjustment: SlidersHorizontal,
  raster: ImageIcon,
}

interface PageTreeLayerRowProps {
  meta: LayerMeta
  selected: boolean
  primary: boolean
  renaming: boolean
  renameValue: string
  badge?: string
  onActivate(event: ReactMouseEvent<HTMLDivElement>): void
  onContextActivate(event: ReactMouseEvent<HTMLDivElement>): void
  onToggleVisibility(): void
  onStartRename(): void
  onRename(value: string): void
  onRenameCancel(): void
  onRenameChange(value: string): void
  onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void
  tabIndex: number
  onFocus(): void
  preferences: LayerContextMenuPreferences
  allowClipping: boolean
  readOnly?: boolean
  onCustomize(): void
}

function PageTreeLayerRow({
  meta, selected, primary, renaming, renameValue, badge,
  onActivate, onContextActivate, onToggleVisibility, onStartRename, onRename, onRenameCancel,
  onRenameChange, onKeyDown, tabIndex, onFocus, preferences, allowClipping, readOnly = false, onCustomize,
}: PageTreeLayerRowProps) {
  const [contextOpen, setContextOpen] = useState(false)
  const cancelRenameRef = useRef(false)
  const KindIcon = PAGE_TREE_LAYER_ICONS[meta.kind] ?? ImageIcon
  const row = (
    <div
      role="treeitem"
      data-page-tree-row
      data-page-tree-readonly={readOnly ? 'true' : undefined}
      data-layer-id={meta.id}
      aria-level={2}
      aria-selected={readOnly ? false : selected}
      aria-disabled={readOnly || undefined}
      tabIndex={readOnly ? -1 : tabIndex}
      onFocus={readOnly ? undefined : onFocus}
      onClick={readOnly ? undefined : onActivate}
      onContextMenu={readOnly
        ? event => {
            event.preventDefault()
            event.stopPropagation()
          }
        : onContextActivate}
      onDoubleClick={readOnly ? undefined : onStartRename}
      onKeyDown={readOnly ? event => event.stopPropagation() : onKeyDown}
      className={cn(
        'group/page-layer flex min-w-0 items-center gap-1.5 rounded py-1 pr-1 text-left text-[10px]',
        selected ? 'bg-primary/15 text-primary' : 'hover:bg-accent/60',
        readOnly && 'cursor-default text-muted-foreground/70',
      )}
    >
      {readOnly ? (
        <span
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground/60"
          title="Read-only PDF provenance"
          aria-label={`Read-only PDF provenance for ${meta.name}`}
        >
          <Lock size={11} />
        </span>
      ) : (
        <button
          type="button"
          className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground', meta.visible ? '' : 'opacity-45')}
          onClick={event => { event.stopPropagation(); onToggleVisibility() }}
          onDoubleClick={event => event.stopPropagation()}
          tabIndex={-1}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
          title={meta.visible ? 'Hide layer' : 'Show layer'}
          aria-label={meta.visible ? `Hide ${meta.name}` : `Show ${meta.name}`}
        >
          {meta.visible ? <Eye size={12} /> : <EyeOff size={12} />}
        </button>
      )}
      <KindIcon size={12} className={cn('shrink-0 text-muted-foreground', primary && 'text-primary')} aria-hidden />
      <div className="min-w-0 flex-1">
        {renaming ? (
          <input
            autoFocus
            value={renameValue}
            onChange={event => onRenameChange(event.target.value)}
            onFocus={() => { cancelRenameRef.current = false }}
            onBlur={() => {
              if (!cancelRenameRef.current) onRename(renameValue)
            }}
            onClick={event => event.stopPropagation()}
            onKeyDown={event => {
              event.stopPropagation()
              if (event.key === 'Enter') {
                cancelRenameRef.current = true
                onRename(renameValue)
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                cancelRenameRef.current = true
                onRenameCancel()
              }
            }}
            className="h-5 w-full rounded border bg-background px-1 text-[10px]"
            aria-label={`Rename ${meta.name}`}
          />
        ) : (
          <div className="flex min-w-0 items-center gap-1">
            <span className={cn('truncate', !meta.visible && 'text-muted-foreground/50')}>{meta.name}</span>
            {badge && <span className="shrink-0 text-[8px] text-muted-foreground">{badge}</span>}
          </div>
        )}
        <div className="truncate text-[8px] text-muted-foreground">
          {meta.kind === 'adjustment' ? meta.adjustmentType : `${meta.opacity}% · ${meta.blendMode}`}
        </div>
      </div>
    </div>
  )

  return (
    <ContextMenu onOpenChange={setContextOpen}>
      {readOnly ? row : <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>}
      {!readOnly && contextOpen && (
        <CanvasLayerMenuContent
          layerId={meta.id}
          preferences={preferences}
          onCustomize={onCustomize}
          onRename={onStartRename}
          allowOrdering={false}
          allowClipping={allowClipping}
          stackScope="view"
          structuralScope="global"
          discloseGlobalScope
        />
      )}
    </ContextMenu>
  )
}

export function PagesPanel() {
  const tick = useEditorStore(s => s.renderTick)
  const layers = useEditorStore(s => s.layers)
  const activeLayerId = useEditorStore(s => s.activeLayerId)
  const selectedLayerIds = useEditorStore(s => s.selectedLayerIds)
  const [query, setQuery] = useState('')
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(() => new Set())
  const [expandedDerivedKeys, setExpandedDerivedKeys] = useState<Set<string>>(() => new Set())
  const [searchCollapsedKeys, setSearchCollapsedKeys] = useState<Set<string>>(() => new Set())
  const [focusedTreeKey, setFocusedTreeKey] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [contextPreferences, updateContextPreferences] = useLayerContextMenuPreferences()
  const [editingContextMenu, setEditingContextMenu] = useState(false)
  const treeRef = useRef<HTMLDivElement>(null)
  const treeId = useId()
  const doc = engine.activeDoc
  void tick

  if (!doc) {
    return <div className="p-3 text-[11px] text-muted-foreground">Open a document to inspect pages and layers.</div>
  }

  const boards = normalizeArtboards(doc.artboards, doc.width, doc.height)
  const activeId = doc.activeArtboardId ?? null
  const artboardPartition = partitionLayersByArtboardForDisplay(doc.layers, boards)
  const layerMetaById = new Map(layers.map(layer => [layer.id, layer]))
  const displayMeta = (source: readonly { id: string }[]): LayerMeta[] =>
    source.flatMap(layer => {
      const meta = layerMetaById.get(layer.id)
      return meta ? [meta] : []
    })
  const pdfPartition = partitionLayersByPdfSourcePage(layers)
  const groups: PageTreeGroup[] = [{
    key: pageTreeKey('canvas'),
    label: 'Canvas',
    detail: `${doc.width}×${doc.height} · Global stack`,
    kind: 'canvas',
    children: layers,
  }]

  for (const group of artboardPartition.artboards) {
    groups.push({
      key: pageTreeKey('artboard', group.artboard.id),
      label: group.artboard.name,
      detail: `${group.artboard.width}×${group.artboard.height} · ${group.includedLayers.length} included · ${group.excludedLayers.length} excluded`,
      kind: 'artboard',
      artboardId: group.artboard.id,
      children: displayMeta(group.includedLayers),
    })
    if (group.excludedLayers.length) {
      groups.push({
        key: pageTreeKey('excluded', group.artboard.id),
        label: `Excluded from ${group.artboard.name}`,
        detail: `${group.excludedLayers.length} layers · Not included in this artboard`,
        kind: 'excluded',
        artboardId: group.artboard.id,
        children: displayMeta(group.excludedLayers),
      })
    }
  }
  if (artboardPartition.staleLayers.length) {
    groups.push({
      key: pageTreeKey('stale'),
      label: 'Stale artboard assignments',
      detail: `${artboardPartition.staleLayers.length} layers · Missing artboard`,
      kind: 'unknown',
      children: displayMeta(artboardPartition.staleLayers),
    })
  }

  // PDF source pages are read-only provenance. They never replace the Canvas
  // or artboard branches and never become independent editable page stacks.
  if (pdfPartition.sourcePages.length || pdfPartition.untaggedPdfLayers.length) {
    for (const sourcePage of pdfPartition.sourcePages) {
      groups.push({
        key: pageTreeKey('pdf', sourcePage.pageNumber),
        label: `PDF source page ${sourcePage.pageNumber}`,
        detail: `Read-only provenance · ${sourcePage.layers.length} layers`,
        kind: 'pdf',
        pageNumber: sourcePage.pageNumber,
        children: sourcePage.layers,
      })
    }
    if (pdfPartition.untaggedPdfLayers.length) {
      groups.push({
        key: pageTreeKey('untagged'),
        label: 'Untagged PDF layers',
        detail: `${pdfPartition.untaggedPdfLayers.length} layers · No source page`,
        kind: 'untagged',
        children: pdfPartition.untaggedPdfLayers,
      })
    }
  }

  const normalizedQuery = query.trim().toLowerCase()
  const visibleGroups = groups.flatMap(group => {
    if (!normalizedQuery) return [group]
    const groupMatches = `${group.label} ${group.detail}`.toLowerCase().includes(normalizedQuery)
    const children = groupMatches
      ? group.children
      : group.children.filter(layer => `${layer.name} ${layer.kind}`.toLowerCase().includes(normalizedQuery))
    return groupMatches || children.length
      ? [{
          ...group,
          children,
          detail: normalizedQuery
            ? groupMatches ? `${children.length} layers` : `${children.length} matching`
            : group.detail,
        }]
      : []
  })
  const isGroupExpanded = (group: PageTreeGroup) => normalizedQuery
    ? !searchCollapsedKeys.has(group.key)
    : group.kind === 'canvas'
      ? !collapsedKeys.has(group.key)
      : expandedDerivedKeys.has(group.key)
  const focusedGroup = focusedTreeKey
    ? visibleGroups.find(group =>
        group.key === focusedTreeKey ||
        group.children.some(meta => pageTreeKey(group.key, meta.id) === focusedTreeKey))
    : undefined
  const focusedKey = focusedGroup
    ? focusedTreeKey === focusedGroup.key || !isGroupExpanded(focusedGroup)
      ? focusedGroup.key
      : focusedTreeKey
    : visibleGroups[0]?.key ?? null

  // Route mutations through the engine facade so handlers always target the
  // live document rather than a render-scoped snapshot.
  const selectArtboard = (id: string | null) => {
    engine.setActiveArtboard(id)
  }
  const toggleGroup = (key: string, kind: PageTreeGroupKind = 'canvas') => {
    const group = groups.find(candidate => candidate.key === key)
    if (group && focusedTreeKey && focusedTreeKey !== key &&
        group.children.some(meta => pageTreeKey(key, meta.id) === focusedTreeKey)) {
      // A collapsed descendant is no longer a valid roving-focus target.
      // Keep the tree on the surviving branch row instead of leaving focus on
      // an unmounted occurrence.
      setFocusedTreeKey(key)
    }
    const update = (previous: Set<string>) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    }
    if (normalizedQuery) setSearchCollapsedKeys(update)
    else if (kind === 'canvas') setCollapsedKeys(update)
    else setExpandedDerivedKeys(update)
  }
  const addArtboard = () => {
    const target = engine.activeDoc
    if (!target) return
    const current = normalizeArtboards(target.artboards, target.width, target.height)
    if (current.length >= MAX_ARTBOARDS) {
      useEditorStore.getState().pushToast('Artboard limit reached', 'error')
      return
    }
    const id = uid()
    target.artboards = [...current, {
      id, name: `Artboard ${current.length + 1}`, x: 0, y: 0, width: target.width, height: target.height,
    }]
    engine.setActiveArtboard(id, { emit: false })
    engine.pushHistory('Add Artboard', target)
    engine.emit()
  }
  const deleteArtboard = (id: string) => {
    const target = engine.activeDoc
    if (!target) return
    const next = normalizeArtboards(target.artboards, target.width, target.height).filter(board => board.id !== id)
    target.artboards = next
    const nextActive = target.activeArtboardId === id
      ? next[0]?.id ?? null
      : target.activeArtboardId ?? null
    engine.setActiveArtboard(nextActive, { emit: false })
    engine.pushHistory('Delete Artboard', target)
    engine.emit()
  }
  const activateBranchContext = (group: PageTreeGroup, preserveSelection = false) => {
    // Diagnostic and PDF occurrences belong to the shared Canvas. Only an
    // artboard occurrence changes the active derived artboard context.
    const desired = group.kind === 'artboard' ? group.artboardId ?? null : null
    if ((engine.activeDoc?.activeArtboardId ?? null) !== desired) {
      engine.setActiveArtboard(desired, { preserveSelection })
    }
  }
  const selectLayerInBranch = (
    id: string,
    group: PageTreeGroup,
    modifiers: LayerSelectionModifiers = {},
    order?: readonly string[],
  ) => {
    // PDF provenance occurrences are not editable layer rows. They are
    // completely inert: they do not change the editing context, select,
    // activate or otherwise mutate the underlying Canvas layer.
    if (isReadOnlyPageTreeGroup(group)) return
    const activeArtboardId = group.kind === 'artboard' ? group.artboardId ?? null : null
    engine.selectLayerInBranch(id, { activeArtboardId, order, ...modifiers })
  }
  const selectVisibleLayer = (
    id: string,
    event: ReactMouseEvent<HTMLDivElement>,
    order: readonly string[],
    group: PageTreeGroup,
  ) => {
    selectLayerInBranch(id, group, {
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
    }, order)
  }
  const toggleVisibility = (meta: LayerMeta, group: PageTreeGroup) => {
    const target = engine.activeDoc
    if (!target) return
    // A derived row is edited in the context of the branch that owns the
    // occurrence. Keep any cross-branch selection intact, then apply the
    // view-scope guard so an ineligible layer is never mutated indirectly.
    activateBranchContext(group, true)
    const selected = target.selectedLayerIds === undefined
      ? (target.activeLayerId ? [target.activeLayerId] : [])
      : (target.selectedLayerIds ?? [])
    const selectedSet = new Set(selected)
    if (selectedSet.has(meta.id) && selectedSet.size > 1) {
      engine.setSelectedLayerProps({ visible: !meta.visible }, 'Layer Visibility', { scope: 'view' })
    } else {
      engine.setLayerProps(meta.id, { visible: !meta.visible }, { scope: 'view' })
    }
  }
  const startRename = (occurrenceKey: string, meta: LayerMeta, group: PageTreeGroup) => {
    activateBranchContext(group, true)
    setRenaming(occurrenceKey)
    setRenameValue(meta.name)
  }
  const commitRename = (id: string, value: string, group: PageTreeGroup) => {
    const target = engine.activeDoc
    const layer = target?.layers.find(entry => entry.id === id)
    const name = value.trim()
    if (layer && name && name !== layer.name) {
      activateBranchContext(group, true)
      engine.setLayerProps(id, { name }, { label: 'Rename Layer', scope: 'view' })
    }
    setRenaming(null)
  }
  const selectedSet = new Set(selectedLayerIds)
  const groupBadge = (group: PageTreeGroup, layer: LayerMeta) => {
    if (group.kind === 'artboard') return layer.artboardId === undefined ? 'Shared' : 'Assigned'
    if (group.kind === 'excluded') {
      return layer.artboardId === group.artboardId ? 'Assigned · Excluded' : 'Shared · Excluded'
    }
    if (group.kind === 'pdf') return `PDF p. ${group.pageNumber}`
    if (group.kind === 'unknown') return layer.artboardId ? `Stale · ${layer.artboardId}` : 'Stale'
    if (group.kind === 'untagged') return 'Untagged'
    return undefined
  }

  return (
    <div className="flex h-full min-h-0 flex-col text-[11px]">
      <div className="flex items-center gap-1 border-b border-border/60 px-2 py-1.5">
        <Layers size={12} className="text-primary" />
        <span className="flex-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Pages</span>
        <button type="button" className="flex h-6 w-6 items-center justify-center rounded hover:bg-accent" title="Add artboard" aria-label="Add artboard" onClick={addArtboard}>
          <Plus size={13} />
        </button>
        <button type="button" className="flex h-6 w-6 items-center justify-center rounded hover:bg-accent" title="Manage pages and artboards" aria-label="Manage pages and artboards" onClick={() => useEditorStore.getState().openDialog('artboards')}>
          <Settings2 size={13} />
        </button>
      </div>

      <div className="flex items-center gap-1.5 border-b border-border/60 bg-panel/35 px-2 py-1.5">
        <Search size={12} className="shrink-0 text-muted-foreground" aria-hidden />
        <input
          value={query}
          onChange={event => {
            setQuery(event.target.value)
            setSearchCollapsedKeys(new Set())
          }}
          placeholder="Find layer or page…"
          aria-label="Find layer or page"
          className="h-6 min-w-0 flex-1 rounded border border-border bg-background px-2 text-[10px]"
        />
      </div>

      <div
        ref={treeRef}
        role="tree"
        aria-label="Pages and layers tree"
        aria-multiselectable="true"
        className="min-h-0 flex-1 overflow-auto zphoto-scroll p-1"
      >
        {visibleGroups.map((group, groupIndex) => {
          const GroupIcon = PAGE_TREE_GROUP_ICONS[group.kind]
          const hasChildren = group.children.length > 0
          const childOrder = group.children.map(layer => layer.id)
          const groupDomId = `${treeId}-group-${groupIndex}`
          const expanded = isGroupExpanded(group)
          const active = group.kind === 'canvas'
            ? activeId === null
            : group.kind === 'artboard' && activeId === group.artboardId
          const activateGroup = () => {
            if (group.kind === 'canvas') selectArtboard(null)
            else if (group.kind === 'artboard') selectArtboard(group.artboardId ?? null)
            else {
              // Diagnostic and PDF occurrences belong to the shared Canvas.
              activateBranchContext(group)
              toggleGroup(group.key, group.kind)
            }
          }
          return (
            <div key={group.key} className="mb-0.5">
              <div
                role="treeitem"
                data-page-tree-row
                aria-level={1}
                aria-expanded={hasChildren ? expanded : undefined}
                aria-owns={expanded && hasChildren ? groupDomId : undefined}
                aria-selected={active}
                tabIndex={focusedKey === group.key ? 0 : -1}
                onFocus={() => setFocusedTreeKey(group.key)}
                onKeyDown={event => handlePageTreeKeyDown(event, treeRef, {
                  hasChildren,
                  expanded,
                  toggle: () => toggleGroup(group.key, group.kind),
                  activate: activateGroup,
                })}
                className={cn(
                  'group/page flex min-w-0 items-center gap-1 rounded px-1 py-1',
                  active ? 'bg-primary/15 text-primary' : 'hover:bg-accent',
                )}
              >
                <button
                  type="button"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground disabled:opacity-25"
                  onClick={event => { event.stopPropagation(); toggleGroup(group.key, group.kind) }}
                  tabIndex={-1}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
                  disabled={!hasChildren}
                  aria-label={expanded ? `Collapse ${group.label}` : `Expand ${group.label}`}
                  aria-hidden={!hasChildren}
                >
                  {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
                <button
                  type="button"
                  onClick={activateGroup}
                  tabIndex={-1}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  aria-label={group.kind === 'artboard' ? `Activate artboard ${group.label}` : group.label}
                >
                  <GroupIcon size={12} className="shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 truncate">{group.label}</span>
                  {active && (
                    <span className="shrink-0 text-[8px] uppercase tracking-wide text-primary">
                      {group.kind === 'canvas' ? 'Active canvas' : 'Active artboard'}
                    </span>
                  )}
                  <span className="ml-auto shrink-0 text-[8px] text-muted-foreground">{group.detail}</span>
                </button>
                {group.kind === 'artboard' && (
                  <button
                    type="button"
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 hover:bg-destructive/15 hover:text-destructive focus-visible:opacity-100 group-hover/page:opacity-100"
                    title={`Delete ${group.label}`}
                    aria-label={`Delete ${group.label}`}
                    onClick={event => { event.stopPropagation(); deleteArtboard(group.artboardId!) }}
                    tabIndex={-1}
                    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
                  >
                    <Trash2 size={10} />
                  </button>
                )}
              </div>

              {expanded && hasChildren && (
                <div
                  id={groupDomId}
                  role="group"
                  aria-label={`${group.label} layers`}
                  className="ml-3 border-l border-border/40 pl-1.5"
                >
                  {group.children.map(meta => {
                    const occurrenceKey = pageTreeKey(group.key, meta.id)
                    return (
                      <PageTreeLayerRow
                        key={occurrenceKey}
                        meta={meta}
                        selected={!isReadOnlyPageTreeGroup(group) && selectedSet.has(meta.id)}
                        primary={!isReadOnlyPageTreeGroup(group) && meta.id === activeLayerId}
                        renaming={renaming === occurrenceKey}
                        renameValue={renameValue}
                        badge={groupBadge(group, meta)}
                        onActivate={event => selectVisibleLayer(meta.id, event, childOrder, group)}
                        onContextActivate={() => {
                          // Preserve a complete cross-branch multi-selection so
                          // the context menu acts on the same set the user
                          // selected before the branch context changed.
                          activateBranchContext(group, true)
                          if (!isReadOnlyPageTreeGroup(group)) engine.focusLayerFromContextMenu(meta.id)
                        }}
                        onToggleVisibility={() => toggleVisibility(meta, group)}
                        onStartRename={() => startRename(occurrenceKey, meta, group)}
                        onRename={value => commitRename(meta.id, value, group)}
                        onRenameCancel={() => setRenaming(null)}
                        onRenameChange={setRenameValue}
                        onKeyDown={event => handlePageTreeKeyDown(event, treeRef, {
                          hasChildren: false,
                          expanded: false,
                          activate: () => selectLayerInBranch(meta.id, group, {
                            shiftKey: event.shiftKey,
                            ctrlKey: event.ctrlKey,
                            metaKey: event.metaKey,
                          }, childOrder),
                        })}
                        tabIndex={focusedKey === occurrenceKey ? 0 : -1}
                        onFocus={() => setFocusedTreeKey(occurrenceKey)}
                        preferences={contextPreferences}
                        allowClipping={group.kind === 'canvas'}
                        readOnly={isReadOnlyPageTreeGroup(group)}
                        onCustomize={() => setEditingContextMenu(true)}
                      />
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
        {!visibleGroups.length && (
          <div className="px-2 py-3 text-center text-[10px] text-muted-foreground">No pages or layers match this search.</div>
        )}
      </div>

      <div className="border-t border-border/50 px-2 py-1.5 text-[8px] leading-relaxed text-muted-foreground">
        These are views of the shared Layers stack. Duplicate and Delete act on the global stack; they do not create page-local copies. Reorder or assign layers from the Layers panel.
      </div>

      <LayerContextMenuEditor
        open={editingContextMenu}
        onOpenChange={setEditingContextMenu}
        preferences={contextPreferences}
        onChange={updateContextPreferences}
      />
    </div>
  )
}

export function StatesPanel() {
  const frames = useEditorStore(s => s.timelineFrames)
  const active = useEditorStore(s => s.timelineActiveFrame)
  const setTimelineFrame = useEditorStore(s => s.setTimelineFrame)
  const doc = engine.activeDoc

  if (!doc) return <div className="p-3 text-[11px] text-muted-foreground">Open a document to manage states.</div>

  const ensure = () => {
    engine.ensureFrames()
  }
  const addState = (mode: 'duplicate' | 'empty') => {
    if (!doc.frames?.length) {
      engine.ensureFrames()
    }
    const index = engine.addFrame(mode)
    if (index >= 0) setTimelineFrame(index)
  }

  return (
    <div className="flex h-full min-h-0 flex-col text-[11px]">
      <div className="flex items-center gap-1 border-b border-border/60 px-2 py-1.5">
        <Copy size={12} className="text-primary" />
        <span className="flex-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">States</span>
        <button type="button" className="flex h-6 w-6 items-center justify-center rounded hover:bg-accent" title="Add state from the current appearance" aria-label="Add state" onClick={() => addState('duplicate')}>
          <Plus size={13} />
        </button>
        <button
          type="button"
          className="flex h-6 w-6 items-center justify-center rounded hover:bg-accent disabled:opacity-35"
          title="Delete the active state"
          aria-label="Delete the active state"
          disabled={frames.length <= 1}
          onClick={() => engine.deleteFrame(active)}
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto zphoto-scroll p-1">
        {frames.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-5 text-center">
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              States capture the visibility and appearance of the layer stack for rollovers and animation.
            </p>
            <button type="button" className="h-7 rounded border px-2 text-[10px] hover:bg-accent" onClick={ensure}>
              Create State 1
            </button>
          </div>
        ) : frames.map((frame, index) => (
          <button
            key={frame.id}
            type="button"
            onClick={() => setTimelineFrame(index)}
            aria-pressed={index === active}
            className={cn(
              'flex w-full items-center gap-2 rounded px-1.5 py-1 text-left',
              index === active ? 'bg-primary/15 text-primary' : 'hover:bg-accent',
            )}
          >
            <span className="w-5 shrink-0 text-[9px] text-muted-foreground">{index + 1}</span>
            <span className="min-w-0 flex-1 truncate">{frame.name}</span>
            <span className="text-[9px] tabular-nums text-muted-foreground">{frame.delayMs} ms</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1 border-t border-border/60 p-1">
        <button type="button" className="h-6 flex-1 rounded border text-[9px] hover:bg-accent" onClick={() => addState('duplicate')}>
          Duplicate State
        </button>
        <button type="button" className="h-6 flex-1 rounded border text-[9px] hover:bg-accent" onClick={() => addState('empty')}>
          Blank State
        </button>
      </div>
    </div>
  )
}
