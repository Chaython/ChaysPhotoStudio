// Headless Artboard Layer Assignment regression test.
// Verifies that layers can be assigned to specific artboards via setLayerProps,
// and that layersForArtboard filters correctly.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Engine, engine as editorEngine } from '../src/editor/engine/engine'
import { compositeDocument } from '../src/editor/engine/document'
import { artboardTool } from '../src/editor/tools/artboard-tool'
import { moveTool } from '../src/editor/tools/move'
import { findImageFrameAtDocPoint, frameTool } from '../src/editor/tools/frame-tool'
import { gimpTransformTargetIds } from '../src/editor/tools/gimp-transform'
import { useEditorStore } from '../src/editor/store'
import { layersForActiveArtboard, layersForArtboard, partitionLayersByArtboard } from '../src/editor/artboards'
import type { PsDocument } from '../src/editor/types'

// ---------------------------------------------------------------- fake canvas

class FakeCanvas {
  width: number
  height: number
  pixel = 0
  constructor(w: number, h: number) { this.width = w; this.height = h }
  getContext(kind: string) {
    if (kind !== '2d') return null
    return {
      drawImage: (source: FakeCanvas) => { this.pixel = source.pixel },
      clearRect: () => { this.pixel = 0 },
      getContextAttributes: () => ({ colorType: 'unorm8', colorSpace: 'srgb' }),
      getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4), width: this.width, height: this.height }),
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4), width, height,
      }),
      putImageData: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      closePath: () => {},
      rect: () => {},
      moveTo: () => {},
      lineTo: () => {},
      bezierCurveTo: () => {},
      fill: () => {},
      stroke: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      setTransform: () => {},
      transform: () => {},
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      imageSmoothingEnabled: true,
    }
  }
}

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { createElement: () => new FakeCanvas(1, 1) },
})

function fakeCanvas(pixel: number): HTMLCanvasElement {
  const canvas = new FakeCanvas(200, 200)
  canvas.pixel = pixel
  return canvas as unknown as HTMLCanvasElement
}

// ---------------------------------------------------------------- test

{
  const raw = new Engine()
  const doc = {
    id: 'd1', name: 'Test', width: 200, height: 200,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [{
      id: 'l1', name: 'Layer 1', kind: 'raster', visible: true, opacity: 100,
      blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(11),
      source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
      transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
      adjustment: null, text: null, shape: null, blendIf: null, fx: null,
      _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
    }, {
      id: 'l2', name: 'Layer 2', kind: 'raster', visible: true, opacity: 100,
      blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(22),
      source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
      transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
      adjustment: null, text: null, shape: null, blendIf: null, fx: null,
      _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
    }],
    activeLayerId: 'l1', selection: null, channelView: 'rgb',
    channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null,
    _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
    artboards: [
      { id: 'a1', name: 'Artboard 1', x: 0, y: 0, width: 100, height: 100, visibleLayerIds: ['l1', 'l2'] },
      { id: 'a2', name: 'Artboard 2', x: 100, y: 0, width: 100, height: 100 },
    ],
    activeArtboardId: null,
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  raw.docs.push(doc)
  raw.setActiveDocument(doc.id)
  // The Artboard tool uses the application engine singleton.
  editorEngine.docs.push(doc)
  editorEngine.setActiveDocument(doc.id)

  // Initially no artboard assignment: layers appear in all artboards
  const board1 = doc.artboards![0]
  const board2 = doc.artboards![1]
  // The active artboard uses the CPU compositor, and its explicit inclusion
  // list is the same filter used by the derived Pages tree.
  doc.activeArtboardId = 'a1'
  assert.equal((compositeDocument(doc) as unknown as FakeCanvas).pixel, 22,
    'the active artboard composites its included layer stack')
  board1.visibleLayerIds = ['l1']
  assert.equal((compositeDocument(doc) as unknown as FakeCanvas).pixel, 11,
    'the active artboard inclusion list isolates excluded layers from rendering')
  board1.visibleLayerIds = ['l1', 'l2']
  doc.activeArtboardId = null
  assert.equal(layersForArtboard(doc.layers, board1).length, 2, 'no artboardId: appears in all artboards')
  assert.equal(layersForArtboard(doc.layers, board2).length, 2, 'no artboardId: appears in all artboards')

  // Assign Layer 1 to Artboard 1
  raw.setLayerProps('l1', { artboardId: 'a1' }, { history: false, scope: 'global' })
  assert.equal(doc.layers.find(l => l.id === 'l1')!.artboardId, 'a1', 'artboardId set on layer')

  assert.equal(layersForArtboard(doc.layers, board1).length, 2, 'L1 assigned to A1: still appears in A1')
  assert.equal(layersForArtboard(doc.layers, board2).length, 1, 'L1 assigned to A1: only L2 in A2')
  assert.equal(layersForArtboard(doc.layers, board2)[0].id, 'l2', 'L2 is the only layer in A2')

  // Assign Layer 1 to Artboard 2
  raw.setLayerProps('l1', { artboardId: 'a2' }, { history: false, scope: 'global' })
  assert.equal(layersForArtboard(doc.layers, board1).length, 1, 'L1 moved to A2: only L2 in A1')
  assert.equal(layersForArtboard(doc.layers, board2).length, 2, 'L1 moved to A2: both layers in A2')

  // Clear artboard assignment (back to all)
  raw.setLayerProps('l1', { artboardId: undefined }, { history: false, scope: 'global' })
  assert.equal(layersForArtboard(doc.layers, board1).length, 2, 'artboardId cleared: L1 back in A1')
  assert.equal(layersForArtboard(doc.layers, board2).length, 2, 'artboardId cleared: L1 back in A2')

  // A clipped child whose global clip base belongs to another artboard must
  // not be promoted to an independent base in the active artboard.
  raw.setLayerProps('l1', { artboardId: 'a2' }, { history: false, scope: 'global' })
  raw.setLayerProps('l2', { artboardId: 'a1', clipped: true }, { history: false, scope: 'global' })
  doc.activeArtboardId = 'a1'
  assert.equal(layersForArtboard(doc.layers, board1).length, 0,
    'an orphaned clipped child is not part of the effective artboard stack')
  assert.equal((compositeDocument(doc) as unknown as FakeCanvas).pixel, 0,
    'an orphaned clipped child does not render as an un-clipped base')
  raw.setLayerProps('l2', { clipped: false }, { history: false, scope: 'global' })
  raw.setLayerProps('l1', { artboardId: undefined }, { history: false, scope: 'global' })
  raw.setLayerProps('l2', { artboardId: undefined }, { history: false, scope: 'global' })

  // Duplicating a board clones its directly assigned layers. Shared layers stay
  // shared, and an explicit inclusion list points at the copied layer ids.
  raw.setLayerProps('l1', { artboardId: 'a1' }, { history: false, scope: 'global' })
  doc.activeArtboardId = 'a1'
  doc.activeLayerId = 'l1'
  doc.selectedLayerIds = ['l1']
  raw.pushHistory('Artboard baseline')
  const duplicate = raw.duplicateArtboard('a1')
  assert.ok(duplicate, 'the artboard is duplicated')
  assert.notEqual(duplicate!.id, 'a1')
  assert.equal(doc.activeArtboardId, duplicate!.id)
  assert.equal(doc.layers.find(layer => layer.id === 'l1')?.artboardId, 'a1',
    'the source layer keeps its source artboard')
  const copiedLayer = doc.layers.find(layer => layer.id !== 'l1' && layer.id !== 'l2')
  assert.ok(copiedLayer, 'the directly assigned layer is cloned')
  assert.equal(copiedLayer!.artboardId, duplicate!.id)
  assert.deepEqual(duplicate!.visibleLayerIds, [copiedLayer!.id, 'l2'],
    'the copied inclusion list is remapped while shared ids stay shared')
  assert.equal(doc.layers.find(layer => layer.id === 'l2')?.artboardId, undefined,
    'shared layers are not cloned')
  assert.equal(doc.history.index, 1, 'the artboard and layer copies are one History step')
  assert.deepEqual(doc.selectedLayerIds, [copiedLayer!.id],
    'the duplicate carries the selected source layer into its effective stack')
  assert.equal(doc.activeLayerId, copiedLayer!.id,
    'the duplicate activates its remapped selected layer')
  raw.undo()
  assert.equal(doc.artboards?.length, 2, 'Undo removes the duplicated artboard')
  assert.equal(doc.layers.length, 2, 'Undo removes the copied layer')
  assert.equal(doc.activeArtboardId, 'a1', 'Undo restores the captured artboard context')
  assert.deepEqual(doc.selectedLayerIds, ['l1'], 'Undo restores the captured layer selection')
  assert.equal(doc.activeLayerId, 'l1', 'Undo restores the captured active layer')
  raw.redo()
  assert.equal(doc.artboards?.length, 3, 'Redo restores the duplicated artboard')
  assert.equal(doc.activeArtboardId, duplicate!.id, 'Redo restores the duplicated artboard context')
  assert.deepEqual(doc.selectedLayerIds, [copiedLayer!.id], 'Redo restores the remapped selection')
  assert.equal(doc.activeLayerId, copiedLayer!.id, 'Redo restores the remapped active layer')

  // An explicitly empty selection is an editing state, not a request to revive
  // the active layer when an artboard is duplicated or undone.
  doc.selectedLayerIds = []
  doc.activeLayerId = null
  raw.pushHistory('Empty artboard selection baseline')
  const emptyDuplicate = raw.duplicateArtboard('a1')
  assert.ok(emptyDuplicate)
  assert.deepEqual(doc.selectedLayerIds, [],
    'duplicating an artboard preserves an explicitly empty selection')
  assert.equal(doc.activeLayerId, null,
    'duplicating an artboard does not create an active target from an empty selection')
  raw.undo()
  assert.deepEqual(doc.selectedLayerIds, [],
    'Undo preserves an explicitly empty selection')
  assert.equal(doc.activeLayerId, null, 'Undo keeps an empty selection inactive')
  raw.redo()
  assert.deepEqual(doc.selectedLayerIds, [],
    'Redo preserves an explicitly empty selection')
  assert.equal(doc.activeLayerId, null, 'Redo keeps an empty selection inactive')

  // Alt-delete removes the board under the pointer, but it must not reset an
  // unrelated active board to the shared Canvas view.
  raw.setActiveArtboard('a1')
  artboardTool.onPointerDown?.({
    docX: 150, docY: 50, rawX: 150, rawY: 50,
    shift: false, alt: true, ctrl: false, meta: false,
    pressure: 1, tiltX: 0, tiltY: 0, twist: 0,
    button: 0, pointerType: 'mouse', isStart: true, isEnd: false,
  })
  assert.equal(doc.artboards?.some(board => board.id === 'a2'), false,
    'Alt-delete removes the artboard under the pointer')
  assert.equal(doc.activeArtboardId, 'a1',
    'Alt-delete preserves an unrelated active artboard')

  console.log('artboard layer assignment validator: all checks passed')
}

{
  const mergeEngine = new Engine()
  const layer = (id: string, pixel: number, artboardId?: string) => ({
    id, name: id, kind: 'raster', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(pixel),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    artboardId, _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const mergeDoc = {
    id: 'merge-doc', name: 'Merge guards', width: 200, height: 200,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [layer('lower', 11, 'board-a'), layer('upper', 22, 'board-b')],
    activeLayerId: 'upper', selectedLayerIds: ['upper'], selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [{
      id: 'board-a', name: 'A', x: 0, y: 0, width: 100, height: 100,
      visibleLayerIds: ['lower', 'upper'],
    }],
    activeArtboardId: 'board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  mergeEngine.docs.push(mergeDoc)
  mergeEngine.setActiveDocument(mergeDoc.id)

  mergeEngine.mergeDown('upper', { scope: 'view' })
  assert.equal(mergeDoc.layers.length, 2,
    'Merge Down does not mutate the global stack from an active artboard')
  mergeEngine.mergeVisible({ scope: 'view' })
  assert.equal(mergeDoc.layers.length, 2,
    'Merge Visible does not replace the global stack from an active artboard')
  mergeEngine.flatten({ scope: 'view' })
  assert.equal(mergeDoc.layers.length, 2,
    'Flatten Image does not replace the global stack from an active artboard')
  mergeEngine.reorderLayer('upper', 0, { scope: 'view' })
  assert.deepEqual(mergeDoc.layers.map(entry => entry.id), ['lower', 'upper'],
    'view-scoped ordering does not mutate the global stack from an active artboard')
  mergeEngine.toggleClipping('upper', { scope: 'view' })
  assert.equal(mergeDoc.layers[1].clipped, false,
    'view-scoped clipping does not mutate the global stack from an active artboard')
  mergeEngine.reorderLayer('upper', 0, { scope: 'global' })
  assert.deepEqual(mergeDoc.layers.map(entry => entry.id), ['upper', 'lower'],
    'the flat Layers panel can explicitly reorder the global stack')
  mergeEngine.toggleClipping('lower', { scope: 'global' })
  assert.equal(mergeDoc.layers[1].clipped, true,
    'the flat Layers panel can explicitly clip a global layer')
  mergeDoc.layers[1].clipped = false
  mergeDoc.layers = [mergeDoc.layers[1], mergeDoc.layers[0]]

  mergeDoc.activeArtboardId = null
  mergeEngine.mergeDown('upper')
  assert.equal(mergeDoc.layers.length, 2,
    'Merge Down refuses layers with different artboard assignments')

  mergeDoc.layers[0].artboardId = 'board-a'
  mergeDoc.layers[1].artboardId = 'board-a'
  mergeEngine.mergeDown('upper', { scope: 'global' })
  assert.equal(mergeDoc.layers.length, 1,
    'the flat Layers panel can merge two layers with the same assignment')
  assert.equal(mergeDoc.layers[0].artboardId, 'board-a',
    'the merged layer keeps its artboard assignment')
  assert.deepEqual(mergeDoc.artboards?.[0].visibleLayerIds, [mergeDoc.layers[0].id],
    'the merged layer replaces old ids in an explicit inclusion list')

  console.log('artboard merge and clipping guard validator: all checks passed')
}

{
  // A derived branch cannot silently mutate the shared stack. The Pages tree
  // uses an explicit global scope and discloses that scope before it invokes
  // Duplicate or Delete.
  const scopeEngine = new Engine()
  const scopeLayer = {
    id: 'scope-layer', name: 'Scope layer', kind: 'raster', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(7),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    artboardId: 'scope-board', _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  }
  const scopeDoc = {
    id: 'scope-doc', name: 'Scope', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [scopeLayer], activeLayerId: scopeLayer.id,
    selectedLayerIds: [scopeLayer.id], selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [{
      id: 'scope-board', name: 'Scope board', x: 0, y: 0, width: 100, height: 100,
      visibleLayerIds: [scopeLayer.id],
    }],
    activeArtboardId: 'scope-board',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  scopeEngine.docs.push(scopeDoc)
  scopeEngine.setActiveDocument(scopeDoc.id)

  assert.deepEqual(scopeEngine.duplicateSelectedLayers({ scope: 'view' }), [],
    'a view-scoped duplicate does not mutate the global stack')
  assert.equal(scopeEngine.duplicateLayer(scopeLayer.id, { scope: 'view' }), null,
    'a view-scoped single-layer duplicate does not mutate the global stack')
  scopeEngine.deleteSelectedLayers({ scope: 'view' })
  scopeEngine.deleteLayer(scopeLayer.id, { scope: 'view' })
  assert.deepEqual(scopeDoc.layers.map(layer => layer.id), [scopeLayer.id],
    'view-scoped Delete does not mutate the global stack')

  const globalCopies = scopeEngine.duplicateSelectedLayers({ scope: 'global' })
  assert.equal(globalCopies.length, 1,
    'an explicitly global duplicate may mutate the shared stack')
  assert.equal(scopeDoc.layers.length, 2,
    'the explicitly global duplicate is visible in the shared stack')
  scopeEngine.deleteLayer(scopeLayer.id, { scope: 'global' })
  assert.equal(scopeDoc.layers.length, 1,
    'an explicitly global single-layer delete may mutate the shared stack')
  scopeEngine.deleteSelectedLayers({ scope: 'global' })
  assert.equal(scopeDoc.layers.length, 0,
    'an explicitly global selected-layer delete may mutate the shared stack')

  console.log('derived-view mutation scope and explicit global stack validator: all checks passed')
}

{
  // The Pages tree sends content edits through view scope and structural
  // Duplicate/Delete through global scope. Prove both halves against one
  // cross-branch selection: Transform/Rasterize stay in the active branch,
  // while Duplicate/Delete retain the complete authoritative selection.
  const scopeEngine = new Engine()
  const shapeLayer = (id: string, artboardId: string, x: number) => ({
    id, name: id, kind: 'shape', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(1),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null,
    text: null,
    shape: {
      shape: 'rect', x, y: 10, w: 10, h: 10, radius: 0,
      fill: '#336699', fillOpacity: 100,
      stroke: null, strokeWidth: 0, strokeOpacity: 100,
      strokeAlign: 'center', lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
    },
    blendIf: null, fx: null, artboardId, _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const activeLayer = shapeLayer('pages-active', 'pages-board-a', 10)
  const transformLayer = shapeLayer('pages-transform', 'pages-board-a', 30)
  const transformLayer2 = shapeLayer('pages-transform-2', 'pages-board-a', 45)
  const crossBranchLayer = shapeLayer('pages-cross-branch', 'pages-board-b', 70)
  const scopeDoc = {
    id: 'pages-tree-scope-doc', name: 'Pages tree scope', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [activeLayer, transformLayer, transformLayer2, crossBranchLayer],
    activeLayerId: activeLayer.id,
    selectedLayerIds: [activeLayer.id, crossBranchLayer.id],
    selection: null, channelView: 'rgb', channelTarget: 'composite',
    channelEditingTarget: null, savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [
      { id: 'pages-board-a', name: 'A', x: 0, y: 0, width: 50, height: 100 },
      { id: 'pages-board-b', name: 'B', x: 50, y: 0, width: 50, height: 100 },
    ],
    activeArtboardId: 'pages-board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  scopeEngine.docs.push(scopeDoc)
  scopeEngine.setActiveDocument(scopeDoc.id)

  scopeEngine.rasterizeSelectedLayers('view')
  assert.equal(activeLayer.kind, 'raster',
    'the Pages-tree view-scoped Rasterize changes an active-branch layer')
  assert.equal(crossBranchLayer.kind, 'shape',
    'the Pages-tree view-scoped Rasterize never changes a cross-branch layer')
  assert.ok(scopeEngine.layerContentRect(transformLayer.id),
    'the Pages-tree Transform fixture has transformable active-branch content')
  assert.ok(scopeEngine.layerContentRect(transformLayer2.id),
    'the second Pages-tree Transform fixture has transformable active-branch content')
  assert.equal(scopeEngine.transformSelectedLayers(
    [transformLayer.id, transformLayer2.id, crossBranchLayer.id],
    { mode: 'scale', scaleX: 2, scaleY: 2 },
    'view',
  ), true, 'the Pages-tree view-scoped Transform accepts its eligible subset')
  assert.equal(transformLayer.kind, 'raster',
    'the Pages-tree view-scoped Transform changes an active-branch layer')
  assert.equal(crossBranchLayer.kind, 'shape',
    'the Pages-tree view-scoped Transform never changes a cross-branch layer')

  const copies = scopeEngine.duplicateSelectedLayers({ scope: 'global' })
  assert.equal(copies.length, 2,
    'the Pages-tree global Duplicate retains the complete cross-branch selection')
  assert.ok(copies.some(copy => copy.artboardId === 'pages-board-b'),
    'the global Duplicate includes the selected cross-branch layer')
  scopeEngine.deleteSelectedLayers({ scope: 'global' })
  assert.equal(scopeDoc.layers.filter(layer => copies.some(copy => copy.id === layer.id)).length, 0,
    'the Pages-tree global Delete removes the complete copied selection')

  console.log('Pages-tree Transform/Rasterize view scope and global Duplicate/Delete regression passed')
}

{
  // A shared layer that one artboard includes and another excludes cannot be
  // merged down: the merged pixels would leak the excluded source into a
  // branch that only included one side of the pair.
  const mergeEngine = new Engine()
  const layer = (id: string, visible = true) => ({
    id, name: id, kind: 'raster', visible, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(1),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const doc = {
    id: 'one-sided-merge-doc', name: 'One-sided merge', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [layer('lower'), layer('upper')],
    activeLayerId: 'upper', selectedLayerIds: ['upper'], selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [{
      id: 'board-a', name: 'A', x: 0, y: 0, width: 50, height: 100,
      visibleLayerIds: ['upper'],
    }, {
      id: 'board-b', name: 'B', x: 50, y: 0, width: 50, height: 100,
      visibleLayerIds: ['lower'],
    }],
    activeArtboardId: 'board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  mergeEngine.docs.push(doc)
  mergeEngine.setActiveDocument(doc.id)
  mergeEngine.mergeDown('upper', { scope: 'global' })
  assert.equal(doc.layers.length, 2,
    'Merge Down refuses sources with different artboard inclusion')
  assert.deepEqual(doc.artboards?.[0].visibleLayerIds, ['upper'],
    'a refused Merge Down leaves the source inclusion list unchanged')
  assert.deepEqual(doc.artboards?.[1].visibleLayerIds, ['lower'],
    'a refused Merge Down does not leak content into another board')

  console.log('one-sided Merge Down inclusion validator: all checks passed')
}

{
  // Destructive global operations must keep the derived artboard branches
  // valid. A stale allow-list must not leave the active branch empty.
  const mergeEngine = new Engine()
  const layer = (id: string, visible = true) => ({
    id, name: id, kind: 'raster', visible, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(1),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const doc = {
    id: 'global-flatten-doc', name: 'Global flatten', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [layer('visible'), layer('hidden', false)],
    activeLayerId: 'visible', selectedLayerIds: ['visible'], selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [{
      id: 'board-a', name: 'A', x: 0, y: 0, width: 100, height: 100,
      visibleLayerIds: ['visible', 'hidden'],
    }],
    activeArtboardId: 'board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  mergeEngine.docs.push(doc)
  mergeEngine.setActiveDocument(doc.id)
  mergeEngine.flatten({ scope: 'global' })
  assert.equal(doc.layers.length, 1, 'Flatten replaces the global layer stack')
  assert.equal(layersForArtboard(doc.layers, doc.artboards![0]).length, 1,
    'Flatten keeps the active artboard branch non-empty')
  assert.deepEqual(doc.artboards![0].visibleLayerIds, [doc.layers[0].id],
    'Flatten replaces stale artboard inclusion ids')

  console.log('global Flatten artboard consistency validator: all checks passed')
}

{
  // Merge Visible has the same derived-branch obligation as Flatten: the
  // replacement layer must be present in every explicit inclusion list.
  const mergeEngine = new Engine()
  const layer = (id: string, visible = true) => ({
    id, name: id, kind: 'raster', visible, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(1),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const doc = {
    id: 'global-merge-visible-doc', name: 'Global merge visible', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [layer('visible'), layer('hidden', false)],
    activeLayerId: 'visible', selectedLayerIds: ['visible'], selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [{
      id: 'board-a', name: 'A', x: 0, y: 0, width: 100, height: 100,
      visibleLayerIds: ['visible', 'hidden'],
    }],
    activeArtboardId: 'board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  mergeEngine.docs.push(doc)
  mergeEngine.setActiveDocument(doc.id)
  mergeEngine.mergeVisible({ scope: 'global' })
  const merged = doc.layers.find(entry => entry.name === 'Merged Visible')
  assert.ok(merged, 'Merge Visible creates the replacement layer')
  assert.ok(doc.artboards![0].visibleLayerIds!.includes(merged!.id),
    'Merge Visible puts the replacement into the artboard inclusion list')
  assert.equal(layersForArtboard(doc.layers, doc.artboards![0]).length, 2,
    'Merge Visible keeps the active artboard branch valid')

  console.log('global Merge Visible artboard consistency validator: all checks passed')
}

{
  // A global clipping toggle must not create an orphaned child whose base is
  // absent from the artboard that includes the child.
  const clippingEngine = new Engine()
  const layer = (id: string, artboardId: string) => ({
    id, name: id, kind: 'raster', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(1),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    artboardId, _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const doc = {
    id: 'cross-board-clip-doc', name: 'Cross-board clipping', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [layer('base', 'board-b'), layer('child', 'board-a')],
    activeLayerId: 'child', selectedLayerIds: ['child'], selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [{
      id: 'board-a', name: 'A', x: 0, y: 0, width: 50, height: 100,
      visibleLayerIds: ['child'],
    }, {
      id: 'board-b', name: 'B', x: 50, y: 0, width: 50, height: 100,
      visibleLayerIds: ['base'],
    }],
    activeArtboardId: 'board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  clippingEngine.docs.push(doc)
  clippingEngine.setActiveDocument(doc.id)
  clippingEngine.toggleClipping('child', { scope: 'global' })
  assert.equal(doc.layers[1].clipped, true,
    'the authoritative Layers panel can apply a global clipping relationship')
  assert.equal(layersForArtboard(doc.layers, doc.artboards![0]).length, 0,
    'an orphaned clipped child is never rendered as an independent base')
  const partition = partitionLayersByArtboard(doc.layers, doc.artboards!)
  assert.ok(partition.artboards[0].directlyAssignedLayers.some(layer => layer.id === 'child'),
    'the child keeps its direct artboard assignment in the derived tree')
  assert.ok(partition.artboards[0].excludedLayers.some(layer => layer.id === 'child'),
    'the Pages tree exposes the child as excluded when its base is unavailable')

  console.log('cross-artboard clipping validator: all checks passed')
}

{
  // Move-tool preview and commit must use the active artboard's effective
  // stack. A stale cross-board selection cannot smuggle excluded or other-board
  // layers into the gesture.
  const moveLayer = (id: string, artboardId?: string) => ({
    id, name: id, kind: 'raster', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: fakeCanvas(1),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    artboardId, _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const moveDoc = {
    id: 'move-scope-doc', name: 'Move scope', width: 200, height: 200,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [
      moveLayer('eligible-a'),
      moveLayer('eligible-b'),
      moveLayer('excluded'),
      moveLayer('other-board', 'board-b'),
    ],
    activeLayerId: 'eligible-a',
    selectedLayerIds: ['eligible-a', 'eligible-b', 'excluded', 'other-board'],
    selection: null, channelView: 'rgb', channelTarget: 'composite',
    channelEditingTarget: null, savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null,
    _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
    artboards: [{
      id: 'board-a', name: 'A', x: 0, y: 0, width: 100, height: 100,
      visibleLayerIds: ['eligible-a', 'eligible-b'],
    }, {
      id: 'board-b', name: 'B', x: 100, y: 0, width: 100, height: 100,
    }],
    activeArtboardId: 'board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  editorEngine.docs.push(moveDoc)
  editorEngine.setActiveDocument(moveDoc.id)
  useEditorStore.getState().setToolOption('move', 'autoSelect', false)
  useEditorStore.getState().setToolOption('move', 'showTransformControls', false)

  const pointer = (docX: number, docY: number) => ({
    docX, docY, rawX: docX, rawY: docY,
    shift: false, alt: false, ctrl: false, meta: false,
    pressure: 1, tiltX: 0, tiltY: 0, twist: 0,
    button: 0, pointerType: 'mouse', isStart: true, isEnd: false,
  })
  moveTool.onPointerDown?.(pointer(10, 10))
  moveTool.onPointerMove?.(pointer(20, 25))
  const eligibleA = moveDoc.layers.find(layer => layer.id === 'eligible-a')!
  const eligibleB = moveDoc.layers.find(layer => layer.id === 'eligible-b')!
  const excluded = moveDoc.layers.find(layer => layer.id === 'excluded')!
  const otherBoard = moveDoc.layers.find(layer => layer.id === 'other-board')!
  assert.equal(eligibleA.offsetX, 10,
    'Move preview transforms an eligible active-artboard layer')
  assert.equal(eligibleB.offsetY, 15,
    'Move preview transforms the eligible active-artboard selection')
  assert.equal(excluded.offsetX, 0,
    'Move preview never transforms a layer excluded by the active artboard')
  assert.equal(excluded.offsetY, 0,
    'Move preview never transforms a layer excluded by the active artboard')
  assert.equal(otherBoard.offsetX, 0,
    'Move preview never transforms a layer assigned to another artboard')
  assert.equal(otherBoard.offsetY, 0,
    'Move preview never transforms a layer assigned to another artboard')
  moveTool.onPointerUp?.(pointer(20, 25))
  assert.equal(excluded.offsetX, 0,
    'Move commit never transforms a layer excluded by the active artboard')
  assert.equal(otherBoard.offsetX, 0,
    'Move commit never transforms a layer assigned to another artboard')

  console.log('active-artboard Move preview and commit scope validator: all checks passed')
}

{
  const branchEngine = new Engine()
  const branchLayer = (id: string, artboardId?: string) => ({
    id, name: id, kind: 'raster', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: null,
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    artboardId, _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const branchDoc = {
    id: 'branch-selection-doc', name: 'Branch selection', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [branchLayer('a', 'board-a'), branchLayer('b', 'board-b'), branchLayer('shared')],
    activeLayerId: 'a', selectedLayerIds: ['a'], selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null,
    _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
    artboards: [
      { id: 'board-a', name: 'A', x: 0, y: 0, width: 50, height: 100 },
      { id: 'board-b', name: 'B', x: 50, y: 0, width: 50, height: 100 },
    ],
    activeArtboardId: 'board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  branchEngine.docs.push(branchDoc)
  branchEngine.setActiveDocument(branchDoc.id)

  branchEngine.selectLayerInBranch('b', {
    activeArtboardId: 'board-b', order: ['b', 'shared'], ctrlKey: true,
  })
  assert.equal(branchDoc.activeArtboardId, 'board-b',
    'a branch selection activates the destination artboard')
  assert.deepEqual(branchDoc.selectedLayerIds, ['a', 'b'],
    'Ctrl selection preserves a layer selected in another Pages branch')
  assert.equal(branchDoc.activeLayerId, 'b',
    'the active target remains inside the destination branch')

  // A context-menu branch activation must not silently truncate that
  // cross-branch selection before the menu computes its action target.
  branchEngine.setActiveArtboard('board-a', { preserveSelection: true })
  assert.deepEqual(branchDoc.selectedLayerIds, ['a', 'b'],
    'a selection-preserving context activation keeps the complete cross-branch selection')
  assert.equal(branchDoc.activeLayerId, 'a',
    'a selection-preserving context activation keeps the active target branch-local')
  assert.equal(branchDoc.activeArtboardId, 'board-a',
    'a selection-preserving context activation changes the branch context')

  branchEngine.selectLayerInBranch('a', {
    activeArtboardId: 'board-a', order: ['a', 'shared'], shiftKey: true,
  })
  assert.deepEqual(branchDoc.selectedLayerIds, ['a'],
    'Shift selection is local to the destination Pages branch')

  // A cross-branch selection is part of the editing context and must survive
  // an Undo/Redo round trip without losing the layer from the other branch.
  branchEngine.selectLayerInBranch('b', {
    activeArtboardId: 'board-b', order: ['b', 'shared'], ctrlKey: true,
  })
  branchEngine.pushHistory('Cross-branch selection baseline')
  branchEngine.setLayerProps('shared', { name: 'Changed shared layer' })
  branchEngine.undo()
  assert.deepEqual(branchDoc.selectedLayerIds, ['a', 'b'],
    'Undo restores the complete cross-branch multi-selection')
  assert.equal(branchDoc.activeLayerId, 'b',
    'Undo restores the active target inside the selected branch')
  assert.equal(branchDoc.activeArtboardId, 'board-b',
    'Undo restores the captured branch context')
  branchEngine.redo()
  assert.deepEqual(branchDoc.selectedLayerIds, ['a', 'b'],
    'Redo restores the complete cross-branch multi-selection')

  // Empty and null selections are explicit editing states. Engine emission
  // must not revive the active layer behind them.
  branchDoc.selectedLayerIds = []
  branchDoc.activeLayerId = null
  branchEngine.emit()
  assert.deepEqual(branchDoc.selectedLayerIds, [],
    'Engine emission preserves an explicitly empty selection')
  branchDoc.selectedLayerIds = null
  branchDoc.activeLayerId = 'shared'
  branchEngine.emit()
  assert.deepEqual(branchDoc.selectedLayerIds, [],
    'Engine emission normalizes an explicitly null selection to empty')
  assert.equal(branchDoc.activeLayerId, null,
    'Engine emission does not revive a target for an explicitly empty selection')

  // Creating a layer from an explicitly empty selection must activate and
  // select the new layer. Undo/Redo must preserve the empty pre-create state
  // and restore the new layer as the selected target.
  branchEngine.pushHistory('Empty layer creation baseline')
  const created = branchEngine.addRasterLayer('Created after explicit deselection')
  assert.ok(created, 'a layer can be created after an explicit deselection')
  assert.deepEqual(branchDoc.selectedLayerIds, [created!.id],
    'creating a layer selects the new layer')
  assert.equal(branchDoc.activeLayerId, created!.id,
    'creating a layer activates the new layer')
  branchEngine.undo()
  assert.deepEqual(branchDoc.selectedLayerIds, [],
    'Undo restores the explicitly empty selection after removing the new layer')
  assert.equal(branchDoc.activeLayerId, null,
    'Undo keeps the pre-create selection inactive')
  branchEngine.redo()
  assert.deepEqual(branchDoc.selectedLayerIds, [created!.id],
    'Redo restores the new layer as selected')
  assert.equal(branchDoc.activeLayerId, created!.id,
    'Redo restores the new layer as active')

  console.log('cross-branch Pages selection validator: all checks passed')
}

{
  // Artboard duplication copies only direct assignments. A shared clipping
  // base stays shared, while a direct clipped child is copied against that
  // same base in the duplicate branch.
  const duplicateEngine = new Engine()
  const layer = (id: string, artboardId: string | undefined, clipped: boolean) => ({
    id, name: id, kind: 'raster', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped, canvas: fakeCanvas(1),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    artboardId, _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const sharedBase = layer('shared-base', undefined, false)
  const directChild = layer('direct-child', 'board-a', true)
  const doc = {
    id: 'duplicate-shared-base-doc', name: 'Duplicate shared base', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [sharedBase, directChild],
    activeLayerId: 'direct-child', selectedLayerIds: ['direct-child'], selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [{
      id: 'board-a', name: 'A', x: 0, y: 0, width: 50, height: 100,
    }],
    activeArtboardId: 'board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  duplicateEngine.docs.push(doc)
  duplicateEngine.setActiveDocument(doc.id)

  const duplicate = duplicateEngine.duplicateArtboard('board-a')
  assert.ok(duplicate, 'the artboard with a shared clipping base is duplicated')
  assert.equal(doc.layers.filter(entry => entry.id === 'shared-base').length, 1,
    'a shared clipping base is not cloned')
  assert.equal(doc.layers.filter(entry => entry.artboardId === duplicate!.id).length, 1,
    'only the directly assigned clipped child is cloned')
  const copiedChild = doc.layers.find(entry => entry.artboardId === duplicate!.id)!
  assert.equal(copiedChild.clipped, true, 'the copied child retains its clipping relationship')
  assert.deepEqual(layersForArtboard(doc.layers, duplicate!).map(entry => entry.id),
    ['shared-base', copiedChild.id],
    'the copied child resolves to the shared base in the duplicate branch')

  console.log('artboard duplication shared clipping base validator: all checks passed')
}

{
  // The inverse clipping arrangement must not clone a shared child to repair
  // the duplicate. The shared child remains shared and is surfaced as an
  // orphan/excluded layer because its global base is the original direct
  // base, not the copied base.
  const duplicateEngine = new Engine()
  const layer = (id: string, artboardId: string | undefined, clipped: boolean) => ({
    id, name: id, kind: 'raster', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped, canvas: fakeCanvas(1),
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    artboardId, _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const directBase = layer('direct-base', 'board-a', false)
  const sharedChild = layer('shared-child', undefined, true)
  const doc = {
    id: 'duplicate-shared-child-doc', name: 'Duplicate shared child', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [directBase, sharedChild],
    activeLayerId: 'direct-base', selectedLayerIds: ['direct-base'], selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [{
      id: 'board-a', name: 'A', x: 0, y: 0, width: 50, height: 100,
    }],
    activeArtboardId: 'board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  duplicateEngine.docs.push(doc)
  duplicateEngine.setActiveDocument(doc.id)

  const duplicate = duplicateEngine.duplicateArtboard('board-a')
  assert.ok(duplicate, 'the artboard with a shared clipping child is duplicated')
  assert.equal(doc.layers.filter(entry => entry.id === 'shared-child').length, 1,
    'a shared clipping child is not cloned')
  assert.equal(doc.layers.filter(entry => entry.artboardId === duplicate!.id).length, 1,
    'only the directly assigned base is cloned')
  const copiedBase = doc.layers.find(entry => entry.artboardId === duplicate!.id)!
  assert.deepEqual(layersForArtboard(doc.layers, duplicate!).map(entry => entry.id),
    [copiedBase.id],
    'the shared clipped child is excluded as an orphan in the duplicate branch')
  const partition = partitionLayersByArtboard(doc.layers, doc.artboards!)
  assert.ok(partition.artboards[1].excludedLayers.some(entry => entry.id === 'shared-child'),
    'the Pages tree exposes the shared child as excluded in the duplicate branch')

  // A stale active-artboard id has no explicit inclusion list. Shared layers
  // are the only candidates, and a shared clipped child still cannot render
  // without its directly assigned global base.
  doc.activeArtboardId = 'missing-board'
  assert.deepEqual(layersForActiveArtboard(doc.layers, doc.artboards!, doc.activeArtboardId)
    .map(entry => entry.id), [],
    'a stale artboard context excludes an orphaned shared clipped child')

  console.log('artboard duplication shared clipping child validator: all checks passed')
}

{
  // Cross-branch selections remain available as editing context, but ordinary
  // view-scoped mutations must not reach a layer that is absent from the
  // active artboard. The flat Layers panel can request the global scope
  // explicitly for its authoritative stack operations.
  const scopeEngine = new Engine()
  const shapeLayer = (
    id: string,
    artboardId: string,
    x: number,
    y: number,
  ) => ({
    id, name: id, kind: 'shape', visible: true, opacity: 100,
    blendMode: 'normal', locked: false, clipped: false, canvas: null,
    source: null, mask: null, hdrPixels: null, hdrColorSpace: 'srgb',
    transform: null, smartFilters: [], maskEnabled: true, vectorMask: null,
    adjustment: null, text: null,
    shape: {
      shape: 'rect', x, y, w: 10, h: 10, radius: 0,
      fill: '#336699', fillOpacity: 100,
      stroke: null, strokeWidth: 0, strokeOpacity: 100,
      strokeAlign: 'center', lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
    },
    blendIf: null, fx: null, artboardId, _v: 1, _mv: 1, offsetX: 0, offsetY: 0,
  })
  const a1 = shapeLayer('scope-a1', 'scope-board-a', 10, 10)
  const a2 = shapeLayer('scope-a2', 'scope-board-a', 30, 10)
  const a3 = shapeLayer('scope-a3', 'scope-board-a', 50, 10)
  const b1 = shapeLayer('scope-b1', 'scope-board-b', 70, 10)
  const scopeDoc = {
    id: 'cross-branch-mutation-doc', name: 'Cross-branch mutation', width: 100, height: 100,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [a1, a2, a3, b1],
    activeLayerId: a1.id,
    selectedLayerIds: [a1.id, a2.id, a3.id, b1.id],
    selection: null,
    channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null,
    _strokeV: 0, _liveDrag: null,
    artboards: [
      { id: 'scope-board-a', name: 'A', x: 0, y: 0, width: 50, height: 100 },
      { id: 'scope-board-b', name: 'B', x: 50, y: 0, width: 50, height: 100 },
    ],
    activeArtboardId: 'scope-board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  scopeEngine.docs.push(scopeDoc)
  scopeEngine.setActiveDocument(scopeDoc.id)

  scopeEngine.setSelectedLayerProps({ opacity: 50 }, 'Cross-branch opacity', { scope: 'view' })
  assert.equal(a1.opacity, 50, 'view-scoped properties mutate an eligible selected layer')
  assert.equal(a3.opacity, 50, 'view-scoped properties mutate every eligible selected layer')
  assert.equal(b1.opacity, 100, 'view-scoped properties never mutate a layer outside the active artboard')
  scopeEngine.setSelectedLayerProps({ opacity: 25 }, 'Global opacity', { scope: 'global' })
  assert.equal(b1.opacity, 25, 'global-scoped properties mutate the complete cross-branch selection')

  a1.shape!.x = 10
  a2.shape!.x = 30
  a3.shape!.x = 50
  b1.shape!.x = 70
  scopeEngine.alignSelected('left', 'selection', 'view')
  assert.equal(a1.shape!.x, 10, 'view-scoped alignment keeps the eligible left edge')
  assert.equal(a2.shape!.x, 10, 'view-scoped alignment moves eligible layers')
  assert.equal(b1.shape!.x, 70, 'view-scoped alignment never moves a layer outside the active artboard')
  scopeEngine.alignSelected('left', 'selection', 'global')
  assert.equal(b1.shape!.x, 10, 'global-scoped alignment moves the complete cross-branch selection')

  a1.shape!.x = 10
  a2.shape!.x = 30
  a3.shape!.x = 50
  b1.shape!.x = 100
  scopeEngine.distributeSelected('horizontal', 'view')
  assert.equal(a2.shape!.x, 30, 'view-scoped distribution keeps the eligible middle layer centered')
  assert.equal(b1.shape!.x, 100, 'view-scoped distribution never moves a layer outside the active artboard')
  scopeEngine.distributeSelected('horizontal', 'global')
  assert.equal(a2.shape!.x, 40, 'global-scoped distribution includes the complete cross-branch selection')
  assert.equal(b1.shape!.x, 100, 'global-scoped distribution keeps the outermost selected layer fixed')

  scopeDoc.selectedLayerIds = [a1.id, b1.id]
  scopeEngine.rasterizeSelectedLayers('view')
  assert.equal(a1.kind, 'raster', 'view-scoped rasterization converts an eligible selected layer')
  assert.equal(a1.shape, null, 'the rasterized eligible layer no longer keeps editable shape geometry')
  assert.equal(b1.kind, 'shape', 'view-scoped rasterization never converts a layer outside the active artboard')

  assert.equal(scopeEngine.transformSelectedLayers(
    [a2.id, a3.id, b1.id],
    { mode: 'scale', scaleX: 2, scaleY: 2 },
    'view',
  ), true, 'view-scoped group transform accepts the eligible subset')
  assert.equal(a2.kind, 'raster',
    'view-scoped group transform changes eligible layers')
  assert.equal(b1.kind, 'shape',
    'view-scoped group transform never changes a layer outside the active artboard')
  assert.equal(scopeEngine.transformSelectedLayers(
    [a2.id, a3.id, b1.id],
    { mode: 'scale', scaleX: 2, scaleY: 2 },
    'global',
  ), true, 'global-scoped group transform accepts the complete selection')
  assert.equal(b1.kind, 'raster',
    'global-scoped group transform changes layers outside the active artboard')

  console.log('cross-branch property, alignment, distribution, rasterization and transform scope validator: all checks passed')
}

{
  // Tool-created output layers and Frame Tool must remain in the active
  // derived branch. A frame selected in another artboard cannot be nudged,
  // deleted, hit-tested, or used as a dropped-image target after the branch
  // context changes.
  const doc = {
    id: 'tool-artboard-scope-doc', name: 'Tool artboard scope', width: 120, height: 80,
    workingBitDepth: 8, sourceBitDepth: 8, workingColorSpace: 'srgb',
    layers: [], activeLayerId: null, selectedLayerIds: [],
    selection: null, channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null,
    savedChannels: [], view: { zoom: 1, panX: 0, panY: 0 },
    _epoch: 1, _stroke: null, _strokeLayerId: null, _strokeErase: false,
    _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null,
    _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
    artboards: [
      { id: 'tool-board-a', name: 'Tool A', x: 0, y: 0, width: 60, height: 80 },
      { id: 'tool-board-b', name: 'Tool B', x: 60, y: 0, width: 60, height: 80 },
    ],
    activeArtboardId: 'tool-board-a',
    history: { states: [], index: -1 },
  } as unknown as PsDocument
  editorEngine.docs.push(doc)
  editorEngine.setActiveDocument(doc.id)
  editorEngine.setActiveArtboard('tool-board-a')

  const pointer = (docX: number, docY: number) => ({
    docX, docY, rawX: docX, rawY: docY,
    shift: false, alt: false, ctrl: false, meta: false,
    pressure: 1, tiltX: 0, tiltY: 0, twist: 0,
    button: 0, pointerType: 'mouse', isStart: true, isEnd: false,
  })
  const createFrame = (x: number, y: number) => {
    frameTool.onPointerDown?.(pointer(x, y))
    frameTool.onPointerMove?.(pointer(x + 30, y + 30))
    frameTool.onPointerUp?.(pointer(x + 30, y + 30))
    return doc.layers.find(layer => layer.frame && layer.frame.x === x && layer.frame.y === y)
  }

  const localFrame = createFrame(10, 10)
  assert.ok(localFrame, 'the Frame Tool creates a frame')
  assert.equal(localFrame!.artboardId, 'tool-board-a',
    'a newly created frame is assigned to the active artboard')

  editorEngine.setActiveArtboard('tool-board-b')
  const foreignFrame = createFrame(70, 10)
  assert.ok(foreignFrame, 'the Frame Tool creates a frame in the second artboard')
  assert.equal(foreignFrame!.artboardId, 'tool-board-b',
    'the second frame is assigned to its own active artboard')

  editorEngine.setActiveArtboard('tool-board-a')
  assert.equal(findImageFrameAtDocPoint(25, 25)?.layerId, localFrame!.id,
    'an eligible frame remains available to hit testing')
  assert.equal(findImageFrameAtDocPoint(85, 25), null,
    'a frame from another artboard is not available to hit testing')

  const foreignX = foreignFrame!.frame!.x
  const arrowEvent = {
    key: 'ArrowRight', shiftKey: false, ctrlKey: false, metaKey: false,
  } as KeyboardEvent
  assert.equal(frameTool.onKeyDown?.(arrowEvent), false,
    'the Frame Tool refuses to nudge a frame outside the active artboard')
  assert.equal(foreignFrame!.frame!.x, foreignX,
    'a foreign frame is not nudged after the branch context changes')
  assert.equal(frameTool.onKeyDown?.({ ...arrowEvent, key: 'Delete' } as KeyboardEvent), false,
    'the Frame Tool refuses to delete a frame outside the active artboard')
  assert.ok(doc.layers.some(layer => layer.id === foreignFrame!.id),
    'a foreign frame is not deleted after the branch context changes')

  doc.activeLayerId = localFrame!.id
  doc.selectedLayerIds = [localFrame!.id, foreignFrame!.id]
  assert.deepEqual(gimpTransformTargetIds(), [localFrame!.id],
    'GIMP-style transforms use only active-artboard-eligible operands')
  assert.deepEqual(editorEngine.selectedLayers('view').map(layer => layer.id), [localFrame!.id],
    'the engine exposes the same eligible view-scoped selection')

  const toolSources = [
    'content-aware-move.ts', 'crop.ts', 'frame-tool.ts',
    'healing.ts', 'remove.ts', 'retouch.ts',
  ]
  for (const file of toolSources) {
    const source = readFileSync(new URL(`../src/editor/tools/${file}`, import.meta.url), 'utf8')
    assert.match(source, /newLayer\([\s\S]{0,700}assignLayerToActiveArtboard\(/,
      `${file} assigns its direct output layer to the active artboard`)
  }
  const transformDialogSource = readFileSync(
    new URL('../src/editor/components/dialogs/doc-dialogs.tsx', import.meta.url), 'utf8')
  assert.match(transformDialogSource, /candidateIds\.filter\(id => scopedIds\.includes\(id\)\)/,
    'the transform dialog resolves its operands through the active view scope')
  assert.match(transformDialogSource, /if \(!applied\)[\s\S]{0,180}return/,
    'the transform dialog keeps a failed operation open instead of reporting success')

  console.log('tool output, Frame Tool, GIMP transform and transform-dialog scope regressions passed')
}
