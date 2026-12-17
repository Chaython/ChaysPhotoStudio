// ============================================================
// Chay's Photo Studio — seeded commands (TASK 21)
//
// High-value commands migrated from src/editor/constants/menus.ts
// (view ops, layer ops, selection ops, image ops, filter triggers,
// dialog opens and preference toggles). Each id matches the menu
// item it replaces so menus and the command palette address the same
// command. Menu items route through commands.execute(id).
// ============================================================

import { engine } from '../engine/engine'
import { useEditorStore } from '../store'
import { formatCombo, runDeleteKeyAction } from '../shortcuts'
import { openFiles, saveProject, newDocumentFromClipboard } from '../engine/io'
import { IMPORT_ACCEPT } from '../formats'
import { commands } from './registry'
import type { Command } from './registry'
import { replayLastStroke, recordedStrokeCount, defineBrushFromSelection } from '../tools/brush'

const store = () => useEditorStore.getState()
const openDlg = (type: any, props?: any) => store().openDialog(type, props)
const viewport = () => (window as any).__zphotoViewport

function pickImages(accept: string, multiple: boolean, cb: (files: FileList) => void): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.multiple = multiple
  input.onchange = () => { if (input.files?.length) cb(input.files) }
  input.click()
}

/** Effective shortcut for a registry command (user override ?? default). */
function comboFor(id: string, fallback: string): string {
  const ov = store().shortcutOverrides
  return formatCombo((ov && ov[id]) || fallback)
}

/** Effective shortcut for a legacy shortcuts.ts command id — the key space
 *  shared by the keyboard dispatcher and the shortcut editor. Registry ids
 *  and legacy ids differ, so palette labels must read the legacy override. */
function legacyCombo(id: string, fallback: string): string {
  const ov = store().shortcutOverrides
  return formatCombo((ov && ov[id]) || fallback)
}

const C: Command[] = [
  // ---------- File ----------
  { id: 'file-new', title: 'New…', category: 'File', shortcut: () => comboFor('file-new','ctrl+n'), run: () => openDlg('new-doc') },
  { id: 'file-open', title: 'Open…', category: 'File', shortcut: () => comboFor('file-open','ctrl+o'), run: () => pickImages(IMPORT_ACCEPT, true, files => openFiles(Array.from(files))) },
  { id: 'file-save-project', title: 'Save Project', category: 'File', shortcut: () => comboFor('file-save-project','ctrl+s'), run: () => { void saveProject() } },
  { id: 'file-save-project-as', title: 'Save Project As…', category: 'File', shortcut: () => comboFor('file-save-project-as','ctrl+shift+s'), run: () => { void saveProject({ saveAs: true }) } },
  { id: 'file-export', title: 'Export As…', category: 'File', shortcut: () => comboFor('file-export','ctrl+shift+alt+e'), run: () => openDlg('export') },
  { id: 'file-close', title: 'Close', category: 'File', available: () => !!engine.activeDoc, run: () => { const d = engine.activeDoc; if (d) engine.closeDocument(d.id) } },

  // ---------- Edit ----------
  { id: 'edit-undo', title: 'Undo', category: 'Edit', shortcut: () => comboFor('edit-undo','ctrl+z'), available: () => (engine.activeDoc?.history.index ?? 0) > 0, run: () => engine.undo() },
  { id: 'edit-redo', title: 'Redo', category: 'Edit', shortcut: () => comboFor('edit-redo','ctrl+shift+z'), available: () => { const h = engine.activeDoc?.history; return !!h && h.index < h.states.length - 1 }, run: () => engine.redo() },
  { id: 'edit-cut', title: 'Cut', category: 'Edit', shortcut: () => comboFor('edit-cut','ctrl+x'), run: () => engine.cutLayer() },
  { id: 'edit-copy', title: 'Copy Layer', category: 'Edit', shortcut: () => comboFor('edit-copy','ctrl+c'), run: () => engine.copyLayer(false) },
  { id: 'edit-paste', title: 'Paste', category: 'Edit', shortcut: () => comboFor('edit-paste','ctrl+v'), run: () => engine.pasteLayer() },
  { id: 'edit-clear', title: 'Clear Selection', category: 'Edit', shortcut: () => comboFor('edit-clear','backspace'), available: () => !!engine.activeDoc, run: () => engine.deleteSelectionPixels() },
  { id: 'edit-fill-fg', title: 'Fill with Foreground', category: 'Edit', shortcut: () => comboFor('edit-fill-fg','alt+backspace'), run: () => engine.fillSelection(store().fgColor) },
  { id: 'edit-fill-bg', title: 'Fill with Background', category: 'Edit', shortcut: () => comboFor('edit-fill-bg','ctrl+backspace'), run: () => engine.fillSelection(store().bgColor) },
  // Photoshop Edit > Transform > Again. Replays the last committed transform
  // on the active layer/multi-selection, or a target supplied by automation.
  { id: 'transform-again', title: 'Transform Again', category: 'Edit', shortcut: () => legacyCombo('transformAgain','ctrl+shift+t'), available: () => engine.canRepeatTransform(), run: () => { engine.repeatLastTransform() } },
  // Photoshop Edit > Transform > Again with Duplicate. Duplicates the target
  // layer(s) then replays the last transform on the duplicate(s) — step-and-repeat.
  { id: 'transform-again-duplicate', title: 'Transform Again with Duplicate', category: 'Edit', shortcut: () => legacyCombo('transformAgainDuplicate','ctrl+alt+shift+t'), available: () => engine.canRepeatTransform(), run: () => { engine.repeatLastTransformWithDuplicate() } },

  // ---------- Layer ----------
  { id: 'layer-new', title: 'New Layer', category: 'Layer', shortcut: () => comboFor('layer-new','ctrl+shift+n'), run: () => engine.addRasterLayer() },
  { id: 'layer-delete', title: 'Clear Selected Pixels / Delete Layer', category: 'Layer', shortcut: () => comboFor('layer-delete','delete'), available: () => !!engine.activeLayer, run: () => runDeleteKeyAction(!!engine.activeDoc?.selection, () => engine.deleteSelectionPixels(), () => engine.deleteSelectedLayers({ scope: 'global' })) },
  { id: 'layer-duplicate', title: 'Duplicate Entire Layer', category: 'Layer', run: () => engine.duplicateSelectedLayers({ scope: 'global' }) },
  { id: 'layer-merge-down', title: 'Merge Down', category: 'Layer', shortcut: () => comboFor('layer-merge-down','ctrl+e'), available: () => engine.canMutateLayerStack('view'), run: () => engine.mergeDown(undefined, { scope: 'view' }) },
  { id: 'layer-merge-visible', title: 'Merge Visible', category: 'Layer', shortcut: () => comboFor('layer-merge-visible','ctrl+shift+e'), available: () => engine.canMutateLayerStack('view'), run: () => engine.mergeVisible({ scope: 'view' }) },
  { id: 'layer-flatten', title: 'Flatten Image', category: 'Layer', available: () => engine.canMutateLayerStack('view'), run: () => engine.flatten({ scope: 'view' }) },
  { id: 'layer-lock', title: 'Lock Selected Layers', category: 'Layer', available: () => engine.canSetSelectedLayersLocked(true), run: () => engine.setSelectedLayersLocked(true) },
  { id: 'layer-unlock', title: 'Unlock Selected Layers', category: 'Layer', available: () => engine.canSetSelectedLayersLocked(false), run: () => engine.setSelectedLayersLocked(false) },

  // ---------- Select ----------
  { id: 'sel-all', title: 'Select All', category: 'Select', shortcut: () => comboFor('sel-all','ctrl+a'), run: () => engine.selectAll() },
  { id: 'sel-deselect', title: 'Deselect', category: 'Select', shortcut: () => comboFor('sel-deselect','ctrl+d'), run: () => engine.deselect() },
  { id: 'sel-inverse', title: 'Inverse', category: 'Select', shortcut: () => comboFor('sel-inverse','ctrl+shift+i'), run: () => engine.invertSelection() },
  { id: 'sel-reselect', title: 'Reselect', category: 'Select', shortcut: () => comboFor('sel-reselect','ctrl+shift+d'), available: () => engine.canReselectSelection(), run: () => engine.reselectSelection() },
  { id: 'sel-grow-color', title: 'Grow Selection (Color Aware)', category: 'Select', available: () => !!engine.activeDoc?.selection, run: () => { engine.selectionGrowColorAware(32, 2) } },

  // ---------- Image ----------
  { id: 'img-size', title: 'Image Size…', category: 'Image', shortcut: () => comboFor('img-size','ctrl+alt+i'), run: () => openDlg('image-size') },
  { id: 'img-canvas-size', title: 'Canvas Size…', category: 'Image', shortcut: () => comboFor('img-canvas-size','ctrl+alt+c'), run: () => openDlg('canvas-size') },
  { id: 'img-rotate-90cw', title: 'Rotate 90° CW', category: 'Image', run: () => engine.rotateCanvas(90) },
  { id: 'img-flip-h', title: 'Flip Canvas Horizontal', category: 'Image', run: () => engine.flipCanvas('horizontal') },
  { id: 'img-auto-tone', title: 'Auto Tone', category: 'Image', shortcut: () => comboFor('img-auto-tone','ctrl+shift+l'), run: () => void engine.autoCorrectAsync('tone') },

  // ---------- View ----------
  { id: 'view-zoom-in', title: 'Zoom In', category: 'View', shortcut: () => comboFor('view-zoom-in','ctrl+='), run: () => engine.zoomBy(1.25) },
  { id: 'view-zoom-out', title: 'Zoom Out', category: 'View', shortcut: () => comboFor('view-zoom-out','ctrl+-'), run: () => engine.zoomBy(1 / 1.25) },
  { id: 'view-fit', title: 'Fit on Screen', category: 'View', shortcut: () => comboFor('view-fit','ctrl+0'), run: () => { const v = viewport(); v?.fit() } },
  { id: 'view-100', title: 'Actual Pixels (100%)', category: 'View', shortcut: () => comboFor('view-100','ctrl+1'), run: () => engine.setZoom(1) },
  { id: 'view-rulers', title: 'Rulers', category: 'View', shortcut: () => comboFor('view-rulers','ctrl+r'), run: () => store().setViewPref('showRulers', !store().view.showRulers) },
  { id: 'view-grid', title: 'Show Grid', category: 'View', shortcut: () => comboFor('view-grid',"ctrl+'"), run: () => store().setViewPref('showGrid', !store().view.showGrid) },
  { id: 'view-gpu', title: 'GPU Acceleration', category: 'View', available: () => engine.gpuInfo().supported, run: () => engine.setGpuAccelerated(!engine.isGpuEnabled()) },

  // ---------- Filter ----------
  { id: 'filter-last', title: 'Last Filter', category: 'Filter', shortcut: () => comboFor('filter-last','ctrl+f'), available: () => engine.canRepeatLastFilter(), run: () => { void engine.repeatLastFilter() } },
  { id: 'f-gaussian-blur', title: 'Gaussian Blur…', category: 'Filter', available: () => !!engine.activeLayer, run: () => openDlg('gaussian-blur', { layerId: engine.activeLayer?.id }) },
  { id: 'f-box-blur', title: 'Box Blur…', category: 'Filter', available: () => !!engine.activeLayer, run: () => openDlg('box-blur', { layerId: engine.activeLayer?.id }) },
  { id: 'f-motion-blur', title: 'Motion Blur…', category: 'Filter', available: () => !!engine.activeLayer, run: () => openDlg('motion-blur', { layerId: engine.activeLayer?.id }) },
  { id: 'f-twirl', title: 'Twirl…', category: 'Filter', available: () => !!engine.activeLayer, run: () => openDlg('twirl', { layerId: engine.activeLayer?.id }) },
  { id: 'f-clouds', title: 'Clouds…', category: 'Filter', available: () => !!engine.activeLayer, run: () => openDlg('clouds', { layerId: engine.activeLayer?.id }) },

  // ---------- Brush (Task 22 — brush engine parity P2-7b) ----------
  // Stroke replay: the last committed brush/pencil stroke (bounded engine-
  // level recording in tools/brush.ts — session-only, never persisted).
  { id: 'brush-replay-stroke', title: 'Replay Last Stroke', category: 'Brush', available: () => recordedStrokeCount() > 0, run: () => { replayLastStroke() } },
  // Define Brush from Selection: the selection's pixels become a new
  // session-scoped tip in the procedural tip library and the active Brush tip.
  { id: 'brush-define-from-selection', title: 'Define Brush from Selection', category: 'Brush', available: () => !!engine.activeDoc?.selection, run: () => { defineBrushFromSelection() } },
]

export const SEEDED_COMMANDS = C

export function seedCommands(registry = commands): void {
  registry.registerMany(C)
}


// Register the seeded commands on import so any consumer of the registry gets them.
seedCommands()
