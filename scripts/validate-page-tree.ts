// Headless Pages/Layers tree regression test.
// The Pages panel is a derived view: artboards and PDF source pages must not
// create independent layer stacks or rewrite source provenance.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { partitionLayersByArtboard, partitionLayersByArtboardForDisplay } from '../src/editor/artboards'
import {
  partitionLayersByPdfSourcePage,
  pdfSourcePageNumber,
  pdfSourcePageNumberForExport,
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

// The compositor's authoritative stack is bottom-to-top, while the Pages
// panel displays top-to-bottom. Partitioning the authoritative order and
// reversing only the result keeps clipping bases correct in the UI.
const clippedArtboardLayers = [
  { id: 'clip-base', artboardId: 'board-a' },
  { id: 'clip-child', artboardId: undefined, clipped: true },
  { id: 'clip-upper', artboardId: undefined },
]
const clippedArtboards = [
  { id: 'board-a', name: 'A', x: 0, y: 0, width: 100, height: 100 },
  { id: 'board-b', name: 'B', x: 100, y: 0, width: 100, height: 100 },
]
const clippedDisplay = partitionLayersByArtboardForDisplay(
  clippedArtboardLayers,
  clippedArtboards,
)
assert.deepEqual(
  clippedDisplay.artboards[0].includedLayers.map(layer => layer.id),
  ['clip-upper', 'clip-child', 'clip-base'],
  'the Pages display order keeps a normal clipped child with its base',
)
assert.deepEqual(clippedDisplay.artboards[0].excludedLayers, [],
  'a clipped child is not falsely excluded by the reversed UI order')
assert.deepEqual(
  clippedDisplay.artboards[1].includedLayers.map(layer => layer.id),
  ['clip-upper'],
  'a board without the global clipping base renders only its eligible base layers',
)
assert.deepEqual(
  clippedDisplay.artboards[1].excludedLayers.map(layer => layer.id),
  ['clip-child'],
  'an orphaned clipped child is surfaced as excluded in the derived tree',
)

// -------------------------------------------------------------- PDF pages

const pdfLayers = [
  { id: 'page-1', pdfSourcePageNumber: 1 },
  { id: 'page-3', pdfSourcePageNumber: 3 },
  { id: 'invalid', pdfSourcePageNumber: 0, hasPdfSource: true },
  { id: 'untagged' },
  { id: 'malformed-pdf', pdfSource: { sourceFormat: 'pdf', pageNumber: 0 } },
  { id: 'live-page-2', pdfSource: { sourceFormat: 'pdf', pageNumber: 2 } },
]
const pdfPartition = partitionLayersByPdfSourcePage(pdfLayers)
assert.deepEqual(pdfPartition.sourcePages.map(group => group.pageNumber), [1, 2, 3],
  'source pages retain their original one-based, non-contiguous numbers')
assert.deepEqual(pdfPartition.sourcePages[2].layers.map(layer => layer.id), ['page-3'])
assert.deepEqual(pdfPartition.untaggedLayers.map(layer => layer.id), ['invalid', 'untagged', 'malformed-pdf'])
assert.deepEqual(pdfPartition.untaggedPdfLayers.map(layer => layer.id), ['invalid', 'malformed-pdf'],
  'ordinary editor layers are not presented as untagged PDF objects')
const ordinaryPartition = partitionLayersByPdfSourcePage([
  { id: 'ordinary', pdfSourcePageNumber: undefined },
])
assert.deepEqual(ordinaryPartition.untaggedLayers.map(layer => layer.id), ['ordinary'],
  'the exporter still receives ordinary layers as unassigned artwork')
assert.deepEqual(ordinaryPartition.untaggedPdfLayers, [],
  'an ordinary non-PDF document has no untagged PDF branch')
assert.equal(pdfSourcePageNumber({ sourceFormat: 'pdf', pageNumber: '3' }), null,
  'UI provenance requires a safe integer page number')
assert.equal(pdfSourcePageNumber({ sourceFormat: 'pdf', pageNumber: 0 }), null)
assert.equal(pdfSourcePageNumber({ sourceFormat: 'pdf', pageNumber: 1.5 }), null)

const legacyPartition = partitionLayersByPdfSourcePage(
  [{ id: 'legacy', pdfSource: { sourceFormat: 'pdf', pageNumber: '2' } }],
  {
    resolvePageNumber: layer => pdfSourcePageNumberForExport(layer.pdfSource),
  },
)
assert.deepEqual(legacyPartition.sourcePages, [],
  'the PDF exporter rejects noncanonical string page numbers')
assert.deepEqual(legacyPartition.untaggedLayers.map(layer => layer.id), ['legacy'])
assert.deepEqual(legacyPartition.untaggedPdfLayers.map(layer => layer.id), ['legacy'],
  'malformed PDF provenance remains visible in the explicit untagged PDF bucket')
assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf', pageNumber: 1.5 }), null,
  'the PDF exporter rejects fractional source page numbers')
assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf', pageNumber: -1 }), null)
assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf', pageNumber: Number.MAX_SAFE_INTEGER + 1 }), null)
assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf', pageNumber: '2.0' }), null,
  'the PDF exporter accepts only canonical integer page numbers')
assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf', pageNumber: ' 2 ' }), null,
  'the PDF exporter rejects whitespace-padded source page strings')
assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf', pageNumber: '+2' }), null,
  'the PDF exporter rejects signed source page strings')
assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf', pageNumber: '2e0' }), null,
  'the PDF exporter rejects exponent-form source page strings')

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
assert.deepEqual(
  selectLayerInOrder({ activeLayerId: 'a' }, 'b', ['a', 'b']),
  { activeLayerId: 'b', selectedLayerIds: ['b'] },
  'an undefined selection set falls back to the active layer',
)
assert.deepEqual(
  selectLayerInOrder({ selectedLayerIds: null }, 'b', ['a', 'b'], { ctrlKey: true }),
  { activeLayerId: 'b', selectedLayerIds: ['b'] },
  'a null selection set starts empty',
)
assert.deepEqual(
  selectLayerInOrder({ activeLayerId: 'a' }, 'zz', ['a', 'b'], { shiftKey: true }),
  { activeLayerId: 'zz', selectedLayerIds: ['zz'] },
  'a shift target outside the view selects only itself',
)
assert.deepEqual(
  selectLayerInOrder({ activeLayerId: 'a', selectedLayerIds: ['a'] }, 'a', ['a', 'b'], { ctrlKey: true }),
  { activeLayerId: 'a', selectedLayerIds: ['a'] },
  'ctrl-clicking the only selected layer keeps it selected',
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
  { artboardId: undefined, pdfSource: { sourceFormat: 'pdf', sourcePageState: 'malformed' } },
  'invalid PDF provenance keeps its marker but never becomes a usable page number',
)
assert.deepEqual(
  serializeLayerPageMetadata({
    artboardId: 'missing-board',
    pdfSource: { sourceFormat: 'pdf', pageNumber: 0 },
  }),
  { artboardId: 'missing-board', pdfSource: { sourceFormat: 'pdf', sourcePageState: 'malformed' } },
  'stale artboard assignments and invalid PDF provenance remain visible',
)
assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf' }), null,
  'an untagged PDF marker is never accepted by page-targeted export')
const oversizedProvenance = serializeLayerPageMetadata({
  pdfSource: {
    sourceFormat: 'pdf',
    pageNumber: 5,
    editableObject: 'annotation',
    sourceContents: 'x'.repeat(9000),
  },
}).pdfSource
assert.equal(oversizedProvenance?.pageNumber, 5,
  'oversized optional PDF metadata must not erase source-page provenance')
assert.equal(oversizedProvenance?.editableObject, 'annotation',
  'oversized optional PDF metadata must not erase the recovered object kind')
const oversizedSourceContents = oversizedProvenance?.sourceContents as string | undefined
assert.equal(typeof oversizedSourceContents, 'string',
  'oversized optional PDF metadata keeps a bounded source-content value')
assert.equal(oversizedSourceContents?.length, 5000,
  'source contents are bounded to 5,000 characters')

const aggregateOversizedProvenance = serializeLayerPageMetadata({
  pdfSource: {
    sourceFormat: 'pdf',
    pageNumber: 7,
    defaultHidden: true,
    visualReference: false,
    editableObject: 'annotationStamp',
    sourcePdfId: 'pdf-a',
    sourcePdfRect: [10, 20, 30, 40],
    sourceContents: 'x'.repeat(4080),
    sourceTitle: 'y'.repeat(4080),
  },
}).pdfSource
assert.equal(aggregateOversizedProvenance?.pageNumber, 7)
assert.equal(aggregateOversizedProvenance?.defaultHidden, true,
  'bounded provenance retains import-hidden semantics')
assert.equal(aggregateOversizedProvenance?.visualReference, false)
assert.equal(aggregateOversizedProvenance?.editableObject, 'annotationStamp')
assert.equal(aggregateOversizedProvenance?.sourcePdfId, 'pdf-a')
assert.deepEqual(aggregateOversizedProvenance?.sourcePdfRect, [10, 20, 30, 40])
const aggregateSourceContents = aggregateOversizedProvenance?.sourceContents as string | undefined
const aggregateSourceTitle = aggregateOversizedProvenance?.sourceTitle as string | undefined
assert.equal(aggregateSourceContents?.length, 4080,
  'bounded provenance retains source contents within their 5,000-character limit')
assert.equal(aggregateSourceTitle?.length, 2000,
  'bounded provenance independently bounds annotation titles')

const boundedFormProvenance = serializeLayerPageMetadata({
  pdfSource: {
    sourceFormat: 'pdf',
    pageNumber: 8,
    sourceFieldValue: 'v'.repeat(9000),
    sourceDefaultValue: ['d'.repeat(9000)],
    sourceFieldFlags: 0xFFFF_FFFF,
    sourceText: 't'.repeat(20_000),
    sourceChoiceOptions: Array.from({ length: 1000 }, (_, index) => ({
      value: `value-${index}-${'o'.repeat(1000)}`,
      display: `display-${index}-${'d'.repeat(1000)}`,
    })),
  },
}).pdfSource
const boundedFieldValue = boundedFormProvenance?.sourceFieldValue as string | undefined
const boundedDefaultValue = boundedFormProvenance?.sourceDefaultValue as string[] | undefined
const boundedSourceText = boundedFormProvenance?.sourceText as string | undefined
const boundedChoiceOptions = boundedFormProvenance?.sourceChoiceOptions as unknown[] | undefined
assert.equal(boundedFieldValue?.length, 5000,
  'selected form values are bounded to 5,000 characters')
assert.equal(boundedDefaultValue?.[0]?.length, 2000,
  'default form values are bounded independently')
assert.equal(boundedFormProvenance?.sourceFieldFlags, 0xFFFF_FFFF,
  'valid PDF field flags survive a project round trip')
assert.equal(boundedSourceText?.length, 10_000,
  'recovered text is bounded to 10,000 characters')
assert.ok((boundedChoiceOptions?.length ?? 0) <= 500,
  'choice options keep a bounded number of entries')
assert.ok((JSON.stringify(boundedChoiceOptions) ?? '').length <= 60_000,
  'choice options keep a bounded serialized size')

const circular: { self?: unknown } = {}
circular.self = circular
const bigintValue = (globalThis as unknown as { BigInt(value: number): unknown }).BigInt(1)
const invalidOptionalProvenance = serializeLayerPageMetadata({
  pdfSource: {
    sourceFormat: 'pdf',
    pageNumber: 9,
    defaultHidden: true,
    sourceContents: circular,
    sourceBigInt: bigintValue,
  },
}).pdfSource
assert.equal(invalidOptionalProvenance?.pageNumber, 9)
assert.equal(invalidOptionalProvenance?.defaultHidden, true)
assert.equal(invalidOptionalProvenance?.sourceContents, undefined,
  'a circular optional value is removed without erasing source-page provenance')
assert.equal(invalidOptionalProvenance?.sourceBigInt, undefined,
  'an unserializable optional value is removed without erasing source-page provenance')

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
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 3, editableObject: 'text',
    sourcePdfId: 'project-pdf-source',
  },
  _v: 1,
  _mv: 1,
}
const projectLayer2: Layer = {
  ...projectLayer,
  id: 'project-layer-2',
  name: 'Second project layer',
  artboardId: undefined,
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 3, editableObject: 'image',
    sourcePdfId: 'project-pdf-source',
  },
}
const projectLayer3: Layer = {
  ...projectLayer,
  id: 'project-layer-3',
  name: 'Untagged project layer',
  artboardId: undefined,
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 0, editableObject: 'annotation',
    sourcePdfId: 'project-pdf-source',
  },
}
const normalizedUntaggedPdfSource = {
  sourceFormat: 'pdf',
  editableObject: 'annotation',
  sourcePdfId: 'project-pdf-source',
  sourcePageState: 'malformed',
}
const projectDoc = {
  id: 'project-doc',
  name: 'Pages project',
  width: 2,
  height: 2,
  layers: [projectLayer, projectLayer2, projectLayer3],
  activeLayerId: projectLayer.id,
  selectedLayerIds: [projectLayer.id, projectLayer2.id],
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
  pdfSourceOwnership: {
    sourcePdfId: 'project-pdf-source',
    importedPages: [0, 2],
    annotationOverflowPages: [3],
    navigationIncomplete: true,
  },
  pdfHandledAnnotations: [{
    pageNumber: 3,
    subtype: 'Text',
    rect: [1, 2, 3, 4],
    form: false,
    sourcePdfId: 'project-pdf-source',
    sourceIdentityState: 'legacy-geometry',
    canvasRect: [1, 2, 3, 4],
  }, {
    pageNumber: 3,
    subtype: 'Text',
    rect: [1, 2, 3, 4],
    form: false,
    sourcePdfId: 'project-pdf-source',
    sourceIdentityState: 'legacy-geometry',
    canvasRect: [5, 6, 7, 8],
  }],
  historySnapshots: [{
    id: 'pages-snapshot',
    name: 'Pages snapshot',
    time: 1,
    state: {
      label: 'Pages snapshot',
      time: 1,
      width: 2,
      height: 2,
      layers: [projectLayer, projectLayer2, projectLayer3],
      activeLayerId: projectLayer.id,
      selectedLayerIds: [projectLayer.id, projectLayer2.id],
      selection: null,
      channelView: 'rgb',
      channelTarget: 'composite',
      channelEditingTarget: null,
      savedChannels: [],
      artboards: [{ id: 'project-board', name: 'Project board', x: 0, y: 0, width: 2, height: 2 }],
      activeArtboardId: 'project-board',
      pdfSourceOwnership: {
        sourcePdfId: 'project-pdf-source',
        importedPages: [0, 2],
        annotationOverflowPages: [3],
        navigationIncomplete: true,
      },
      pdfHandledAnnotations: [{
        pageNumber: 3,
        subtype: 'Text',
        rect: [1, 2, 3, 4],
        form: false,
        sourcePdfId: 'project-pdf-source',
        sourceIdentityState: 'legacy-geometry',
        canvasRect: [1, 2, 3, 4],
      }, {
        pageNumber: 3,
        subtype: 'Text',
        rect: [1, 2, 3, 4],
        form: false,
        sourcePdfId: 'project-pdf-source',
        sourceIdentityState: 'legacy-geometry',
        canvasRect: [5, 6, 7, 8],
      }],
    },
  }],
  dirty: false,
  _epoch: 1,
} as unknown as PsDocument

const serializedProject = serializeProject(projectDoc)
assert.deepEqual(serializedProject.doc.selectedLayerIds, [projectLayer.id, projectLayer2.id],
  'project serialization preserves the current multi-layer selection')
assert.equal(serializedProject.layers[0].props.artboardId, 'project-board')
assert.deepEqual(serializedProject.layers[0].props.pdfSource, projectLayer.pdfSource)
assert.notEqual(serializedProject.layers[0].props.pdfSource, projectLayer.pdfSource,
  'project serialization detaches PDF provenance metadata')
assert.deepEqual(serializedProject.layers[2].props.pdfSource, normalizedUntaggedPdfSource,
  'project serialization keeps malformed PDF provenance in the untagged PDF bucket')
assert.equal(pdfSourcePageNumberForExport(serializedProject.layers[2].props.pdfSource), null,
  'serialized malformed provenance remains ineligible for page-targeted export')
assert.deepEqual(serializedProject.doc.pdfSourceOwnership, projectDoc.pdfSourceOwnership,
  'project serialization preserves durable PDF ownership and imported-page membership')
assert.equal(serializedProject.doc.pdfSourceOwnership?.navigationIncomplete, true,
  'project serialization preserves the durable navigation marker')
assert.deepEqual(serializedProject.doc.pdfHandledAnnotations, projectDoc.pdfHandledAnnotations,
  'project serialization preserves handled PDF object tombstones')

const jsonProject = JSON.parse(JSON.stringify(serializedProject)) as typeof serializedProject
const reopenedProject = await openSerializedProject(jsonProject, 'Pages validation')
assert.equal(reopenedProject.layers[0].artboardId, 'project-board')
assert.deepEqual(reopenedProject.layers[0].pdfSource, projectLayer.pdfSource)
assert.notEqual(reopenedProject.layers[0].pdfSource, projectLayer.pdfSource,
  'project deserialization creates detached PDF provenance metadata')
assert.deepEqual(reopenedProject.layers[2].pdfSource, normalizedUntaggedPdfSource,
  'project deserialization restores malformed PDF provenance as untagged PDF metadata')
assert.equal(reopenedProject.activeArtboardId, 'project-board')
assert.deepEqual(reopenedProject.selectedLayerIds, [projectLayer.id, projectLayer2.id],
  'project deserialization restores the current multi-layer selection')
assert.deepEqual(reopenedProject.pdfSourceOwnership, projectDoc.pdfSourceOwnership,
  'project deserialization restores durable PDF ownership')
assert.equal(reopenedProject.pdfSourceOwnership?.navigationIncomplete, true,
  'project deserialization restores the durable navigation marker')
assert.deepEqual(reopenedProject.pdfHandledAnnotations, projectDoc.pdfHandledAnnotations,
  'project deserialization restores handled PDF object tombstones')
const reopenedSnapshot = reopenedProject.historySnapshots?.[0]?.state
assert.ok(reopenedSnapshot, 'named History snapshot survives a project round trip')
assert.deepEqual(reopenedSnapshot.selectedLayerIds, [projectLayer.id, projectLayer2.id],
  'named History snapshots preserve multi-layer selection')
assert.equal(reopenedSnapshot.layers[0].artboardId, 'project-board')
assert.deepEqual(reopenedSnapshot.layers[0].pdfSource, projectLayer.pdfSource)
assert.equal(reopenedSnapshot.layers[1].artboardId, undefined)
assert.deepEqual(reopenedSnapshot.layers[1].pdfSource, projectLayer2.pdfSource)
assert.deepEqual(reopenedSnapshot.layers[2].pdfSource, normalizedUntaggedPdfSource,
  'named History snapshots restore malformed PDF provenance as untagged PDF metadata')
assert.deepEqual(reopenedSnapshot.pdfSourceOwnership, projectDoc.pdfSourceOwnership,
  'named History snapshots preserve durable PDF ownership')
assert.equal(reopenedSnapshot.pdfSourceOwnership?.navigationIncomplete, true,
  'named History snapshots preserve the durable navigation marker')
assert.deepEqual(reopenedSnapshot.pdfHandledAnnotations, projectDoc.pdfHandledAnnotations,
  'named History snapshots preserve handled PDF object tombstones')

// Selection presence is part of the persisted editing state. Missing legacy
// data means the active layer, while an explicit empty array or null means a
// genuinely empty selection.
const legacySelectionProject = structuredClone(jsonProject)
delete legacySelectionProject.doc.selectedLayerIds
legacySelectionProject.doc.activeLayerId = projectLayer.id
const reopenedLegacySelection = await openSerializedProject(legacySelectionProject, 'Legacy selection')
assert.deepEqual(reopenedLegacySelection.selectedLayerIds, [projectLayer.id],
  'a legacy project without selection data restores its active layer')

const emptySelectionProject = structuredClone(jsonProject)
emptySelectionProject.doc.selectedLayerIds = []
emptySelectionProject.doc.activeLayerId = projectLayer.id
const reopenedEmptySelection = await openSerializedProject(emptySelectionProject, 'Empty selection')
assert.deepEqual(reopenedEmptySelection.selectedLayerIds, [],
  'an explicitly empty project selection remains empty after reopen')
assert.equal(reopenedEmptySelection.activeLayerId, null,
  'an explicitly empty project selection has no active target after reopen')

const nullSelectionProject = structuredClone(jsonProject)
nullSelectionProject.doc.selectedLayerIds = null
nullSelectionProject.doc.activeLayerId = projectLayer.id
nullSelectionProject.historySnapshots![0].state.selectedLayerIds = null
const reopenedNullSelection = await openSerializedProject(nullSelectionProject, 'Null selection')
assert.deepEqual(reopenedNullSelection.selectedLayerIds, [],
  'an explicitly null project selection remains empty after reopen')
assert.equal(reopenedNullSelection.activeLayerId, null,
  'an explicitly null project selection has no active target after reopen')
assert.deepEqual(reopenedNullSelection.historySnapshots?.[0]?.state.selectedLayerIds, [],
  'an explicitly null History selection remains empty after reopen')

// Recovered page-content tombstones are deletion records, not ordinary
// annotation rectangles. Their empty rectangle is the durable fail-closed
// marker when the original rendered-page bounds are unavailable. A malformed
// content rectangle canonicalizes to that marker, while a malformed ordinary
// annotation tombstone is rejected instead of being persisted.
const recoveredTombstoneProject = structuredClone(projectDoc)
recoveredTombstoneProject.pdfHandledAnnotations = [{
  pageNumber: 1,
  subtype: 'Text',
  rect: [],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceObjectKey: 'pdf:p1:text:0',
  sourceObjectKind: 'text',
}, {
  pageNumber: 1,
  subtype: 'Vector',
  rect: [5, 6],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceObjectKey: 'pdf:p1:vector:0',
  sourceObjectKind: 'vector',
}, {
  pageNumber: 1,
  subtype: 'Text',
  rect: [7, 8],
  form: false,
  sourcePdfId: 'project-pdf-source',
}, {
  pageNumber: 1,
  subtype: 'Highlight',
  rect: [7, 8, 9, 10],
  form: false,
  sourcePdfId: 'project-pdf-source',
}, {
  pageNumber: 1,
  subtype: 'Text',
  rect: [11, 12, 13, 14],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceObjectKey: 'pdf:p1:text:2',
}, {
  pageNumber: 1,
  subtype: 'Highlight',
  rect: [15, 16, 17, 18],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceIdentityState: 'exact',
}, {
  pageNumber: 1,
  subtype: 'Highlight',
  rect: [0, 0, 0, 0],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceAnnotationId: '12R0',
  sourceIdentityState: 'exact',
}, {
  pageNumber: 1,
  subtype: 'Highlight',
  rect: [19, 20, 21, 22],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceAnnotationId: '12R0',
  sourceIdentityState: 'exact',
}]
recoveredTombstoneProject.historySnapshots![0].state.pdfHandledAnnotations =
  recoveredTombstoneProject.pdfHandledAnnotations
const serializedRecoveredTombstones = serializeProject(recoveredTombstoneProject)
assert.equal(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.length, 8,
  'project serialization keeps every tombstone and marks malformed evidence explicitly')
assert.deepEqual(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[0].rect, [],
  'project serialization preserves the empty fail-closed content rectangle')
assert.deepEqual(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[1].rect, [],
  'project serialization canonicalizes a malformed content rectangle to the fail-closed marker')
assert.equal(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[0].sourceObjectKind, 'text',
  'project serialization preserves the recovered-content object kind')
assert.equal(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[1].sourceObjectKey,
  'pdf:p1:vector:0',
  'project serialization preserves the stable recovered-content identity')
assert.equal(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[2].sourceIdentityState,
  'malformed',
  'a malformed ordinary rectangle remains explicit instead of being dropped')
assert.deepEqual(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[2].rect, [],
  'a malformed ordinary rectangle uses the fail-closed empty marker')
assert.equal(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[3].sourceIdentityState,
  'legacy-geometry',
  'a positive ordinary tombstone keeps its legacy geometry identity')
assert.equal(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[4].sourceObjectKind,
  'malformed',
  'a content tombstone without its explicit discriminator fails closed')
assert.equal(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[5].sourceIdentityState,
  'malformed',
  'an exact identity marker without identity evidence fails closed')
assert.equal(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[6].sourceIdentityState,
  'malformed',
  'an exact identity with malformed geometry fails closed')
assert.deepEqual(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[7].rect,
  [19, 20, 21, 22],
  'an exact ordinary tombstone keeps its positive source geometry')
assert.equal(serializedRecoveredTombstones.doc.pdfHandledAnnotations?.[7].sourceAnnotationId,
  '12R0',
  'an exact ordinary tombstone keeps its canonical source identity')

// Content identities and ownership are strict in both project and History
// state. A missing key, a page-mismatched key and malformed ownership all
// fail closed; a canonical page-scoped key remains exact.
const strictIdentityProject = structuredClone(projectDoc)
strictIdentityProject.pdfHandledAnnotations = [{
  pageNumber: 1,
  subtype: 'Text',
  rect: [1, 2, 3, 4],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceObjectKind: 'text',
}, {
  pageNumber: 1,
  subtype: 'Text',
  rect: [5, 6, 7, 8],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceObjectKind: 'text',
  sourceObjectKey: 'pdf:p2:text:0',
}, {
  pageNumber: 1,
  subtype: 'Text',
  rect: [9, 10, 11, 12],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceObjectKind: 'text',
  sourceObjectKey: 'pdf:p1:text:1',
  sourceIdentityState: 'exact',
}, {
  pageNumber: 1,
  subtype: 'Highlight',
  rect: [13, 14, 15, 16],
  form: false,
  sourcePdfId: '',
  sourceAnnotationId: '12R0',
  sourceIdentityState: 'exact',
}, {
  pageNumber: 1,
  subtype: 'Text',
  rect: [17, 18, 19, 20],
  form: false,
  sourcePdfId: 'project-pdf-source',
  sourceObjectKind: 'text',
  sourceObjectKey: 'pdf:p1:vector:0',
  sourceIdentityState: 'exact',
}]
strictIdentityProject.historySnapshots![0].state.pdfHandledAnnotations =
  strictIdentityProject.pdfHandledAnnotations
const serializedStrictIdentities = serializeProject(strictIdentityProject)
assert.deepEqual(
  serializedStrictIdentities.doc.pdfHandledAnnotations?.map(entry => entry.sourceIdentityState),
  ['malformed', 'malformed', 'exact', 'malformed', 'malformed'],
  'project serialization keeps strict content and ownership identity failures fail-closed',
)
assert.equal(serializedStrictIdentities.doc.pdfHandledAnnotations?.[1].sourceObjectKey,
  'pdf:p2:text:0',
  'project serialization retains mismatched key evidence for diagnosis')
assert.equal(serializedStrictIdentities.doc.pdfHandledAnnotations?.[3].sourcePdfId,
  undefined,
  'project serialization removes malformed ownership evidence')
assert.deepEqual(
  serializedStrictIdentities.historySnapshots?.[0]?.state.pdfHandledAnnotations?.map(entry =>
    entry.sourceIdentityState),
  ['malformed', 'malformed', 'exact', 'malformed', 'malformed'],
  'History serialization keeps strict content and ownership identity failures fail-closed',
)
assert.deepEqual(
  serializedRecoveredTombstones.historySnapshots?.[0]?.state.pdfHandledAnnotations?.map(entry => entry.rect),
  [[], [], [], [7, 8, 9, 10], [11, 12, 13, 14], [15, 16, 17, 18], [], [19, 20, 21, 22]],
  'History serialization keeps every recovered-content and malformed tombstone fail-closed',
)
const reopenedRecoveredTombstones = await openSerializedProject(
  JSON.parse(JSON.stringify(serializedRecoveredTombstones)) as typeof serializedRecoveredTombstones,
  'Recovered tombstone validation',
)
assert.deepEqual(
  reopenedRecoveredTombstones.pdfHandledAnnotations?.map(entry => ({
    kind: entry.sourceObjectKind,
    key: entry.sourceObjectKey,
    rect: entry.rect,
  })),
  [
    { kind: 'text', key: 'pdf:p1:text:0', rect: [] },
    { kind: 'vector', key: 'pdf:p1:vector:0', rect: [] },
    { kind: undefined, key: undefined, rect: [] },
    { kind: undefined, key: undefined, rect: [7, 8, 9, 10] },
    { kind: 'malformed', key: 'pdf:p1:text:2', rect: [11, 12, 13, 14] },
    { kind: undefined, key: undefined, rect: [15, 16, 17, 18] },
    { kind: undefined, key: undefined, rect: [] },
    { kind: undefined, key: undefined, rect: [19, 20, 21, 22] },
  ],
  'project deserialization restores recovered-content fail-closed tombstones',
)
assert.deepEqual(
  reopenedRecoveredTombstones.historySnapshots?.[0]?.state.pdfHandledAnnotations?.map(entry => entry.rect),
  [[], [], [], [7, 8, 9, 10], [11, 12, 13, 14], [15, 16, 17, 18], [], [19, 20, 21, 22]],
  'project deserialization restores every History tombstone fail-closed',
)

const nullSelectionDoc = {
  ...projectDoc,
  selectedLayerIds: null,
  historySnapshots: [{
    ...projectDoc.historySnapshots![0],
    state: { ...projectDoc.historySnapshots![0].state, selectedLayerIds: null },
  }],
} as unknown as PsDocument
const serializedNullSelection = serializeProject(nullSelectionDoc)
assert.deepEqual(serializedNullSelection.doc.selectedLayerIds, [],
  'project serialization normalizes an explicitly null selection to empty')
assert.equal(serializedNullSelection.historySnapshots?.[0]?.state.selectedLayerIds, null,
  'History serialization preserves an explicitly null selection')

const pagesPanelSource = readFileSync(
  new URL('../src/editor/components/panels/fireworks-panels.tsx', import.meta.url),
  'utf8',
)
assert.match(
  pagesPanelSource,
  /group\.kind === 'artboard' \? group\.artboardId \?\? null : null/,
  'only an artboard occurrence activates an artboard; diagnostic occurrences return to Canvas',
)
assert.doesNotMatch(
  pagesPanelSource,
  /group\.kind === 'artboard' \|\| group\.kind === 'excluded'/,
  'an excluded occurrence must not activate the artboard that excludes it',
)
assert.match(
  pagesPanelSource,
  /return group\.kind === 'pdf' \|\| group\.kind === 'untagged'/,
  'PDF source-page and untagged occurrences cannot activate their underlying Canvas layer',
)
assert.match(
  pagesPanelSource,
  /partitionLayersByArtboardForDisplay\(doc\.layers, boards\)/,
  'the Pages tree resolves clipping from the authoritative bottom-to-top stack',
)
assert.match(
  pagesPanelSource,
  /tabIndex=\{readOnly \? -1 : tabIndex\}/,
  'a PDF source-page occurrence is inert while editable rows use one roving tree tab stop',
)
assert.match(
  pagesPanelSource,
  /data-page-tree-readonly=\{readOnly \? 'true' : undefined\}/,
  'read-only provenance rows are marked so keyboard navigation can skip them',
)
assert.match(
  pagesPanelSource,
  /allowOrdering=\{false\}/,
  'derived Pages-tree menus omit global ordering and Merge Down',
)
assert.match(
  pagesPanelSource,
  /allowClipping=\{group\.kind === 'canvas'\}/,
  'only the global Canvas branch permits clipping from the Pages tree',
)
assert.match(
  pagesPanelSource,
  /stackScope="view"[\s\S]*structuralScope="global"/,
  'Pages-tree content edits stay view-scoped while Duplicate and Delete explicitly request the authoritative global stack',
)
assert.match(
  pagesPanelSource,
  /discloseGlobalScope/,
  'Pages-tree Duplicate and Delete disclose their global-stack scope',
)
assert.match(
  pagesPanelSource,
  /pdfPartition\.untaggedPdfLayers\.length/,
  'the Pages tree only creates an untagged branch for genuine PDF provenance',
)
assert.doesNotMatch(
  pagesPanelSource,
  /children: pdfPartition\.untaggedLayers/,
  'ordinary editor layers are not duplicated into an untagged PDF branch',
)
assert.match(
  pagesPanelSource,
  /Duplicate and Delete act on the global stack/,
  'the Pages tree explains that its destructive commands mutate the shared stack',
)
const layerContextMenuSource = readFileSync(
  new URL('../src/editor/components/workspace/canvas-context-menu.tsx', import.meta.url),
  'utf8',
)
assert.match(
  layerContextMenuSource,
  /discloseGlobalScope \? ' \(Global Stack\)' : ''/,
  'the shared layer context menu labels globally scoped Duplicate and Delete commands',
)
assert.ok(
  pagesPanelSource.includes('stackScope="view"') &&
    pagesPanelSource.includes('structuralScope="global"') &&
    layerContextMenuSource.includes('engine.duplicateSelectedLayers({ scope: structuralScope })') &&
    layerContextMenuSource.includes('engine.deleteSelectedLayers({ scope: structuralScope })'),
  'the Pages tree forwards separate view and authoritative scopes to the engine mutation APIs',
)
assert.ok(
  pagesPanelSource.includes('`${group.label} ${group.detail}`.toLowerCase().includes(normalizedQuery)'),
  'Pages search matches both a group label and its diagnostic detail',
)

console.log('Pages tree partitioning, PDF provenance, selection and project/History metadata round trips validated')
