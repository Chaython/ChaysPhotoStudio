'use client'

import { useMemo, useState } from 'react'
import { Copy, Eye, EyeOff, MousePointer2, PenTool, Shapes, ShieldCheck, Trash2 } from 'lucide-react'
import { engine } from '../../engine/engine'
import { openPrompt } from '../dialogs/prompt-dialog'
import { useEditorStore } from '../../store'
import type { SavedPath } from '../../types'
import { loadSavedPathIntoPen } from '../../tools/pen'

function pathSummary(path: SavedPath) {
  const n = path.anchors.length
  return `${n} anchor${n === 1 ? '' : 's'} · ${path.closed ? 'closed' : 'open'}`
}

export function PathsPanel() {
  const renderTick = useEditorStore(s => s.renderTick)
  void renderTick
  const setTool = useEditorStore(s => s.setTool)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const paths = engine.activeDoc?.savedPaths ?? []
  const selected = useMemo(
    () => paths.find(p => p.id === selectedIds[selectedIds.length - 1]) ?? paths[paths.length - 1] ?? null,
    [paths, selectedIds],
  )

  const edit = (path: SavedPath) => {
    setSelectedIds([path.id])
    setTool('pen')
    loadSavedPathIntoPen(path)
  }

  const rename = async (path: SavedPath) => {
    const next = (await openPrompt({ title: 'Rename Path', label: 'Path name:', value: path.name }))?.trim()
    if (!next || next === path.name) return
    engine.updateSavedPath(path.id, { name: next }, 'Rename Path')
  }

  return (
    <div className="p-2 flex min-h-0 flex-col gap-2 text-xs" aria-label="Paths panel">
      <div className="flex items-center justify-between">
        <div className="font-medium flex items-center gap-1.5"><PenTool size={13} /> Paths</div>
        <button
          className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
          onClick={() => setTool('pen')}
          title="Activate Pen Tool"
        >
          New Path
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded border border-border">
        {!paths.length ? (
          <div className="p-3 text-[10px] leading-relaxed text-muted-foreground">
            No saved paths. Choose <b>Save Work Path</b> in the Pen tool and press Enter after drawing.
          </div>
        ) : paths.map(path => {
          const active = selected?.id === path.id
          return (
            <div
              key={path.id}
              className={[
                'flex items-center gap-1 border-b border-border/70 px-1.5 py-1.5 last:border-b-0',
                active ? 'bg-primary/10' : 'hover:bg-accent/50',
              ].join(' ')}
              onClick={event => setSelectedIds(current => {
                if (!event.shiftKey) return [path.id]
                return current.includes(path.id)
                  ? current.filter(id => id !== path.id)
                  : [...current, path.id]
              })}
              onDoubleClick={() => edit(path)}
            >
              <button
                className="p-1 text-muted-foreground hover:text-foreground"
                title={path.visible ? 'Hide path overlay' : 'Show path overlay'}
                onClick={e => {
                  e.stopPropagation()
                  engine.updateSavedPath(path.id, { visible: !path.visible }, path.visible ? 'Hide Path' : 'Show Path')
                }}
              >
                {path.visible ? <Eye size={12} /> : <EyeOff size={12} />}
              </button>
              <button
                className="min-w-0 flex-1 text-left"
                onDoubleClick={e => { e.stopPropagation(); rename(path) }}
                title="Double-click name to rename"
              >
                <div className="truncate font-medium">{path.name}</div>
                <div className="truncate text-[9px] text-muted-foreground">{pathSummary(path)}</div>
              </button>
              <button
                className="p-1 text-muted-foreground hover:text-foreground"
                title="Edit with Pen Tool"
                onClick={e => { e.stopPropagation(); edit(path) }}
              >
                <PenTool size={12} />
              </button>
            </div>
          )
        })}
      </div>

      <div className="grid grid-cols-4 gap-1">
        <button
          className="flex items-center justify-center gap-1 rounded border border-border px-1 py-1.5 hover:bg-accent disabled:opacity-40"
          disabled={!selected}
          onClick={() => selected && engine.savedPathToSelection(selected.id, 'new')}
          title="Load path as a selection"
        >
          <MousePointer2 size={11} /> Select
        </button>
        <button
          className="flex items-center justify-center gap-1 rounded border border-border px-1 py-1.5 hover:bg-accent disabled:opacity-40"
          disabled={!selected || !engine.activeLayer || engine.activeLayer.kind === 'adjustment'}
          onClick={() => {
            if (!selected || !engine.activeLayer) return
            engine.addVectorMaskFromPath(engine.activeLayer.id, selected.id)
          }}
          title="Use this path as a non-destructive vector mask on the active layer"
        >
          <ShieldCheck size={11} /> V.Mask
        </button>
        <button
          className="flex items-center justify-center gap-1 rounded border border-border px-1 py-1.5 hover:bg-accent disabled:opacity-40"
          disabled={!selected}
          onClick={() => selected && engine.savedPathToShapeLayer(selected.id)}
          title="Create an editable vector Shape layer from this path"
        >
          <Shapes size={11} /> Shape
        </button>
        <button
          className="flex items-center justify-center gap-1 rounded border border-border px-1 py-1.5 hover:bg-accent disabled:opacity-40"
          disabled={!selected}
          onClick={() => selected && engine.duplicateSavedPath(selected.id)}
        >
          <Copy size={11} /> Copy
        </button>
      </div>

      <div className="rounded border border-border p-1.5 flex flex-col gap-1.5" role="group" aria-label="Pathfinder operations">
        <div className="flex items-center justify-between">
          <span className="font-medium">Pathfinder</span>
          <span className="text-[9px] text-muted-foreground">{selectedIds.length} selected</span>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {([
            ['union', 'Union'],
            ['subtract', 'Minus'],
            ['intersect', 'Intersect'],
            ['exclude', 'Exclude'],
          ] as const).map(([operation, label]) => (
            <button
              key={operation}
              className="rounded border border-border px-1 py-1.5 text-[9px] hover:bg-accent disabled:opacity-40"
              disabled={selectedIds.length < 2 || selectedIds.some(id => !paths.find(path => path.id === id)?.closed)}
              onClick={() => engine.createCompoundShapeFromPaths(selectedIds, operation)}
              title={`Create an editable compound shape: ${operation}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="text-[9px] leading-relaxed text-muted-foreground">
          Shift-click paths to select multiple. Operations create a new editable shape with non-destructive vector-mask components; source paths remain unchanged. Closed paths only.
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Convert path to pixel selection">
        {([
          ['new', 'Replace', 'Replace the pixel selection with this path'],
          ['add', 'Add', 'Add this path to the pixel selection'],
          ['subtract', 'Subtract', 'Subtract this path from the pixel selection'],
          ['intersect', 'Intersect', 'Keep only the pixel selection overlapping this path'],
        ] as const).map(([mode, label, title]) => (
          <button
            key={mode}
            className="rounded border border-border px-1 py-1 text-[9px] hover:bg-accent disabled:opacity-40"
            disabled={!selected}
            onClick={() => selected && engine.savedPathToSelection(selected.id, mode)}
            title={title}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-5 gap-1">
        {([
          ['replace', 'Replace', 'Replace the active layer vector mask with this path'],
          ['add', 'Add', 'Add this path to the active layer vector mask'],
          ['subtract', 'Subtract', 'Subtract this path from the active layer vector mask'],
          ['intersect', 'Intersect', 'Keep only the overlap with this path'],
          ['exclude', 'Exclude', 'Exclude the overlap (XOR) with this path'],
        ] as const).map(([op, label, title]) => (
          <button
            key={op}
            className="rounded border border-border px-1 py-1 text-[9px] hover:bg-accent disabled:opacity-40"
            disabled={!selected || !engine.activeLayer || engine.activeLayer.kind === 'adjustment'}
            onClick={() => {
              if (!selected || !engine.activeLayer) return
              engine.addVectorMaskFromPath(engine.activeLayer.id, selected.id, op)
            }}
            title={title}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1">
        <button
          className="flex-1 rounded border border-border px-1.5 py-1.5 hover:bg-accent disabled:opacity-40"
          disabled={!selected}
          onClick={() => selected && edit(selected)}
        >
          Load in Pen
        </button>
        <button
          className="p-1.5 rounded border border-border hover:bg-destructive/15 hover:text-destructive disabled:opacity-40"
          disabled={!selected}
          title="Delete selected path"
          onClick={() => {
            if (!selected) return
            engine.deleteSavedPath(selected.id)
            setSelectedIds([])
          }}
        >
          <Trash2 size={12} />
        </button>
      </div>

      <div className="text-[9px] leading-relaxed text-muted-foreground">
        Double-click a path to edit it. Saved paths persist in project files. Pixel selections support Replace, Add, Subtract and Intersect. Vector masks also support Exclude without rasterizing the paths.
      </div>
    </div>
  )
}
