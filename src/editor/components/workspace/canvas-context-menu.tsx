'use client'
import { Fragment } from 'react'
// Shared canvas (Move tool) and Layers-panel right-click menu: layer functions at the
// pointer — "Expand to Fill Frame" / smart-fill empty space, transform,
// duplicate/delete, arrange, flip, rasterize, merge, rename, properties.
// Rendered inside the Radix <ContextMenu> tree in canvas-workspace.tsx.
import { ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuShortcut, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger } from '@/components/ui/context-menu'
import { engine, type LayerStackScope } from '../../engine/engine'
import { openPrompt } from '../dialogs/prompt-dialog'
import { useEditorStore } from '../../store'
import { Frame, Copy, Trash2, FlipHorizontal, FlipVertical, Combine, SquareDashed, Sparkles, ClipboardPaste, Scaling, ArrowUpDown, Pencil, SlidersHorizontal, ArrowUp, ArrowUpToLine, ArrowDown, ArrowDownToLine, AlignCenter, Image as ImageIcon, Type, Shapes, Layers } from 'lucide-react'
import type { Rect } from '../../types'
import { layersForActiveArtboard } from '../../artboards'
import { Settings2, Undo2, Redo2, Scissors, Square, Stamp, PenTool, CornerDownRight, ScanLine } from 'lucide-react'
import { LAYER_CONTEXT_MENU_SECTIONS, normalizeLayerContextPreferences, type LayerContextActionId, type LayerContextMenuPreferences } from './layer-context-menu-config'

const kindLabel: Record<string, string> = {
  raster: 'Raster', smart: 'Smart Object', text: 'Text', shape: 'Shape', adjustment: 'Adjustment',
}
const kindIcon: Record<string, typeof ImageIcon> = {
  raster: ImageIcon, smart: Layers, text: Type, shape: Shapes, adjustment: SlidersHorizontal,
}

/** the menu content for the layer the user right-clicked (the layer under the
 *  cursor when one was hit — it was already made active — otherwise the
 *  active layer). Re-resolves the layer from the engine at render time so
 *  item state (kind/locked/index) is always current. */
export function CanvasLayerMenuContent({
  layerId, preferences, onCustomize, onRename, allowOrdering = true, allowClipping = true,
  stackScope = 'view', structuralScope = stackScope, discloseGlobalScope = false,
}: {
  layerId: string
  preferences: LayerContextMenuPreferences
  onCustomize: () => void
  onRename?: () => void
  /** Keep derived views from changing the document's global stack order. */
  allowOrdering?: boolean
  /** Clipping needs an authoritative base layer from the same displayed stack. */
  allowClipping?: boolean
  /** Scope for content/property edits in the current derived view. */
  stackScope?: LayerStackScope
  /** Scope for authoritative stack edits such as Duplicate/Delete. */
  structuralScope?: LayerStackScope
  /** State that Duplicate/Delete act on the shared global stack. */
  discloseGlobalScope?: boolean
}) {
  const openDialog = useEditorStore(s => s.openDialog)
  const setRightPanelTab = useEditorStore(s => s.setRightPanelTab)
  const layer = engine.layerById(layerId)
  if (!layer) {
    return (
      <ContextMenuContent className="min-w-52">
        <ContextMenuLabel className="text-xs text-muted-foreground">Layer no longer exists</ContextMenuLabel>
      </ContextMenuContent>
    )
  }
  const doc = engine.activeDoc!
  const idx = doc.layers.findIndex(l => l.id === layer.id)
  const rect: Rect | null = engine.layerContentRect(layer.id)
  const pixelLayer = layer.kind !== 'adjustment'
  const canEdit = pixelLayer && !layer.locked
  const canMask = !layer.locked && !layer.mask
  const hasMask = !!layer.mask
  const hasVectorMask = !!layer.vectorMask
  const selectedIds = doc.selectedLayerIds === undefined
    ? (doc.activeLayerId ? [doc.activeLayerId] : [])
    : (doc.selectedLayerIds ?? [])
  const selectionSet = new Set(selectedIds)
  const selectedGroup = doc.layers.filter(item => selectionSet.has(item.id))
  const useStructuralGroup = selectedGroup.length > 1 && selectionSet.has(layer.id)
  const selectedIndexes = selectedGroup.map(item => doc.layers.findIndex(entry => entry.id === item.id))
  const notBottom = useStructuralGroup ? selectedIndexes.some(index => index > 0) : idx > 0
  const notTop = useStructuralGroup ? selectedIndexes.some(index => index < doc.layers.length - 1) : idx < doc.layers.length - 1
  // Content commands are scoped to the active derived branch. A Pages
  // selection may intentionally span branches, but Transform/Rasterize and
  // other content edits must never mutate a layer that is absent from this
  // branch. Duplicate/Delete use the separately disclosed structural scope.
  const eligibleIds = stackScope === 'global'
    ? new Set(selectedIds)
    : new Set(layersForActiveArtboard(
        doc.layers, doc.artboards ?? [], doc.activeArtboardId,
      ).map(item => item.id))
  const contentSelectedGroup = selectedGroup.filter(item => eligibleIds.has(item.id))
  const useContentGroup = contentSelectedGroup.length > 1 && contentSelectedGroup.some(item => item.id === layer.id)
  const contentTargetIds = useContentGroup
    ? contentSelectedGroup.map(item => item.id)
    : [layer.id]
  const canMutateStructuralStack = engine.canMutateLayerStack(structuralScope)
  const duplicateTarget = () => useStructuralGroup
    ? engine.duplicateSelectedLayers({ scope: structuralScope })
    : engine.duplicateLayer(layer.id, { scope: structuralScope })
  const deleteTarget = () => useStructuralGroup
    ? engine.deleteSelectedLayers({ scope: structuralScope })
    : engine.deleteLayer(layer.id, { scope: structuralScope })
  const moveTarget = (delta: number) => useStructuralGroup
    ? engine.moveSelectedLayersBy(delta, { scope: structuralScope })
    : engine.moveLayerBy(layer.id, delta, { scope: structuralScope })
  const arrangeTarget = (edge: 'front' | 'back') => useStructuralGroup
    ? engine.reorderSelectedLayers(edge, { scope: structuralScope })
    : engine.reorderLayer(layer.id, edge === 'front' ? doc.layers.length - 1 : 0, { scope: structuralScope })
  const act = (fn: () => void) => () => fn()

  const rename = async () => {
    const name = await openPrompt({ title: 'Rename Layer', label: 'Layer name:', value: layer.name })
    if (name && name.trim()) engine.setLayerProps(layer.id, { name: name.trim() }, {
      label: 'Rename Layer',
      scope: stackScope,
    })
  }
  const K = kindIcon[layer.kind] ?? ImageIcon

  const safePreferences = normalizeLayerContextPreferences(preferences)
  const actions: Record<LayerContextActionId, React.ReactNode> = {
    'undo': (<ContextMenuItem disabled={doc.history.index <= 0} onClick={() => engine.undo()}><Undo2 />Undo<ContextMenuShortcut>Ctrl+Z</ContextMenuShortcut></ContextMenuItem>),
    'redo': (<ContextMenuItem disabled={doc.history.index >= doc.history.states.length - 1} onClick={() => engine.redo()}><Redo2 />Redo<ContextMenuShortcut>Ctrl+Shift+Z</ContextMenuShortcut></ContextMenuItem>),
    'cut': (<ContextMenuItem disabled={!canEdit || (layer.kind !== 'raster' && !engine.canMutateLayerStack(stackScope))} onClick={() => engine.cutLayer(stackScope)}><Scissors />Cut Layer<ContextMenuShortcut>Ctrl+X</ContextMenuShortcut></ContextMenuItem>),
    'paste': (<ContextMenuItem onClick={() => { void engine.pasteLayer(false, false, false, stackScope) }}><ClipboardPaste />Paste Layer<ContextMenuShortcut>Ctrl+V</ContextMenuShortcut></ContextMenuItem>),
    'expand': (
      <ContextMenuItem disabled={!canEdit} onClick={act(() => engine.expandLayerToFrame(layer.id, stackScope))}>
        <Frame />
        Expand to Fill Frame
      </ContextMenuItem>
    ),
    'write-below': (
      <ContextMenuItem disabled={!canMutateStructuralStack} onClick={act(() => {
        const doc = engine.activeDoc
        if (!doc) return
        const idx = doc.layers.findIndex(l => l.id === layer.id)
        if (idx < 0) return
        const created = engine.addTextLayer({ content: '', x: 0, y: 0 })
        if (!created) return
        // Insert the new empty text layer immediately below the clicked layer.
        engine.reorderLayer(created.id, idx, { scope: structuralScope })
      })}>
        <ArrowDown />
        Write Below
      </ContextMenuItem>
    ),
    'center': (
      <ContextMenuItem disabled={!canEdit} onClick={act(() => {
        engine.focusLayerFromContextMenu(layer.id)
        engine.alignSelected('hcenter', 'canvas', stackScope)
        engine.alignSelected('vcenter', 'canvas', stackScope)
      })}><AlignCenter />
        Center Layer
      </ContextMenuItem>
    ),
    'transform': (
      <ContextMenuItem disabled={!canEdit || (useContentGroup && contentSelectedGroup.some(item => item.locked || item.kind === 'adjustment'))} onClick={act(() => openDialog('transform', { layerId: layer.id, scope: stackScope, ...(useContentGroup ? { layerIds: contentTargetIds } : {}) }))}>
        <Scaling />
        {useContentGroup ? `Free Transform ${contentSelectedGroup.length} Layers…` : 'Free Transform…'}
        <ContextMenuShortcut>Ctrl+T</ContextMenuShortcut>
      </ContextMenuItem>
    ),
    'style': (
      <ContextMenuItem disabled={!pixelLayer} onClick={act(() => openDialog('layer-styles', {
        layerId: layer.id,
        scope: stackScope,
      }))}>
        <Sparkles />
        Layer Style{layer.fx ? ' (edit)' : '…'}
      </ContextMenuItem>
    ),
    'copy-style': (
      <ContextMenuItem disabled={!layer.fx} onClick={act(() => engine.copyLayerStyle(layer.id))}>
        <Copy />
        Copy Layer Style
      </ContextMenuItem>
    ),
    'paste-style': (
      <ContextMenuItem disabled={!pixelLayer || !engine.canPasteLayerStyle} onClick={act(() => engine.pasteLayerStyle(layer.id, stackScope))}>
        <ClipboardPaste />
        Paste Layer Style
      </ContextMenuItem>
    ),
    'clear-style': (
      <ContextMenuItem disabled={!layer.fx} onClick={act(() => engine.clearLayerStyle(layer.id, stackScope))}>
        <Trash2 />
        Clear Layer Style
      </ContextMenuItem>
    ),
    'matting': (
      <ContextMenuSub>
        <ContextMenuSubTrigger disabled={!canEdit}>
          <Sparkles />
          Matting
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="text-xs">
          <ContextMenuItem onClick={act(async () => {
            const raw = await openPrompt({ title: 'Defringe', label: 'Width (pixels):', type: 'number', value: '1', min: 1, max: 64 })
            if (raw === null) return
            const px = Math.max(1, Math.min(64, Math.round(Number(raw) || 1)))
            engine.defringeLayer(layer.id, px, stackScope)
          })}>Defringe…</ContextMenuItem>
          <ContextMenuItem onClick={act(() => engine.removeLayerMatte(layer.id, 'black', stackScope))}>Remove Black Matte</ContextMenuItem>
          <ContextMenuItem onClick={act(() => engine.removeLayerMatte(layer.id, 'white', stackScope))}>Remove White Matte</ContextMenuItem>
        </ContextMenuSubContent>
      </ContextMenuSub>
    ),
    'duplicate': (
      <ContextMenuItem disabled={!canMutateStructuralStack} onClick={act(duplicateTarget)}>
        <Copy />
        {useStructuralGroup ? `Duplicate ${selectedGroup.length} Layers` : 'Duplicate Layer'}
        {discloseGlobalScope ? ' (Global Stack)' : ''}
        <ContextMenuShortcut>Ctrl+J</ContextMenuShortcut>
      </ContextMenuItem>
    ),
    'duplicate-into': (
      <ContextMenuItem disabled={engine.docs.length < 2} onClick={act(() => openDialog('duplicate-layer', { layerId: layer.id }))}>
        <Copy />
        Duplicate Into…
      </ContextMenuItem>
    ),
    'copy-pixels': (
      <ContextMenuItem disabled={!pixelLayer} onClick={act(() => engine.copyLayer(false))}>
        <ClipboardPaste />
        Copy Layer Pixels
        <ContextMenuShortcut>Ctrl+C</ContextMenuShortcut>
      </ContextMenuItem>
    ),
    'delete': (
      <ContextMenuItem variant="destructive" disabled={!canMutateStructuralStack} onClick={act(deleteTarget)}>
        <Trash2 />
        {useStructuralGroup ? `Delete ${selectedGroup.length} Layers` : 'Delete Layer'}
        {discloseGlobalScope ? ' (Global Stack)' : ''}
      </ContextMenuItem>
    ),
    'arrange': allowOrdering ? (
      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <ArrowUpDown />
          Arrange
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="text-xs">
          <ContextMenuItem disabled={!notTop} onClick={act(() => moveTarget(+1))}><ArrowUp /> {useStructuralGroup ? 'Bring Selection Forward' : 'Bring Forward'}</ContextMenuItem>
          <ContextMenuItem disabled={!notTop} onClick={act(() => arrangeTarget('front'))}><ArrowUpToLine /> {useStructuralGroup ? 'Bring Selection to Front' : 'Bring to Front'}</ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={!notBottom} onClick={act(() => moveTarget(-1))}><ArrowDown /> {useStructuralGroup ? 'Send Selection Backward' : 'Send Backward'}</ContextMenuItem>
          <ContextMenuItem onClick={act(() => arrangeTarget('back'))}><ArrowDownToLine /> {useStructuralGroup ? 'Send Selection to Back' : 'Send to Back'}</ContextMenuItem>
        </ContextMenuSubContent>
      </ContextMenuSub>
    ) : null,
    'flip-h': (
      <ContextMenuItem disabled={!canEdit} onClick={act(() => engine.flipLayer(layer.id, 'horizontal', stackScope))}>
        <FlipHorizontal />
        Flip Layer Horizontal
      </ContextMenuItem>
    ),
    'flip-v': (
      <ContextMenuItem disabled={!canEdit} onClick={act(() => engine.flipLayer(layer.id, 'vertical', stackScope))}>
        <FlipVertical />
        Flip Layer Vertical
      </ContextMenuItem>
    ),
    'merge-down': allowOrdering && notBottom ? (
      <ContextMenuItem onClick={act(() => engine.mergeDown(layer.id, { scope: structuralScope }))}>
        <Combine />
        Merge Down
        <ContextMenuShortcut>Ctrl+E</ContextMenuShortcut>
      </ContextMenuItem>
    ) : null,
    'rename': (
      <ContextMenuItem onClick={onRename ?? rename}><Pencil /> Rename…</ContextMenuItem>
    ),
    'properties': (
      <ContextMenuItem onClick={act(() => setRightPanelTab('properties'))}><SlidersHorizontal /> Layer Properties…</ContextMenuItem>
    ),
    'mask-selection': (
      <ContextMenuItem disabled={!canMask} onClick={() => engine.addLayerMask(layer.id, true, stackScope)}>
        <SquareDashed /> Add Mask from Selection
      </ContextMenuItem>
    ),
    'mask-reveal': (
      <ContextMenuItem disabled={!canMask} onClick={() => engine.addLayerMask(layer.id, false, stackScope)}>
        <Square /> Add Mask (Reveal All)
      </ContextMenuItem>
    ),
    'mask-apply': (hasMask ? (
      <ContextMenuItem disabled={layer.locked || layer.kind !== 'raster' || !layer.maskEnabled} onClick={() => engine.deleteLayerMask(layer.id, true, stackScope)}>
        <Stamp /> Apply Mask
      </ContextMenuItem>
    ) : null),
    'mask-delete': (hasMask ? (
      <ContextMenuItem disabled={layer.locked} onClick={() => engine.deleteLayerMask(layer.id, false, stackScope)}>
        <Trash2 /> Delete Mask
      </ContextMenuItem>
    ) : null),
    'vector-mask-toggle': (hasVectorMask ? (
      <ContextMenuItem disabled={layer.locked} onClick={() => engine.toggleVectorMask(layer.id, undefined, stackScope)}>
        <PenTool /> {layer.vectorMask?.enabled ? 'Disable' : 'Enable'} Vector Mask
      </ContextMenuItem>
    ) : null),
    'vector-mask-delete': (hasVectorMask ? (
      <ContextMenuItem disabled={layer.locked} onClick={() => engine.deleteVectorMask(layer.id, stackScope)}>
        <Trash2 /> Delete Vector Mask
      </ContextMenuItem>
    ) : null),
    'clip-toggle': allowClipping ? (
      <ContextMenuItem disabled={!notBottom || layer.locked} onClick={() => useStructuralGroup
        ? engine.toggleSelectedClipping({ scope: structuralScope })
        : engine.toggleClipping(layer.id, { scope: structuralScope })}>
        <CornerDownRight /> {useStructuralGroup ? 'Toggle Clipping for Selection' : layer.clipped ? 'Release Clipping' : 'Clip to Layer Below'}
      </ContextMenuItem>
    ) : null,
    'trim': (layer.kind === 'raster' ? (
      <ContextMenuItem disabled={layer.locked} onClick={() => engine.trimLayerToContent(layer.id, stackScope)}>
        <ScanLine /> Trim to Content
      </ContextMenuItem>
    ) : null),
    'rasterize': (layer.kind !== 'raster' && !layer.locked ? (
      <ContextMenuItem onClick={act(() => useContentGroup
        ? engine.rasterizeSelectedLayers(stackScope)
        : engine.rasterizeLayer(layer.id, { scope: stackScope }))}>
          <SquareDashed />
          {useContentGroup ? `Rasterize ${contentSelectedGroup.length} Layers` : 'Rasterize Layer'}
        </ContextMenuItem>
    ) : null),
  }
  return (
    <ContextMenuContent className="z-50 min-w-56 text-xs max-h-[75vh] overflow-y-auto" aria-label={`Layer actions: ${layer.name}`}>
      <ContextMenuLabel className="text-xs font-medium truncate max-w-64 block">
        {layer.name}
        {layer.locked && <span className="text-muted-foreground font-normal"> · locked</span>}
      </ContextMenuLabel>
      <ContextMenuLabel className="text-[10px] text-muted-foreground pt-0 -mt-2 truncate max-w-64 block">
        <K className="inline size-3 mr-0.5 -mt-0.5 align-middle" aria-hidden />
        {kindLabel[layer.kind] ?? layer.kind}
        {rect && ` · ${Math.round(rect.w)}×${Math.round(rect.h)} · X ${Math.round(rect.x)} Y ${Math.round(rect.y)}`}
      </ContextMenuLabel>
      {LAYER_CONTEXT_MENU_SECTIONS.map(section => {
        const visible = safePreferences.order[section.id].filter(id => !safePreferences.hidden.includes(id) && actions[id] != null)
        if (!visible.length) return null
        return (
          <Fragment key={section.id}>
            <ContextMenuSeparator />
            {visible.map(id => <Fragment key={id}>{actions[id]}</Fragment>)}
          </Fragment>
        )
      })}
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={onCustomize}><Settings2 />Edit context menu…</ContextMenuItem>
    </ContextMenuContent>
  )
}
