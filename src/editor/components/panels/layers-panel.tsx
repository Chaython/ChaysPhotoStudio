'use client'
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import * as Icons from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Input } from '@/components/ui/input'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { CanvasLayerMenuContent } from '../workspace/canvas-context-menu'
import { LayerContextMenuEditor } from '../workspace/layer-context-menu-editor'
import { useLayerContextMenuPreferences } from '../workspace/use-layer-context-menu-preferences'
import type { LayerContextMenuPreferences } from '../workspace/layer-context-menu-config'
import { BLEND_MODES } from '../../constants/tools'
import { useEditorStore, type LayerMeta } from '../../store'
import { engine } from '../../engine/engine'
import { prepareLayer } from '../../engine/document'
import type { BlendMode } from '../../types'
import type { Artboard } from '../../artboards'
import { cn } from '@/lib/utils'
import { ADJUSTMENT_ICONS } from '../../constants/tools'
import { FancyScroll } from '@/components/ui/fancy-scroll'

/** Sentinel for the "layer belongs to no artboard" option.
 *
 * Radix's Select rejects an empty item value, so the option cannot use
 * `value=""` like the native <select> controls elsewhere do. */
const ALL_ARTBOARDS_VALUE = '__all_artboards__'
const MISSING_ARTBOARD_VALUE = '__missing_artboard__'

export function LayersPanel() {
  const layers = useEditorStore(s => s.layers)
  const activeLayerId = useEditorStore(s => s.activeLayerId)
  const selectedLayerIds = useEditorStore(s => s.selectedLayerIds)
  const alignTo = useEditorStore(s => (s.toolOptions.move?.alignTo ?? 'selection') as 'selection' | 'canvas' | 'primary')
  const tick = useEditorStore(s => s.renderTick)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [query, setQuery] = useState('')
  const [kindFilter, setKindFilter] = useState('all')
  const [contextPreferences, updateContextPreferences] = useLayerContextMenuPreferences()
  const [editingContextMenu, setEditingContextMenu] = useState(false)
  const [gradientMeshRowInterval, setGradientMeshRowInterval] = useState(-1)
  const [gradientMeshColumnInterval, setGradientMeshColumnInterval] = useState(-1)
  const dragId = useRef<string | null>(null)
  const [dragOverArtboard, setDragOverArtboard] = useState<string | null>(null)
  const soloBackup = useRef<Record<string, boolean> | null>(null)

  const doc = engine.activeDoc
  const activeLayer = doc?.layers.find(l => l.id === activeLayerId)
  const activeGradientMesh = activeLayer?.kind === 'shape' ? activeLayer.shape?.gradientMesh : undefined
  const selectedMeshRowInterval = activeGradientMesh
    ? Math.max(0, Math.min(activeGradientMesh.rows - 2, gradientMeshRowInterval < 0 ? Math.floor((activeGradientMesh.rows - 1) / 2) : gradientMeshRowInterval))
    : 0
  const selectedMeshColumnInterval = activeGradientMesh
    ? Math.max(0, Math.min(activeGradientMesh.columns - 2, gradientMeshColumnInterval < 0 ? Math.floor((activeGradientMesh.columns - 1) / 2) : gradientMeshColumnInterval))
    : 0
  const activeLivePaint = activeLayer?.kind === 'shape' ? activeLayer.shape?.vectorPaint : undefined
  const activeLivePaintLayerId = activeLivePaint ? activeLayer?.id : undefined
  const activeLivePaintLocked = activeLivePaint ? !!activeLayer?.locked : true
  const artboards = doc?.artboards ?? []
  const selectedSet = new Set(selectedLayerIds)
  const selectedLayers = doc?.layers.filter(l => selectedSet.has(l.id)) ?? []

  const idxOf = (metaId: string) => layers.findIndex(l => l.id === metaId) // display index (0=top)
  const q = query.trim().toLowerCase()
  const visibleLayers = layers.filter(l => (kindFilter === 'all' || l.kind === kindFilter) && (!q || l.name.toLowerCase().includes(q)))

  const setActive = (id: string, e: ReactMouseEvent) => {
    if (!doc) return
    engine.selectLayerInView(id, {
      order: visibleLayers.map(layer => layer.id), // visible display order: top → bottom
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
    })
  }

  // Right-click targets the row under the pointer, not a previously
  // active layer. Preserve multi-selection if the target is already selected.
  const activateContextLayer = (id: string) => engine.focusLayerFromContextMenu(id)

  const reorder = (id: string, displayIdx: number) => {
    // display index 0 = top → array index = len-1-displayIdx
    if (!doc) return
    if (doc.selectedLayerIds?.includes(id) && doc.selectedLayerIds.length > 1) {
      engine.reorderSelectedLayersAt(id, { scope: 'global' })
      return
    }
    const arrIdx = doc.layers.length - 1 - displayIdx
    engine.reorderLayer(id, arrIdx, { scope: 'global' })
  }

  const toggleSolo = (id: string) => {
    if (!doc) return
    const backup = soloBackup.current
    if (backup) {
      for (const l of doc.layers) if (l.id in backup) engine.applyLayerVisibility(l, backup[l.id], false)
      soloBackup.current = null
      engine.pushHistory('Restore Layer Visibility')
      engine.emit()
      return
    }
    soloBackup.current = Object.fromEntries(doc.layers.map(l => [l.id, l.visible]))
    const soloIds = selectedSet.has(id) && selectedSet.size > 1 ? selectedSet : new Set([id])
    for (const l of doc.layers) engine.applyLayerVisibility(l, soloIds.has(l.id), false)
    engine.pushHistory('Solo Layer')
    engine.emit()
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* blend + opacity row */}
      <div className="flex items-center gap-2 p-2 border-b text-[11px]">
        <Icons.Blend size={12} className="text-muted-foreground shrink-0" aria-hidden />
        <span className="text-muted-foreground shrink-0">Blend</span>
        <Select
          value={activeLayer?.blendMode ?? 'normal'}
          onValueChange={v => {
            const targets = selectedLayers.length ? selectedLayers : (activeLayer ? [activeLayer] : [])
            if (targets.length) engine.setSelectedLayerProps({ blendMode: v as BlendMode }, 'Layer Blend Modes', { scope: 'global' })
          }}
        >
          <SelectTrigger className="h-6! flex-1 px-1.5 py-0.5 text-[11px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="z-50 max-h-64">
            {BLEND_MODES.map(b => (
              <SelectItem key={b.value} value={b.value} className="text-[11px]">{b.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2 px-2 py-1.5 border-b text-[11px]">
        <Icons.Droplet size={12} className="text-muted-foreground shrink-0" aria-hidden />
        <span className="text-muted-foreground shrink-0 w-12">Opacity</span>
        <Slider
          value={[activeLayer?.opacity ?? 100]}
          min={0}
          max={100}
          step={1}
          onValueChange={v => {
            const targets = selectedLayers.length ? selectedLayers : (activeLayer ? [activeLayer] : [])
            if (targets.length) engine.setSelectedLayerProps({ opacity: v[0] }, 'Layer Opacities', { history: false, scope: 'global' })
          }}
          onValueCommit={() => {
            if (selectedLayers.length || activeLayer) engine.pushHistory(selectedLayers.length > 1 ? 'Layer Opacities' : 'Layer Opacity')
          }}
          className="flex-1"
        />
        <span className="font-mono w-9 text-right">{Math.round(activeLayer?.opacity ?? 100)}%</span>
      </div>

      {activeLayer?.kind === 'shape' && activeLayer.shape && !activeLayer.shape.vectorPaint && !activeGradientMesh && (
        <div className="border-b px-2 py-1.5">
          <button
            className="w-full rounded border border-border px-2 py-1 text-[10px] hover:bg-accent disabled:opacity-40"
            disabled={activeLayer.locked}
            onClick={() => engine.createGradientMesh(activeLayer.id, 3, 3, 'global')}
            title="Add a 3 × 3 editable color mesh to this vector shape."
          >
            Create Gradient Mesh
          </button>
        </div>
      )}

      {activeGradientMesh && activeLayer && (
        <div className="border-b px-2 py-2 space-y-1.5" aria-label="Gradient mesh nodes">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium">Gradient Mesh</span>
            <span className="text-[9px] text-muted-foreground">{activeGradientMesh.rows} × {activeGradientMesh.columns} nodes</span>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1">
            <Select
              value={String(selectedMeshRowInterval)}
              onValueChange={value => setGradientMeshRowInterval(Number(value))}
              disabled={activeGradientMesh.rows >= 12}
            >
              <SelectTrigger className="h-7 px-1.5 text-[9px]" aria-label="Choose row interval to subdivide">
                <SelectValue placeholder="Row interval" />
              </SelectTrigger>
              <SelectContent className="z-50">
                {Array.from({ length: activeGradientMesh.rows - 1 }, (_, index) => (
                  <SelectItem key={index} value={String(index)} className="text-[10px]">
                    Between rows {index + 1}–{index + 2}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button
              className="rounded border border-border px-2 py-1 text-[9px] hover:bg-accent disabled:opacity-40"
              disabled={activeLayer.locked || activeGradientMesh.rows >= 12}
              onClick={() => engine.insertGradientMeshRow(activeLayer.id, selectedMeshRowInterval, 'global')}
            >+ Insert Row</button>
            <Select
              value={String(selectedMeshColumnInterval)}
              onValueChange={value => setGradientMeshColumnInterval(Number(value))}
              disabled={activeGradientMesh.columns >= 12}
            >
              <SelectTrigger className="h-7 px-1.5 text-[9px]" aria-label="Choose column interval to subdivide">
                <SelectValue placeholder="Column interval" />
              </SelectTrigger>
              <SelectContent className="z-50">
                {Array.from({ length: activeGradientMesh.columns - 1 }, (_, index) => (
                  <SelectItem key={index} value={String(index)} className="text-[10px]">
                    Between columns {index + 1}–{index + 2}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button
              className="rounded border border-border px-2 py-1 text-[9px] hover:bg-accent disabled:opacity-40"
              disabled={activeLayer.locked || activeGradientMesh.columns >= 12}
              onClick={() => engine.insertGradientMeshColumn(activeLayer.id, selectedMeshColumnInterval, 'global')}
            >+ Insert Column</button>
            <button
              className="rounded border border-border px-1.5 py-1 text-[9px] hover:bg-accent disabled:opacity-40"
              disabled={activeLayer.locked || activeGradientMesh.rows <= 2}
              onClick={() => engine.removeGradientMeshRow(activeLayer.id, 'global')}
            >− Remove Row</button>
            <button
              className="rounded border border-border px-1.5 py-1 text-[9px] hover:bg-accent disabled:opacity-40"
              disabled={activeLayer.locked || activeGradientMesh.columns <= 2}
              onClick={() => engine.removeGradientMeshColumn(activeLayer.id, 'global')}
            >− Remove Column</button>
          </div>
          <div className="max-h-48 overflow-y-auto space-y-1">
            <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_2.75rem_2.75rem_2.5rem] items-center gap-1 text-[9px] text-muted-foreground">
              <span />
              <span>Color</span>
              <span className="text-center">X %</span>
              <span className="text-center">Y %</span>
              <span className="text-center">Alpha</span>
            </div>
            {activeGradientMesh.nodes.map((node, index) => (
              <div key={index} className="grid grid-cols-[1.5rem_minmax(0,1fr)_2.75rem_2.75rem_2.5rem] items-center gap-1 text-[10px]">
                <span className="text-muted-foreground">#{index + 1}</span>
                <Input
                  type="color"
                  value={node.color}
                  disabled={activeLayer.locked}
                  aria-label={`Gradient mesh node ${index + 1} color`}
                  className="h-6 w-full cursor-pointer p-0.5"
                  onChange={event => engine.setGradientMeshNode(activeLayer.id, index, { color: event.target.value }, 'global')}
                />
                <Input
                  key={`${index}-u-${node.u}`}
                  type="number" min={-50} max={150} step={1} disabled={activeLayer.locked}
                  aria-label={`Gradient mesh node ${index + 1} horizontal position percent`}
                  className="h-6 px-1 text-[10px]" defaultValue={Math.round(node.u * 100)}
                  onBlur={event => {
                    const raw = event.currentTarget.value.trim()
                    const value = Number(raw)
                    if (raw && Number.isFinite(value)) engine.setGradientMeshNode(activeLayer.id, index, { u: value / 100 }, 'global')
                    else event.currentTarget.value = String(Math.round(node.u * 100))
                  }}
                />
                <Input
                  key={`${index}-v-${node.v}`}
                  type="number" min={-50} max={150} step={1} disabled={activeLayer.locked}
                  aria-label={`Gradient mesh node ${index + 1} vertical position percent`}
                  className="h-6 px-1 text-[10px]" defaultValue={Math.round(node.v * 100)}
                  onBlur={event => {
                    const raw = event.currentTarget.value.trim()
                    const value = Number(raw)
                    if (raw && Number.isFinite(value)) engine.setGradientMeshNode(activeLayer.id, index, { v: value / 100 }, 'global')
                    else event.currentTarget.value = String(Math.round(node.v * 100))
                  }}
                />
                <Input
                  key={`${index}-opacity-${node.opacity}`}
                  type="number" min={0} max={100} step={1} disabled={activeLayer.locked}
                  aria-label={`Gradient mesh node ${index + 1} opacity percent`}
                  className="h-6 px-1 text-[10px]" defaultValue={Math.round(node.opacity)}
                  onBlur={event => {
                    const raw = event.currentTarget.value.trim()
                    const value = Number(raw)
                    if (raw && Number.isFinite(value)) engine.setGradientMeshNode(activeLayer.id, index, { opacity: value }, 'global')
                    else event.currentTarget.value = String(Math.round(node.opacity))
                  }}
                />
              </div>
            ))}
          </div>
          <div className="text-[9px] text-muted-foreground">Node positions are percentages of the shape bounds. Use Direct Selection to drag nodes on the canvas; curved mesh patches and tangent handles are not yet implemented.</div>
        </div>
      )}

      {activeLivePaint && activeLivePaintLayerId && (
        <div className="border-b px-2 py-2 space-y-1.5" aria-label="Live Paint regions">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium">Live Paint Regions</span>
            <span className="text-[9px] text-muted-foreground">{activeLivePaint.regions.length} editable</span>
          </div>
          <div className="max-h-40 overflow-y-auto space-y-1">
            {activeLivePaint.regions.map((region, index) => (
              <label key={region.id} className="flex items-center gap-2 text-[10px]">
                <span className="w-8 shrink-0 text-muted-foreground">#{index + 1}</span>
                <span className="flex-1 truncate">{region.sourceIndices.length > 1 ? 'Intersection' : 'Face'}</span>
                <Input
                  type="color"
                  value={region.fill}
                  disabled={activeLivePaintLocked}
                  aria-label={`Live Paint region ${index + 1} color`}
                  className="h-6 w-9 cursor-pointer p-0.5"
                  onChange={event => engine.setVectorPaintRegionColor(activeLivePaintLayerId, region.id, event.target.value, 'global')}
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {selectedLayers.length > 0 && selectedLayers.every(layer => layer.kind === 'shape' && !!layer.shape && !layer.locked) && (
        <div className="flex items-center gap-1 px-2 py-1.5 border-b" role="group" aria-label="Shape layer Pathfinder">
          <span className="text-[10px] text-muted-foreground shrink-0">Pathfinder</span>
          <button
            className="flex-1 min-w-0 rounded border border-border px-1 py-1 text-[9px] hover:bg-accent"
            onClick={() => engine.divideShapeLayers(selectedLayers.map(layer => layer.id), undefined, 'global')}
            title="Split selected closed shapes into independently editable face layers. Source layers remain unchanged."
          >
            Divide
          </button>
          <button
            disabled={selectedLayers.length < 2}
            className="flex-1 min-w-0 rounded border border-border px-1 py-1 text-[9px] hover:bg-accent disabled:opacity-40 disabled:pointer-events-none"
            onClick={() => engine.trimShapeLayers(selectedLayers.map(layer => layer.id), 'global')}
            title="Trim overlaps into editable pieces, assigning each region to the uppermost source. Original layers are retained but hidden."
          >
            Trim
          </button>
          <button
            disabled={selectedLayers.length < 2}
            className="flex-1 min-w-0 rounded border border-border px-1 py-1 text-[9px] hover:bg-accent disabled:opacity-40 disabled:pointer-events-none"
            onClick={() => engine.mergeShapeLayers(selectedLayers.map(layer => layer.id), 'global')}
            title="Merge matching-appearance shapes into one editable union, removing internal seams. Original layers are retained but hidden."
          >
            Merge
          </button>
          <button
            disabled={selectedLayers.length < 2}
            className="flex-1 min-w-0 rounded border border-border px-1 py-1 text-[9px] hover:bg-accent disabled:opacity-40 disabled:pointer-events-none"
            onClick={() => engine.createVectorLivePaint(selectedLayers.map(layer => layer.id), 'global')}
            title="Create an editable Live Paint object with independently recolorable vector regions. Original layers are retained but hidden."
          >
            Live Paint
          </button>

          {([
            ['union', 'Unite'],
            ['subtract', 'Minus'],
            ['intersect', 'Intersect'],
            ['exclude', 'Exclude'],
          ] as const).map(([operation, label]) => (
            <button
              key={operation}
              disabled={selectedLayers.length < 2}
              className="flex-1 min-w-0 rounded border border-border px-1 py-1 text-[9px] hover:bg-accent disabled:opacity-40 disabled:pointer-events-none"
              onClick={() => engine.createCompoundShapeFromLayers(selectedLayers.map(layer => layer.id), operation, 'global')}
              title={`Create a new compound vector shape: ${operation}. Source layers remain unchanged.`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {selectedLayers.length > 1 && (
        <div className="flex items-center gap-0.5 px-2 py-1 border-b bg-panel/35" title={`Align ${selectedLayers.length} selected layers to ${alignTo}`}>
          <span className="text-[10px] text-muted-foreground mr-1 tabular-nums">{selectedLayers.length} selected</span>
          <PanelBtn title="Align left" icon="AlignHorizontalJustifyStart" onClick={() => engine.alignSelected('left', alignTo, 'global')} />
          <PanelBtn title="Align horizontal centers" icon="AlignHorizontalJustifyCenter" onClick={() => engine.alignSelected('hcenter', alignTo, 'global')} />
          <PanelBtn title="Align right" icon="AlignHorizontalJustifyEnd" onClick={() => engine.alignSelected('right', alignTo, 'global')} />
          <PanelBtn title="Align top" icon="AlignVerticalJustifyStart" onClick={() => engine.alignSelected('top', alignTo, 'global')} />
          <PanelBtn title="Align vertical centers" icon="AlignVerticalJustifyCenter" onClick={() => engine.alignSelected('vcenter', alignTo, 'global')} />
          <PanelBtn title="Align bottom" icon="AlignVerticalJustifyEnd" onClick={() => engine.alignSelected('bottom', alignTo, 'global')} />
          {selectedLayers.length >= 3 && (
            <>
              <span className="w-px h-4 bg-border mx-0.5" />
              <PanelBtn title="Distribute horizontal centers" icon="GalleryHorizontal" onClick={() => engine.distributeSelected('horizontal', 'global')} />
              <PanelBtn title="Distribute vertical centers" icon="GalleryVertical" onClick={() => engine.distributeSelected('vertical', 'global')} />
              <PanelBtn title="Distribute horizontal spacing" icon="BetweenHorizontalStart" onClick={() => engine.distributeSelectedSpacing('horizontal', 'global')} />
              <PanelBtn title="Distribute vertical spacing" icon="BetweenVerticalStart" onClick={() => engine.distributeSelectedSpacing('vertical', 'global')} />
            </>
          )}
        </div>
      )}

      {/* fast layer search/filter — important once real projects reach dozens of layers */}
      <div className="flex items-center gap-1.5 px-2 py-1.5 border-b bg-panel/40">
        <Icons.Search size={12} className="text-muted-foreground shrink-0" aria-hidden />
        <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Find layer…" aria-label="Find layer" className="h-6 min-w-0 flex-1 text-[10px] px-2" />
        <Select value={kindFilter} onValueChange={setKindFilter}>
          <SelectTrigger className="h-6! w-24 px-1.5 py-0 text-[10px]" aria-label="Filter layers by kind"><SelectValue /></SelectTrigger>
          <SelectContent className="z-50">
            <SelectItem value="all" className="text-[10px]">All</SelectItem>
            <SelectItem value="raster" className="text-[10px]">Pixels</SelectItem>
            <SelectItem value="smart" className="text-[10px]">Smart</SelectItem>
            <SelectItem value="text" className="text-[10px]">Text</SelectItem>
            <SelectItem value="shape" className="text-[10px]">Shapes</SelectItem>
            <SelectItem value="adjustment" className="text-[10px]">Adjust</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* layer list */}
      <FancyScroll className="flex-1 min-h-0" role="list" aria-label="Layers">
        {visibleLayers.map(meta => {
          const displayIdx = idxOf(meta.id)
          return (
            <LayerRow
            key={meta.id}
            meta={meta}
            tick={tick}
            active={selectedSet.has(meta.id)}
            primary={meta.id === activeLayerId}
            renaming={renaming === meta.id}
            renameValue={renameValue}
            onActivate={e => setActive(meta.id, e)}
            onToggleVisibility={(solo) => {
              if (solo) toggleSolo(meta.id)
              else if (selectedSet.has(meta.id) && selectedSet.size > 1)
                engine.setSelectedLayerProps({ visible: !meta.visible }, 'Layer Visibility', { scope: 'global' })
              else engine.setLayerProps(meta.id, { visible: !meta.visible }, { scope: 'global' })
            }}
            onStartRename={() => { setRenaming(meta.id); setRenameValue(meta.name) }}
            onRename={v => {
              const name = v.trim()
              const layer = engine.activeDoc?.layers.find(entry => entry.id === meta.id)
              if (layer && name && name !== layer.name) engine.setLayerProps(meta.id, { name }, { scope: 'global' })
              setRenaming(null)
            }}
            onRenameCancel={() => setRenaming(null)}
            onRenameChange={setRenameValue}
            onDragStart={() => { dragId.current = meta.id }}
            onDropAt={targetId => {
              if (dragId.current && dragId.current !== targetId) reorder(dragId.current, idxOf(targetId))
              dragId.current = null
            }}
            onMoveUp={displayIdx > 0 ? () => selectedSet.has(meta.id) && selectedSet.size > 1
              ? engine.moveSelectedLayersBy(1, { scope: 'global' })
              : engine.moveLayerBy(meta.id, 1, { scope: 'global' }) : undefined}
            onMoveDown={displayIdx < layers.length - 1 ? () => selectedSet.has(meta.id) && selectedSet.size > 1
              ? engine.moveSelectedLayersBy(-1, { scope: 'global' })
              : engine.moveLayerBy(meta.id, -1, { scope: 'global' }) : undefined}
            preferences={contextPreferences}
            onContextActivate={() => activateContextLayer(meta.id)}
            onCustomize={() => setEditingContextMenu(true)}
            />
          )
        })}
        {!layers.length && <div className="p-4 text-[11px] text-muted-foreground text-center">No layers</div>}
        {!!layers.length && !visibleLayers.length && <div className="p-4 text-[11px] text-muted-foreground text-center">No layers match this filter</div>}
      </FancyScroll>

      {artboards.length > 0 && (
        <div className="border-t border-border/40 px-2 py-1 bg-panel/40">
          <div className="flex items-center gap-1.5 px-2 py-1 border-b border-border/30 mb-2">
            <Icons.Layout size={12} className="text-muted-foreground shrink-0" />
            <span className="text-[10px] text-muted-foreground font-medium">Artboards</span>
          </div>
          {artboards.map(ab => (
            <div
              key={ab.id}
              className={cn(
                'flex items-center gap-2 px-2 py-1.5 border border-border/30 rounded',
                dragOverArtboard === ab.id ? 'bg-accent/50 ring-1 ring-accent' : 'hover:bg-accent/20',
                ab.id === doc?.activeArtboardId ? 'bg-accent/20' : ''
              )}
              onDragOver={e => { e.preventDefault(); setDragOverArtboard(ab.id) }}
              onDragLeave={() => setDragOverArtboard(null)}
              onDrop={e => {
                e.preventDefault()
                setDragOverArtboard(null)
                if (dragId.current && dragId.current !== ab.id) {
                  engine.setLayerProps(dragId.current, { artboardId: ab.id }, { label: `Add to Artboard ${ab.name}`, scope: 'global' })
                  dragId.current = null
                }
              }}
            >
              <Icons.Layout size={12} className="text-muted-foreground shrink-0" />
              <span className="text-[10px] truncate">{ab.name}</span>
              <span className="flex-1" />
              <span className="text-[9px] text-muted-foreground">{ab.width}×{ab.height}</span>
            </div>
          ))}
        </div>
      )}

      <LayerContextMenuEditor open={editingContextMenu} onOpenChange={setEditingContextMenu}
        preferences={contextPreferences} onChange={updateContextPreferences} />

      {/* footer buttons */}
      <div className="flex items-center gap-0.5 p-1 border-t bg-panel/50">
        <PanelBtn title="New layer" icon="Plus" onClick={() => engine.addRasterLayer()} />
        <PanelBtn title="Duplicate" icon="Copy" onClick={() => { if (selectedLayers.length) engine.duplicateSelectedLayers({ scope: 'global' }); else if (activeLayer) engine.duplicateLayer(activeLayer.id, { scope: 'global' }) }} />
        <PanelBtn title="Add mask from selection" icon="SquareDashed" onClick={() => { if (activeLayer) engine.addLayerMask(activeLayer.id, true, 'global') }} />
        <PanelBtn
          title={activeLayer?.clipped ? 'Release clipping' : 'Clip to layer below'}
          icon="ArrowDownToLine"
          active={activeLayer?.clipped}
          onClick={() => selectedLayers.length > 1
            ? engine.toggleSelectedClipping({ scope: 'global' })
            : activeLayer && engine.toggleClipping(activeLayer.id, { scope: 'global' })}
        />
        <PanelBtn title="Rasterize" icon="Grid2x2" onClick={() => selectedLayers.length > 1 ? engine.rasterizeSelectedLayers('global') : engine.rasterizeLayer(undefined, { scope: 'global' })} />
        <PanelBtn title="Merge down" icon="Combine" onClick={() => engine.mergeDown(undefined, { scope: 'global' })} />
        <span className="flex-1" />
        <PanelBtn title="Delete layer" icon="Trash2" danger onClick={() => engine.deleteSelectedLayers({ scope: 'global' })} />
      </div>
    </div>
  )
}

function LayerRow({ meta, tick, active, primary, renaming, renameValue, onActivate, onToggleVisibility, onStartRename, onRename, onRenameCancel, onRenameChange, onDragStart, onDropAt, onMoveUp, onMoveDown, preferences, onContextActivate, onCustomize }: {
  meta: LayerMeta
  tick: number
  active: boolean
  primary: boolean
  renaming: boolean
  renameValue: string
  onActivate(e: ReactMouseEvent<HTMLDivElement>): void
  onToggleVisibility(solo: boolean): void
  onStartRename(): void
  onRename(v: string): void
  onRenameCancel(): void
  onRenameChange(v: string): void
  onDragStart(): void
  onDropAt(targetId: string): void
  onMoveUp?(): void
  onMoveDown?(): void
  preferences: LayerContextMenuPreferences
  onContextActivate(): void
  onCustomize(): void
}) {
  const thumbRef = useRef<HTMLCanvasElement>(null)
  const maskRef = useRef<HTMLCanvasElement>(null)
  const [contextOpen, setContextOpen] = useState(false)
  const doc = engine.activeDoc
  const layer = doc?.layers.find(l => l.id === meta.id)

  useEffect(() => {
    const c = thumbRef.current
    if (!c || !layer || !doc) return
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    const src = layer.kind === 'adjustment' ? null : prepareLayer(doc, layer)
    if (src && src.width && src.height) {
      const scale = Math.min(c.width / src.width, c.height / src.height, 1)
      const w = src.width * scale, h = src.height * scale
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(src, (c.width - w) / 2, (c.height - h) / 2, w, h)
    }
  }, [tick, layer, doc, meta.thumbV])

  useEffect(() => {
    const c = maskRef.current
    if (!c || !layer?.mask) return
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#111'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(layer.mask, 0, 0, c.width, c.height)
    // white-ify
    ctx.globalCompositeOperation = 'source-atop'
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.globalCompositeOperation = 'source-over'
  }, [tick, layer, meta.thumbV])

  const adjIcon = meta.adjustmentType ? (ADJUSTMENT_ICONS[meta.adjustmentType] ?? 'Sliders') : null
  const AdjIcon = adjIcon ? ((Icons as any)[adjIcon] ?? Icons.Sliders) : null
  const kind = kindBadge(meta)
  const KindIcon = (Icons as any)[kind.icon] ?? Icons.Image
  const artboards = engine.activeDoc?.artboards ?? []
  const assignedArtboardId = meta.artboardId
  const assignedArtboard = artboards.find(a => a.id === assignedArtboardId)
  const missingArtboard = typeof assignedArtboardId === 'string' && !assignedArtboard

  return (
    <ContextMenu onOpenChange={setContextOpen}>
      <ContextMenuTrigger asChild>
        <div
          role="listitem"
          draggable
          onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; onDragStart() }}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); onDropAt(meta.id) }}
          onClick={onActivate}
          onContextMenu={onContextActivate}
          onDoubleClick={onStartRename}
          className={cn(
            'flex items-center gap-2 px-2 py-1.5 cursor-pointer border-b border-border/30 group',
            active ? 'bg-accent/70' : 'hover:bg-accent/30'
          )}
        >
          {/* visibility */}
          <button
            className={cn('w-4 flex-shrink-0', meta.visible ? 'text-foreground' : 'text-muted-foreground/40')}
            onClick={e => { e.stopPropagation(); onToggleVisibility(e.altKey) }}
            title="Click: show/hide · Alt-click: solo/restore layers"
            aria-label={meta.visible ? 'Hide layer' : 'Show layer'}
          >
            <Icons.Eye size={13} />
          </button>

          {/* thumbnails */}
          <div className="flex items-center gap-1 flex-shrink-0">
            <div className={cn('w-9 h-9 rounded-sm border bg-checker', primary && 'ring-1 ring-primary')}>
              {meta.kind === 'adjustment' && AdjIcon ? (
                <div className="w-full h-full flex items-center justify-center bg-muted/30">
                  <AdjIcon size={15} className="text-primary" />
                </div>
              ) : (
                <canvas ref={thumbRef} width={36} height={36} className="w-9 h-9 rounded-sm" />
              )}
            </div>
            {meta.hasMask && (
              <div className={cn('w-6 h-6 rounded-sm border bg-black overflow-hidden', !meta.maskEnabled && 'opacity-40')}>
                <canvas ref={maskRef} width={24} height={24} className="w-6 h-6" />
              </div>
            )}
            {meta.hasVectorMask && (
              <button
                className={cn(
                  'w-6 h-6 rounded-sm border grid place-items-center bg-muted/30 text-primary',
                  !meta.vectorMaskEnabled && 'opacity-40',
                )}
                title={meta.vectorMaskEnabled ? 'Vector mask enabled · click to disable' : 'Vector mask disabled · click to enable'}
                onClick={e => { e.stopPropagation(); engine.toggleVectorMask(meta.id, undefined, 'global') }}
              >
                <Icons.PenTool size={12} />
              </button>
            )}
          </div>

          {/* name + badges */}
          <div className="flex-1 min-w-0">
            {renaming ? (
              <input
                autoFocus
                value={renameValue}
                onChange={e => onRenameChange(e.target.value)}
                onBlur={() => onRename(renameValue)}
                onKeyDown={e => {
                  if (e.key === 'Enter') onRename(renameValue)
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    onRenameCancel()
                  }
                }}
                className="w-full h-6 text-[11px] bg-background border rounded px-1"
                onClick={e => e.stopPropagation()}
              />
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="shrink-0 flex items-center text-muted-foreground/80" title={kind.label} aria-label={kind.label}>
                  <KindIcon size={11} />
                </span>
                {meta.origin === 'detect' && (
                  <span className="shrink-0 flex items-center text-primary" title="Lifted from a detected object" aria-label="Detected object layer">
                    <Icons.ScanSearch size={11} />
                  </span>
                )}
                {meta.clipped && <Icons.CornerDownRight size={11} className="text-muted-foreground shrink-0" />}
                {meta.smartFilterCount > 0 && (
                  <span className="text-[8px] bg-primary/20 text-primary px-1 rounded-sm shrink-0" title="Smart filters">
                    SF×{meta.smartFilterCount}
                  </span>
                )}
                {meta.hasBlendIf && <span className="text-[8px] bg-muted px-1 rounded-sm shrink-0" title="Blend-If active">fx</span>}
                {meta.hasFx && (
                  <button
                    className="text-primary shrink-0 hover:scale-110 transition-transform"
                    title="Layer Style — click to edit"
                    aria-label="Layer style effects"
                    onClick={e => { e.stopPropagation(); useEditorStore.getState().openDialog('layer-styles', { layerId: meta.id, scope: 'global' }) }}
                  >
                    <Icons.Sparkles size={10} />
                  </button>
                )}
                {meta.locked && <Icons.Lock size={10} className="text-muted-foreground shrink-0" />}
                {(artboards.length > 0 || typeof meta.artboardId === 'string') && (
                  <Select
                    value={missingArtboard ? MISSING_ARTBOARD_VALUE : (meta.artboardId ?? ALL_ARTBOARDS_VALUE)}
                    onValueChange={v => {
                      if (!doc) return
                      const artboardId = v === ALL_ARTBOARDS_VALUE || v === MISSING_ARTBOARD_VALUE
                        ? undefined
                        : v
                      engine.setLayerProps(meta.id, { artboardId }, { label: `Artboard ${artboardId ?? 'all'}`, scope: 'global' })
                    }}
                  >
                    <SelectTrigger className="h-6 w-20 px-1 py-0 text-[9px]" aria-label={`Artboard assignment for ${meta.name}`}>
                      <SelectValue>
                        {assignedArtboard?.name
                          ?? (missingArtboard ? `Missing: ${assignedArtboardId.slice(0, 12)}` : 'All')}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent className="z-50 min-w-[24px] text-[10px]">
                      {/* Radix rejects an empty item value ("must have a value prop
                          that is not an empty string"), so the "no artboard"
                          option uses a sentinel that maps back to undefined. */}
                      <SelectItem value={ALL_ARTBOARDS_VALUE} className="text-[10px]">All</SelectItem>
                      {missingArtboard && (
                        <SelectItem value={MISSING_ARTBOARD_VALUE} className="text-[10px]">
                          Missing board — clear
                        </SelectItem>
                      )}
                      {artboards.map(a => (
                        <SelectItem key={a.id} value={a.id} className="text-[10px]">{a.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <span className={cn('text-[11px] truncate', !meta.visible && 'text-muted-foreground/50')}>{meta.name}</span>
              </div>
            )}
            <div className="text-[9px] text-muted-foreground">
              {meta.kind === 'adjustment' ? meta.adjustmentType : `${meta.opacity}% · ${meta.blendMode}`}
            </div>
            {meta.psdGroupPath?.length ? (
              <div className="flex items-center gap-1 min-w-0 text-[9px] text-muted-foreground"
                title={`Original Photoshop folders (read-only): ${meta.psdGroupPath.join(' / ')}`}>
                <Icons.Folder size={10} className="shrink-0" aria-hidden />
                <span className="truncate">{meta.psdGroupPath.join(' / ')}</span>
              </div>
            ) : null}
          </div>

          {/* quick actions on hover */}
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            {onMoveUp && <button className="p-0.5 text-muted-foreground hover:text-foreground" onClick={e => { e.stopPropagation(); onMoveUp() }} title="Move up"><Icons.ArrowUp size={11} /></button>}
            {onMoveDown && <button className="p-0.5 text-muted-foreground hover:text-foreground" onClick={e => { e.stopPropagation(); onMoveDown() }} title="Move down"><Icons.ArrowDown size={11} /></button>}
          </div>
        </div>
      </ContextMenuTrigger>
      {contextOpen && <CanvasLayerMenuContent layerId={meta.id} preferences={preferences}
        onCustomize={onCustomize} onRename={onStartRename} stackScope="global" />}
    </ContextMenu>
  )
}

/** PS-style type badge: every layer kind gets a relevant icon before its name */
function kindBadge(meta: LayerMeta): { icon: string; label: string } {
  if (meta.kind === 'text') return { icon: 'Type', label: 'Text layer' }
  if (meta.kind === 'shape') return { icon: 'Shapes', label: 'Shape layer' }
  if (meta.kind === 'smart') return { icon: 'Layers', label: 'Smart Object' }
  if (meta.kind === 'adjustment') {
    return {
      icon: ADJUSTMENT_ICONS[meta.adjustmentType ?? ''] ?? 'Sliders',
      label: meta.adjustmentType ? `Adjustment — ${meta.adjustmentType}` : 'Adjustment layer',
    }
  }
  return { icon: 'Image', label: 'Raster layer' }
}

export function PanelBtn({ title, icon, onClick, danger, active }: {
  title: string
  icon: string
  onClick(): void
  danger?: boolean
  active?: boolean
}) {
  const Cmp = (Icons as any)[icon] ?? Icons.Circle
  return (
    <button
      title={title}
      aria-label={title}
      onClick={onClick}
      className={cn(
        'w-7 h-7 rounded-sm flex items-center justify-center transition-colors',
        danger ? 'text-muted-foreground hover:text-destructive hover:bg-destructive/10' : 'text-muted-foreground hover:text-foreground hover:bg-accent',
        active && 'bg-accent text-foreground'
      )}
    >
      <Cmp size={14} />
    </button>
  )
}
