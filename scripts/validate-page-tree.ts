// Headless Pages/Layers tree regression test.
// The Pages panel is a derived view: artboards and PDF source pages must not
// create independent layer stacks or rewrite source provenance.
import assert from 'node:assert/strict'
import { partitionLayersByArtboard } from '../src/editor/artboards'
import {
  partitionLayersByPdfSourcePage,
  pdfSourcePageNumber,
} from '../src/editor/formats/pdf-page-groups'
import { selectLayerInOrder } from '../src/editor/layer-selection'
import {
  deserializeLayerPageMetadata,
  serializeLayerPageMetadata,
} from '../src/editor/layer-page-metadata'
import { openSerializedProject, serializeProject } from '../src/editor/engine/io'
import type { Layer, PsDocument } from '../src/editor/types'

// ---------------------------------------------------------------- artboards

const artboardLayers = [
  { id: 'shared', name: 'Shared' },
  { id: 'shared-excluded', name: 'Shared but excluded' },
  { id: 'assigned-a', name: 'Assigned A', artboardId: 'board-a' },
  { id: 'assigned-b', name: 'Assigned B', artboardId: 'board-b' },
  { id: 'stale', name: 'Stale', artboardId: 'missing-board' },
]
const artboards = [
  { id: 'board-a', name: 'A', x: 0, y: 0, width: 100, height: 100, visibleLayerIds: ['shared'] },
  { id: 'board-b', name: 'B', x: 100, y: 0, width: 100, height: 100 },
]
const artboardPartition = partitionLayersByArtboard(artboardLayers, artboards)
assert.deepEqual(artboardPartition.sharedLayers.map(layer => layer.id), ['shared', 'shared-excluded'])
assert.deepEqual(artboardPartition.staleLayers.map(layer => layer.id), ['stale'])
assert.deepEqual(artboardPartition.artboards[0].includedLayers.map(layer => layer.id), ['shared'])
assert.deepEqual(artboardPartition.artboards[0].excludedLayers.map(layer => layer.id), ['shared-excluded', 'assigned-a'])
assert.deepEqual(artboardPartition.artboards[0].sharedLayers.map(layer => layer.id), ['shared', 'shared-excluded'])
assert.deepEqual(artboardPartition.artboards[0].directlyAssignedLayers.map(layer => layer.id), ['assigned-a'])
assert.deepEqual(artboardPartition.artboards[1].includedLayers.map(layer => layer.id), ['shared', 'shared-excluded', 'assigned-b'])
assert.deepEqual(artboardPartition.artboards[1].directlyAssignedLayers.map(layer => layer.id), ['assigned-b'])
assert.deepEqual(artboardLayers.map(layer => layer.id), ['shared', 'shared-excluded', 'assigned-a', 'assigned-b', 'stale'],
  'partitioning must not mutate the shared layer stack')
assert.deepEqual(artboards[0].visibleLayerIds, ['shared'],
  'partitioning must not mutate artboard inclusion metadata')

// -------------------------------------------------------------- PDF pages

const pdfLayers = [
  { id: 'page-1', pdfSourcePageNumber: 1 },
  { id: 'page-3', pdfSourcePageNumber: 3 },
  { id: 'invalid', pdfSourcePageNumber: 0 },
  { id: 'untagged' },
  { id: 'live-page-2', pdfSource: { sourceFormat: 'pdf', pageNumber: 2 } },
]
const pdfPartition = partitionLayersByPdfSourcePage(pdfLayers)
assert.deepEqual(pdfPartition.sourcePages.map(group => group.pageNumber), [1, 2, 3],
  'source pages retain their original one-based, non-contiguous numbers')
assert.deepEqual(pdfPartition.sourcePages[2].layers.map(layer => layer.id), ['page-3'])
assert.deepEqual(pdfPartition.untaggedLayers.map(layer => layer.id), ['invalid', 'untagged'])
assert.equal(pdfSourcePageNumber({ sourceFormat: 'pdf', pageNumber: '3' }), null,
  'UI provenance requires a safe integer page number')
assert.equal(pdfSourcePageNumber({ sourceFormat: 'pdf', pageNumber: 0 }), null)
assert.equal(pdfSourcePageNumber({ sourceFormat: 'pdf', pageNumber: 1.5 }), null)

const legacyPartition = partitionLayersByPdfSourcePage(
  [{ id: 'legacy', pdfSource: { sourceFormat: 'pdf', pageNumber: '2' } }],
  {
    resolvePageNumber: layer => {
      const page = Number(layer.pdfSource?.pageNumber)
      return Number.isFinite(page) && page > 0 ? page : null
    },
  },
)
assert.deepEqual(legacyPartition.sourcePages.map(group => group.pageNumber), [2],
  'the PDF exporter can retain its historical page-number coercion')

// ------------------------------------------------------ shared selection

assert.deepEqual(
  selectLayerInOrder({ activeLayerId: 'a', selectedLayerIds: ['a'] }, 'c', ['a', 'b', 'c']),
  { activeLayerId: 'c', selectedLayerIds: ['c'] },
)
assert.deepEqual(
  selectLayerInOrder({ activeLayerId: 'a', selectedLayerIds: ['a'] }, 'c', ['a', 'b', 'c'], { shiftKey: true }),
  { activeLayerId: 'c', selectedLayerIds: ['a', 'b', 'c'] },
)
assert.deepEqual(
  selectLayerInOrder({ activeLayerId: 'outside', selectedLayerIds: ['outside'] }, 'a', ['a', 'b'], { shiftKey: true }),
  { activeLayerId: 'a', selectedLayerIds: ['a'] },
  'Shift selection uses only the active branch when its anchor is outside that view',
)
assert.deepEqual(
  selectLayerInOrder({ activeLayerId: 'outside', selectedLayerIds: ['outside'] }, 'a', ['a', 'b'], { ctrlKey: true }),
  { activeLayerId: 'a', selectedLayerIds: ['outside', 'a'] },
  'Ctrl/Cmd selection preserves layers selected in another tree branch',
)
assert.deepEqual(
  selectLayerInOrder({ activeLayerId: 'a', selectedLayerIds: ['outside', 'a'] }, 'a', ['a', 'b'], { metaKey: true }),
  { activeLayerId: 'outside', selectedLayerIds: ['outside'] },
)

// ------------------------------------------- project/History page metadata

const source = { sourceFormat: 'pdf', pageNumber: 3, editableObject: 'text' }
const serialized = serializeLayerPageMetadata({ artboardId: 'board-a', pdfSource: source })
assert.equal(serialized.artboardId, 'board-a')
assert.deepEqual(serialized.pdfSource, source)
assert.notEqual(serialized.pdfSource, source, 'serialized provenance is detached')
serialized.pdfSource!.pageNumber = 4
assert.equal(source.pageNumber, 3, 'serializing provenance must not mutate the live layer')
assert.deepEqual(
  deserializeLayerPageMetadata({ artboardId: 'board-a', pdfSource: source }),
  { artboardId: 'board-a', pdfSource: source },
)
assert.deepEqual(
  deserializeLayerPageMetadata({ artboardId: '', pdfSource: { sourceFormat: 'pdf', pageNumber: 0 } }),
  { artboardId: undefined, pdfSource: undefined },
)
assert.deepEqual(
  serializeLayerPageMetadata({
    artboardId: 'missing-board',
    pdfSource: { sourceFormat: 'pdf', pageNumber: 0 },
  }),
  { artboardId: 'missing-board', pdfSource: undefined },
  'stale artboard assignments remain visible while invalid source pages are rejected',
)

// ------------------------------------------------- real project round trip

class ProjectTestCanvas {
  width = 2
  height = 2

  getContext(_kind: string) {
    return {
      drawImage: () => {},
      getContextAttributes: () => ({ colorType: 'unorm8', colorSpace: 'srgb' }),
      getImageData: () => ({
        data: new Uint8ClampedArray(this.width * this.height * 4),
        width: this.width,
        height: this.height,
      }),
      putImageData: () => {},
    }
  }

  toDataURL(): string {
    return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XwWjJwAAAABJRU5ErkJggg=='
  }
}

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { createElement: () => new ProjectTestCanvas() },
})

const projectLayer: Layer = {
  id: 'project-layer',
  name: 'Project layer',
  kind: 'raster',
  visible: true,
  opacity: 100,
  blendMode: 'normal',
  locked: false,
  clipped: false,
  canvas: null,
  source: null,
  mask: null,
  transform: null,
  smartFilters: [],
  adjustment: null,
  text: null,
  shape: null,
  blendIf: null,
  fx: null,
  vectorMask: null,
  maskEnabled: true,
  artboardId: 'project-board',
  pdfSource: { sourceFormat: 'pdf', pageNumber: 3, editableObject: 'text' },
  _v: 1,
  _mv: 1,
}
const projectDoc = {
  id: 'project-doc',
  name: 'Pages project',
  width: 2,
  height: 2,
  layers: [projectLayer],
  activeLayerId: projectLayer.id,
  selectedLayerIds: [projectLayer.id],
  selection: null,
  savedChannels: [],
  savedPaths: [],
  guides: [],
  view: { zoom: 1, panX: 0, panY: 0 },
  history: { states: [], index: -1 },
  channelView: 'rgb',
  channelTarget: 'composite',
  artboards: [{ id: 'project-board', name: 'Project board', x: 0, y: 0, width: 2, height: 2 }],
  activeArtboardId: 'project-board',
  dirty: false,
  _epoch: 1,
} as unknown as PsDocument

const serializedProject = serializeProject(projectDoc)
assert.equal(serializedProject.layers[0].props.artboardId, 'project-board')
assert.deepEqual(serializedProject.layers[0].props.pdfSource, projectLayer.pdfSource)
assert.notEqual(serializedProject.layers[0].props.pdfSource, projectLayer.pdfSource,
  'project serialization detaches PDF provenance metadata')

const jsonProject = JSON.parse(JSON.stringify(serializedProject)) as typeof serializedProject
const reopenedProject = await openSerializedProject(jsonProject, 'Pages validation')
assert.equal(reopenedProject.layers[0].artboardId, 'project-board')
assert.deepEqual(reopenedProject.layers[0].pdfSource, projectLayer.pdfSource)
assert.notEqual(reopenedProject.layers[0].pdfSource, projectLayer.pdfSource,
  'project deserialization creates detached PDF provenance metadata')
assert.equal(reopenedProject.activeArtboardId, 'project-board')

console.log('Pages tree partitioning, PDF provenance, selection and project/History metadata round trips validated')
