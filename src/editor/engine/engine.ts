// ============================================================
// Chay's Photo Engine — the single facade API for tools, panels, dialogs, menus
// Owns: documents, layers, selection, history, strokes, actions, previews
// ============================================================
import type {
  AdjustmentType, AnimFrame, BlendIfSettings, DialogType, ExportOptions, FilterType, Layer, LayerFX, LayerKind,
  PsDocument, PsAction, ActionStep, Rect, SelectionCombine, SelectionState, SavedChannel, HistoryState, ShapeSpec, TextSpec, ImageMetadata, ProofSettings,
  ChannelView, ChannelTarget, BrushSettings, BlendMode, SavedPath, PathAnchor, LayerComp, LayerCompOptions, LayerCompLayerState, HistorySnapshot, HistorySnapshotAutoPolicy, TransformWarpSpec, TransformSpec,
  PdfHandledAnnotation, PdfSourceFile, PdfSourceOwnership,
} from '../types'
import { TOOL_MAP, BLEND_GCO } from '../constants/tools'
import {
  createCanvas, ctx2d, cloneCanvas, uid, getImageData, putImageData,
  hexToRgb, rgbToHex, clamp, drawSoftDab, canvasToBlob, downloadBlob, getMaskAlpha,
  canvasProfile, canvasPixelCapabilities, setCanvasWorkingProfile, getProcessingPixelData, putProcessingPixelData,
  getFloat16ImageData, hdrFloat32ToPreviewCanvas, srgbToSceneLinear,
} from '../utils/canvas'
import {
  compositeDocument, getFlatComposite, invalidateFlat, newLayer,
  renderShapeCanvas, renderTextCanvas, prepareLayer,
} from './document'
import { gaussianBlurChannel } from '../image-ops/core'
import { suggestPerceptualWandTolerances } from '../image-ops/wand'
import { defringe, removeMatte } from '../image-ops/matting'
import { autoTone, autoContrast, autoColor } from '../image-ops/auto'
import { runPixelOpAsync, runPixelOpFromCanvas, type PixelOpSpec } from './pixel-worker'
import { isGlEnabled, setGlEnabled, glInfo, glAvailable } from './gl/gl-core'
import { resampleCanvas } from '../utils/canvas'
import {
  combineSelection, selectionFromMask, maskCanvasFromAlpha, modifySelection,
  type ModifySelectionOptions,
  modifySelectionColorAware,
  channelMaskFromComposite, computeBounds, invertMaskAlpha,
} from './selection'
import { getScriptApi } from './scripting-api'
import * as imageOps from '../image-ops'
import { isFloatPixelImage, type PixelImage } from '../image-ops/pixel-data'
import { homography, projectPoint, quadOutputSize, warpCanvasPerspective, type Point2 } from '../image-ops/perspective'
import {
  cloneWarpMesh, mapNormalizedPointThroughWarp, mapRectPointToQuad, regularWarpMesh,
  validateWarpMesh, warpCanvasToMesh, warpCanvasToQuad, warpMeshDestinationPoints,
} from '../image-ops/transform'
import { mapVectorMask, vectorMaskBounds, vectorMaskComponents, type VectorMaskOp } from './vector-mask'
import { buildCompoundVectorMask } from './compound-paths'
import { shapeSpecToClosedAnchors } from './shape-path-anchors'
import { mapVectorPaintGeometry } from './vector-live-paint'
import { extractShapeBuilderFaces } from './shape-builder-topology'
import { insertGradientMeshColumn, insertGradientMeshRow, removeGradientMeshColumn, removeGradientMeshRow } from './gradient-mesh'
import { MAX_ARTBOARDS, layersForActiveArtboard, normalizeArtboards, scaleArtboards, translateArtboards, type Artboard } from '../artboards'
import { selectLayerInOrder, type LayerSelectionModifiers } from '../layer-selection'
import { embedRasterMetadata } from '../formats/metadata-write'
import { isCanonicalPdfAnnotationId, normalizePdfAnnotationId } from '../formats/pdf-annotation-identity'
import {
  normalizePdfSourceId,
  pdfLayerCanvasRect,
  pdfLooksLikePdfContentSourceObjectKey,
  pdfRecoveredSourceObjectKind,
  pdfRecoveredSourcePageNumber,
  pdfSourceContainerState,
  pdfSourceObjectKey,
  pdfSourcePageState,
} from '../formats/pdf-source-object'
import {
  clonePdfSourceOwnership,
  reconcilePdfSourceOwnership,
} from '../formats/pdf-ownership'
import { affineHdrPixels, cropHdrPixels, flipHdrPixels, resampleHdrPixels, rotateHdrPixels } from '../image-ops/hdr-geometry'
import { splitHdrSelectionPixels } from '../image-ops/selection-pixels'
import { hasHdrFillCoverage, paintHdrRasterFill } from '../image-ops/hdr-fill'
import { rasterTransparencyAlpha } from '../image-ops/layer-transparency'
import { applyHdrRasterMask, createLayerMaskAlpha, type LayerMaskCreationMode } from '../image-ops/layer-mask'
import { layerContentForRasterization } from './rasterize-layer'
import { compositeHdrRasters, type HdrCompositeLayer } from '../image-ops/hdr-composite'
import { docRectToLayerRect, channelTargetComponents } from '../image-ops/channel-restrict'
import type { PlaneSnapshotF32 } from '../image-ops/channel-restrict'
import {
  captureCanvasPlanes, restoreCanvasPlanes, captureHdrPlanes, restoreHdrPlanes,
  resolveChannelTarget, translateEraseStrokeToColor, type CanvasPlaneSnapshot,
} from './channel-target'

export const MAX_HISTORY = 50
/**
 * Soft cap on the combined pixel bytes pinned by the rolling history buffer.
 * States are evicted oldest-first until under budget; the 50-state count cap
 * remains the hard upper bound. A single state larger than the budget is
 * retained (bounded by document size) rather than dropping the newest state.
 */
export const MAX_HISTORY_BYTES = 256 * 1024 * 1024

const HISTORY_SNAPSHOT_PREFS_KEY = 'zphoto-history-snapshot-prefs'
export interface HistorySnapshotPreferences {
  autoNewDocument: boolean
  autoOpenedDocument: boolean
}

function loadHistorySnapshotPreferences(): HistorySnapshotPreferences {
  const fallback = { autoNewDocument: true, autoOpenedDocument: true }
  if (typeof window === 'undefined') return fallback
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_SNAPSHOT_PREFS_KEY) || '{}')
    return {
      autoNewDocument: raw?.autoNewDocument !== false,
      autoOpenedDocument: raw?.autoOpenedDocument !== false,
    }
  } catch {
    return fallback
  }
}

function canvasDepthForDocument(depth: 8 | 16 | 32 | undefined): 8 | 16 {
  return depth === 8 ? 8 : 16
}

/** Resolve the effective layer selection without reviving an explicit empty selection. */
function selectedLayerIdsForDocument(doc: PsDocument): string[] {
  if (doc.selectedLayerIds === undefined) {
    return doc.activeLayerId ? [doc.activeLayerId] : []
  }
  return doc.selectedLayerIds ?? []
}

/**
 * Revision token for persistent worker-side Lab analysis. It mirrors the
 * inputs that can change the sampled pixels, including in-progress brush
 * strokes, layer masks, visibility, artboards and channel views.
 */
function wandAnalysisRevision(
  doc: PsDocument,
  sample: 'composite' | 'layer',
  layer?: Layer | null,
): string {
  const stroke = `${doc._strokeLayerId ?? ''}.${doc._strokeV ?? 0}`
  const view = `${doc.activeArtboardId ?? ''}|${doc.channelView}|${doc.channelTarget}|${doc.previewAdjustment ? JSON.stringify(doc.previewAdjustment) : ''}`
  if (sample === 'layer' && layer) {
    return [
      doc.id, 'layer', layer.id, doc.width, doc.height, doc._epoch, stroke, view,
      layer._v, layer._mv, layer.kind, layer.visible ? 1 : 0,
      layer.opacity, layer.blendMode, layer.maskEnabled ? 1 : 0,
      layer.offsetX ?? 0, layer.offsetY ?? 0,
      layer.canvas?.width ?? 0, layer.canvas?.height ?? 0,
    ].join(':')
  }
  const activeBoard = doc.activeArtboardId
    ? doc.artboards?.find(board => board.id === doc.activeArtboardId)
    : undefined
  const inclusion = activeBoard?.visibleLayerIds ? activeBoard.visibleLayerIds.join(',') : ''
  const layers = doc.layers.map(item => [
    item.id, item._v, item._mv, item.visible ? 1 : 0, item.opacity,
    item.blendMode, item.maskEnabled ? 1 : 0, item.clipped ? 1 : 0,
  ].join('.')).join(',')
  return [doc.id, 'composite', doc.width, doc.height, doc._epoch, stroke, view, inclusion, layers].join(':')
}

/** True when an artboard's effective allow-list includes a layer. */
function artboardIncludesLayer(
  layer: Layer,
  board: { id: string; visibleLayerIds?: string[] },
): boolean {
  if (layer.artboardId !== undefined && layer.artboardId !== board.id) return false
  return board.visibleLayerIds === undefined || board.visibleLayerIds.includes(layer.id)
}

/** True when every clipped layer has a visible clipping base in every branch. */
function clippingRelationshipsAreValid(
  layers: readonly Layer[],
  artboards: readonly Artboard[],
  overrides: ReadonlyMap<string, boolean>,
): boolean {
  const clipped = (layer: Layer): boolean => overrides.get(layer.id) ?? layer.clipped
  const bases = new Map<string, string | null>()
  let baseId: string | null = null
  for (const layer of layers) {
    if (!clipped(layer)) baseId = layer.id
    bases.set(layer.id, clipped(layer) ? baseId : layer.id)
  }
  for (const layer of layers) {
    if (!clipped(layer)) continue
    const base = bases.get(layer.id)
    if (!base) return false
  }
  for (const board of artboards) {
    const included = new Set(layers.filter(layer =>
      (layer.artboardId === undefined || layer.artboardId === board.id) &&
      (board.visibleLayerIds === undefined || board.visibleLayerIds.includes(layer.id))
    ).map(layer => layer.id))
    for (const layer of layers) {
      if (!clipped(layer) || !included.has(layer.id)) continue
      const base = bases.get(layer.id)
      if (!base || !included.has(base)) return false
    }
  }
  return true
}

/** The durable ownership of a PDF source, even after its bytes are gone. */
function pdfSourceOwnership(doc: PsDocument): PdfSourceOwnership | undefined {
  return clonePdfSourceOwnership(
    reconcilePdfSourceOwnership(doc.pdfSourceOwnership, doc.pdfSource),
  )
}

/** Describe a recovered PDF object for deletion tombstones and source matching. */
function pdfHandledAnnotationForLayer(layer: Layer): PdfHandledAnnotation | null {
  const source = layer.pdfSource
  if (!source || source.sourceFormat !== 'pdf') return null

  const containerState = pdfSourceContainerState(source)
  const sourcePdfId = normalizePdfSourceId(source.sourcePdfId)
  const malformedSourcePdfId = containerState === 'malformed'
  const pageState = pdfSourcePageState(source)
  const pageNumber = pdfRecoveredSourcePageNumber(source)
  const malformedPage = pageState === 'malformed'
  const canvasRect = pdfLayerCanvasRect(layer)

  // A page image is not baked recovered content. Its own deletion does not
  // need a source-content tombstone, even when malformed page metadata keeps
  // the exporter from reusing that page.
  if (source.visualReference === true && pageNumber === null) return null

  const contentKind = pdfRecoveredSourceObjectKind(source)
  const hasSourceObjectKind = Object.prototype.hasOwnProperty.call(source, 'sourceObjectKind')
  const hasSourceObjectKey = Object.prototype.hasOwnProperty.call(source, 'sourceObjectKey')
  const rawSourceObjectKey = typeof source.sourceObjectKey === 'string' &&
    source.sourceObjectKey.length > 0 && source.sourceObjectKey.length <= 500 &&
    !/[\u0000-\u001f\u007f]/.test(source.sourceObjectKey)
    ? source.sourceObjectKey
    : undefined
  const sourceObjectKey = pdfSourceObjectKey(source)
  const malformedSourceObjectKey = hasSourceObjectKey && !sourceObjectKey
  const missingContentDiscriminator = !hasSourceObjectKind &&
    pdfLooksLikePdfContentSourceObjectKey(source.sourceObjectKey)

  if (contentKind) {
    const effectiveKind = malformedSourceObjectKey || missingContentDiscriminator ||
      contentKind === 'malformed' ? 'malformed' : contentKind
    const subtype = effectiveKind === 'text' ? 'Text'
      : effectiveKind === 'vector' ? 'Vector'
        : effectiveKind === 'image' ? 'Image' : 'Content'
    const identityState: NonNullable<PdfHandledAnnotation['sourceIdentityState']> =
      malformedSourceObjectKey || missingContentDiscriminator || contentKind === 'malformed' ||
      malformedSourcePdfId || malformedPage
        ? 'malformed'
        : containerState === 'missing' ? 'missing'
          : sourceObjectKey ? 'exact' : 'missing'
    // A malformed key can name any page, so its tombstone must block the
    // whole document. A missing container is page-scoped but remains
    // ambiguous, because the destination identity cannot replace the layer's
    // own evidence.
    const documentWide = malformedSourceObjectKey || missingContentDiscriminator ||
      contentKind === 'malformed' || malformedSourcePdfId || pageNumber === null
    return {
      pageNumber: pageNumber ?? 0,
      ...(documentWide ? { documentWide: true as const } : {}),
      subtype,
      // Page content has no annotation rectangle in source points. Its stable
      // tombstone uses the rendered-page bounds that redact the visual mark.
      // A malformed or legacy layer without those bounds still receives a
      // tombstone: the exporter must fail closed rather than silently carry
      // the deleted object back from the original source page.
      rect: canvasRect ? canvasRect.slice() : [],
      form: false,
      ...(sourcePdfId ? { sourcePdfId } : {}),
      sourcePdfIdState: containerState,
      ...(rawSourceObjectKey ? { sourceObjectKey: rawSourceObjectKey } : {}),
      sourceObjectKind: effectiveKind,
      sourceIdentityState: identityState,
      ...(canvasRect ? { canvasRect: canvasRect.slice() } : {}),
    }
  }

  const editableObject = typeof source.editableObject === 'string' ? source.editableObject : ''
  const sourceClass = typeof source.sourceObjectClass === 'string' ? source.sourceObjectClass : ''
  const form = sourceClass === 'form' ||
    editableObject === 'formText' || editableObject === 'formChoice' ||
    editableObject === 'formSignature' || editableObject === 'formCheckbox' ||
    editableObject === 'formRadio' || editableObject === 'formPushButton'
  const annotation = sourceClass === 'annotation' ||
    editableObject === 'link' || editableObject === 'annotationMarkup' ||
    editableObject === 'annotationNote' || editableObject === 'annotationStamp' ||
    editableObject === 'annotationFileAttachment' || editableObject === 'annotationFreeText' ||
    editableObject === 'annotationInk' || editableObject === 'annotationShape'
  const hasSourceAnnotationId = Object.prototype.hasOwnProperty.call(source, 'sourceAnnotationId')
  const normalizedSourceAnnotationId = normalizePdfAnnotationId(source.sourceAnnotationId)
  const sourceAnnotationId = isCanonicalPdfAnnotationId(normalizedSourceAnnotationId)
    ? normalizedSourceAnnotationId
    : undefined
  const malformedSourceAnnotationId = hasSourceAnnotationId &&
    (!normalizedSourceAnnotationId || !isCanonicalPdfAnnotationId(normalizedSourceAnnotationId))
  const hasSourceAnnotationOrdinal = Object.prototype.hasOwnProperty.call(source, 'sourceAnnotationOrdinal')
  const sourceAnnotationOrdinal = Number.isSafeInteger(source.sourceAnnotationOrdinal) &&
    (source.sourceAnnotationOrdinal as number) >= 0
    ? source.sourceAnnotationOrdinal as number
    : undefined
  const malformedSourceAnnotationOrdinal = hasSourceAnnotationOrdinal &&
    sourceAnnotationOrdinal === undefined
  const rawRect = source.sourcePdfRect
  const validSourceRect = Array.isArray(rawRect) && rawRect.length === 4 &&
    rawRect.every(value => typeof value === 'number' && Number.isFinite(value)) &&
    rawRect[2] > rawRect[0] && rawRect[3] > rawRect[1]
    ? rawRect as number[]
    : null
  const subtype = typeof source.sourceAnnotationSubtype === 'string'
    ? source.sourceAnnotationSubtype
    : form ? 'Widget' : ''

  if (!form && !annotation) {
    // A recovered PDF object whose class cannot be proved must not disappear
    // without a deletion record. The malformed tombstone makes export fail
    // closed instead of allowing the retained source page to bring it back.
    if (source.visualReference === true) return null
    const documentWide = malformedSourcePdfId || malformedPage || pageNumber === null
    return {
      pageNumber: pageNumber ?? 0,
      ...(documentWide ? { documentWide: true as const } : {}),
      subtype,
      rect: [],
      form: false,
      ...(sourcePdfId ? { sourcePdfId } : {}),
      sourcePdfIdState: containerState,
      ...(rawSourceObjectKey ? { sourceObjectKey: rawSourceObjectKey } : {}),
      sourceObjectKind: 'malformed',
      sourceIdentityState: 'malformed',
      ...(canvasRect ? { canvasRect: canvasRect.slice() } : {}),
    }
  }

  const identityState: NonNullable<PdfHandledAnnotation['sourceIdentityState']> =
    malformedSourcePdfId || malformedSourceAnnotationId || malformedSourceAnnotationOrdinal ||
    malformedPage
      ? 'malformed'
      : containerState === 'missing' ? 'missing'
        : sourceAnnotationId || sourceAnnotationOrdinal !== undefined
          ? 'exact'
          : validSourceRect ? 'legacy-geometry' : 'missing'
  const documentWide = malformedSourcePdfId || malformedPage || pageNumber === null
  return {
    pageNumber: pageNumber ?? 0,
    ...(documentWide ? { documentWide: true as const } : {}),
    subtype,
    // An identity-based tombstone may deliberately have no source rectangle.
    // The exporter will still require safe rendered-page bounds before it can
    // remove a painted mark from the visual reference.
    rect: validSourceRect ? validSourceRect.slice() : [],
    form,
    ...(sourcePdfId ? { sourcePdfId } : {}),
    sourcePdfIdState: containerState,
    ...(sourceAnnotationId ? { sourceAnnotationId } : {}),
    ...(sourceAnnotationOrdinal !== undefined ? { sourceAnnotationOrdinal } : {}),
    sourceIdentityState: identityState,
    ...(canvasRect ? { canvasRect: canvasRect.slice() } : {}),
  }
}

function pdfHandledAnnotationKey(annotation: PdfHandledAnnotation): string {
  const rect = annotation.rect.map(value => Math.round(value * 1000) / 1000).join(',')
  // A source annotation can be recovered as several marks (for example the
  // quads of one highlight or the strokes of one ink annotation). Its PDF
  // rectangle is then shared, while each mark has its own rendered-page
  // rectangle. Keep the canvas rectangle in the identity so deleting every
  // mark records every visual area that has to be redacted.
  const canvasRect = annotation.canvasRect
    ? annotation.canvasRect.map(value => Math.round(value * 1000) / 1000).join(',')
    : ''
  const scope = annotation.documentWide ? 'document' : `page:${annotation.pageNumber}`
  if (annotation.sourceObjectKind) {
    const sourceIdentity = annotation.sourceObjectKey
      ? `key:${annotation.sourceObjectKey}`
      : `rect:${rect}`
    return `${annotation.sourcePdfId ?? ''}|${scope}|content:${annotation.sourceObjectKind}|${annotation.sourceIdentityState ?? ''}|${sourceIdentity}`
  }
  const sourceIdentity = normalizePdfAnnotationId(annotation.sourceAnnotationId) ??
    (annotation.sourceAnnotationOrdinal !== undefined
      ? `ordinal:${annotation.sourceAnnotationOrdinal}`
      : '')
  return `${annotation.sourcePdfId ?? ''}|${scope}|${annotation.form ? 'Widget' : annotation.subtype}|${annotation.sourceIdentityState ?? ''}|${sourceIdentity}|${rect}|${canvasRect}`
}

/** Remember deleted recovered objects so the exporter cannot carry them back. */
function rememberDeletedPdfAnnotations(
  doc: PsDocument,
  removed: readonly Layer[],
  survivors: readonly Layer[],
): void {
  const surviving = new Set(survivors.flatMap(layer => {
    const annotation = pdfHandledAnnotationForLayer(layer)
    return annotation ? [pdfHandledAnnotationKey(annotation)] : []
  }))
  const additions = new Map<string, PdfHandledAnnotation>()
  for (const layer of removed) {
    const annotation = pdfHandledAnnotationForLayer(layer)
    if (!annotation) continue
    const key = pdfHandledAnnotationKey(annotation)
    if (surviving.has(key) || additions.has(key)) continue
    additions.set(key, annotation)
  }
  if (!additions.size) return
  const current = doc.pdfHandledAnnotations ?? []
  const keys = new Set(current.map(pdfHandledAnnotationKey))
  const next = [...current]
  for (const [key, annotation] of additions) {
    if (keys.has(key)) continue
    keys.add(key)
    next.push(annotation)
  }
  doc.pdfHandledAnnotations = next
}

function canvasFloatSnapshot(canvas: HTMLCanvasElement): Float32Array {
  const hi = getFloat16ImageData(canvas)
  if (hi?.data) {
    const src = hi.data as ArrayLike<number>
    const out = new Float32Array(src.length)
    for (let i = 0; i < src.length; i++) out[i] = Number(src[i])
    return out
  }
  const d = getImageData(canvas).data
  const out = new Float32Array(d.length)
  for (let i = 0; i < d.length; i++) out[i] = d[i] / 255
  return out
}

function hdrPixelsFromCanvas(canvas: HTMLCanvasElement): Float32Array {
  const preview = canvasFloatSnapshot(canvas)
  const out = new Float32Array(preview.length)
  for (let i = 0; i < preview.length; i += 4) {
    out[i] = srgbToSceneLinear(preview[i])
    out[i + 1] = srgbToSceneLinear(preview[i + 1])
    out[i + 2] = srgbToSceneLinear(preview[i + 2])
    out[i + 3] = preview[i + 3]
  }
  return out
}

function hdrProcessingImage(layer: Layer): PixelImage | null {
  if (!layer.hdrPixels || !layer.canvas) return null
  const data = new Float32Array(layer.hdrPixels.length)
  for (let i = 0; i < data.length; i++) data[i] = layer.hdrPixels[i] * 255
  return {
    width: layer.canvas.width,
    height: layer.canvas.height,
    data,
    precision: 'float32',
    dynamicRange: 'scene-linear',
  }
}

function commitHdrProcessingImage(layer: Layer, img: PixelImage): boolean {
  if (!layer.hdrPixels || !layer.canvas || !isFloatPixelImage(img)) return false
  const expected = layer.canvas.width * layer.canvas.height * 4
  if (img.data.length !== expected) return false
  const hdr = new Float32Array(expected)
  for (let i = 0; i < expected; i++) hdr[i] = img.data[i] / 255
  layer.hdrPixels = hdr
  layer.hdrColorSpace = 'linear-srgb'
  layer.canvas = hdrFloat32ToPreviewCanvas(hdr, img.width, img.height, 'srgb')
  layer._hdrPreviewBefore = null
  return true
}

function processSelectionMaskRegion(
  mask: HTMLCanvasElement,
  bounds: Rect,
  feather: number,
  hardThreshold: boolean,
): void {
  const sigma = Math.max(0, feather)
  const pad = Math.max(2, sigma > 0 ? Math.ceil(sigma * 3) + 2 : 2)
  const x0 = Math.max(0, Math.floor(bounds.x) - pad)
  const y0 = Math.max(0, Math.floor(bounds.y) - pad)
  const x1 = Math.min(mask.width, Math.ceil(bounds.x + bounds.w) + pad)
  const y1 = Math.min(mask.height, Math.ceil(bounds.y + bounds.h) + pad)
  const w = x1 - x0, h = y1 - y0
  if (w <= 0 || h <= 0) return

  const mc = ctx2d(mask)
  const md = mc.getImageData(x0, y0, w, h)
  if (hardThreshold) {
    for (let i = 3; i < md.data.length; i += 4) md.data[i] = md.data[i] >= 128 ? 255 : 0
  }
  if (sigma > 0) {
    const alpha = new Float32Array(w * h)
    for (let i = 0, j = 3; i < alpha.length; i++, j += 4) alpha[i] = md.data[j]
    const blurred = gaussianBlurChannel(alpha, w, h, sigma)
    for (let i = 0, j = 3; i < blurred.length; i++, j += 4) md.data[j] = blurred[i]
  }
  mc.putImageData(md, x0, y0)
}

type Listener = () => void

export type TransformMode = 'free' | 'scale' | 'rotate' | 'skew' | 'distort' | 'perspective' | 'warp'
export type TransformReference = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'
export interface LayerTransformCommand {
  mode: TransformMode
  x?: number
  y?: number
  scaleX?: number
  scaleY?: number
  rotation?: number
  skewX?: number
  skewY?: number
  perspectiveX?: number
  perspectiveY?: number
  reference?: TransformReference
  cornerOffsets?: [Point2, Point2, Point2, Point2]
  warp?: TransformWarpSpec | null
  /** Shared document-space bounds used as the reference frame for group transforms. */
  referenceBounds?: { x: number; y: number; w: number; h: number }
}

/** 1×1 scratch context for measuring text (layerContentRect) — measureText
 *  only needs the font state, never the backing store size */
let _textCtx: CanvasRenderingContext2D | null = null
function textMeasureCtx(): CanvasRenderingContext2D {
  if (!_textCtx) {
    const c = document.createElement('canvas')
    c.width = 1; c.height = 1
    _textCtx = c.getContext('2d')!
  }
  return _textCtx
}

export interface UIBridge {
  openDialog(type: DialogType, props?: Record<string, any>): void
  toast(msg: string, type?: 'info' | 'success' | 'error'): void
}

/** Scope for commands that change the authoritative layer stack. */
export type LayerStackScope = 'view' | 'global'
export interface LayerStackMutationOptions {
  /** The flat Layers panel may explicitly request the global stack. */
  scope?: LayerStackScope
}

export class Engine {
  docs: PsDocument[] = []
  private _activeId: string | null = null
  private listeners = new Set<Listener>()
  private renderer: { requestRender(): void } | null = null
  ui: UIBridge | null = null

  // clone stamp source
  cloneSource: { x: number; y: number; layerId: string | null } | null = null

  // actions recorder
  actions: PsAction[] = []
  private recordingAction: PsAction | null = null
  private lastTransformCommand: LayerTransformCommand | null = null
  /** Remember only successfully committed filters, scoped to the source document. */
  private lastAppliedFilters = new WeakMap<PsDocument, { type: FilterType; params: Record<string, any> }>()

  canRepeatLastFilter(): boolean {
    const doc = this.activeDoc
    const layer = this.activeLayer
    return !!doc && !!layer && !layer.locked && layer.kind !== 'adjustment'
      && this.lastAppliedFilters.has(doc)
  }

  async repeatLastFilter(): Promise<void> {
    if (!this.canRepeatLastFilter()) return
    const doc = this.activeDoc!
    const layer = this.activeLayer!
    const last = this.lastAppliedFilters.get(doc)!
    await this.applyFilterToLayerAsync(layer.id, last.type, structuredClone(last.params))
  }

  private rememberLastFilter(doc: PsDocument, type: FilterType, params: Record<string, any>): void {
    this.lastAppliedFilters.set(doc, { type, params: structuredClone(params) })
  }

  /** Photoshop Select > Reselect: document-scoped, detached last deselection. */
  private lastDeselectedSelections = new WeakMap<PsDocument, SelectionState>()

  // Preview leases ensure that a dialog's unmount/Cancel cannot accidentally
  // erase another dialog's live preview or clear the wrong document's preview.
  private filterPreviewOwners = new WeakMap<PsDocument, symbol>()
  private adjustmentPreviewOwners = new WeakMap<PsDocument, symbol>()

  private mergeHdrCanvasEdits(layer: Layer): void {
    if (!layer.hdrPixels || !layer.canvas || !layer._hdrPreviewBefore) return
    const before = layer._hdrPreviewBefore
    const now = canvasFloatSnapshot(layer.canvas)
    if (before.length !== now.length || layer.hdrPixels.length !== now.length) {
      layer.hdrPixels = hdrPixelsFromCanvas(layer.canvas)
      layer.hdrColorSpace = 'linear-srgb'
      layer._hdrPreviewBefore = null
      return
    }
    const hdr = layer.hdrPixels
    const eps = 1e-5
    for (let i = 0; i < now.length; i += 4) {
      if (
        Math.abs(now[i] - before[i]) <= eps &&
        Math.abs(now[i + 1] - before[i + 1]) <= eps &&
        Math.abs(now[i + 2] - before[i + 2]) <= eps &&
        Math.abs(now[i + 3] - before[i + 3]) <= eps
      ) continue
      hdr[i] = srgbToSceneLinear(now[i])
      hdr[i + 1] = srgbToSceneLinear(now[i + 1])
      hdr[i + 2] = srgbToSceneLinear(now[i + 2])
      hdr[i + 3] = now[i + 3]
    }
    layer._hdrPreviewBefore = null
  }

  private syncPendingHdrCanvasEdits(doc: PsDocument | null = this.activeDoc): void {
    if (!doc) return
    for (const layer of doc.layers) this.mergeHdrCanvasEdits(layer)
  }

  private processingPixelsForLayer(layer: Layer): PixelImage | null {
    if (!layer.canvas) return null
    return hdrProcessingImage(layer) ?? getProcessingPixelData(layer.canvas)
  }

  private commitProcessingPixelsForLayer(layer: Layer, img: PixelImage): void {
    if (commitHdrProcessingImage(layer, img)) return
    if (layer.canvas) putProcessingPixelData(layer.canvas, img)
    layer._hdrPreviewBefore = null
  }

  onChange(cb: Listener): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  setRenderer(r: { requestRender(): void; pokeOverlay?(): void; viewChanged?(): void }) { this.renderer = r }
  requestRender() { this.renderer?.requestRender() }
  /** overlay-only repaint (selection previews, paths, marching ants) — no composite */
  pokeOverlay() { (this.renderer as any)?.pokeOverlay?.() }
  /** view-only repaint (pan/zoom re-blit of the cached composite) — no composite */
  viewChanged() { (this.renderer as any)?.viewChanged?.() }

  setProofSettings(settings: Partial<ProofSettings>) {
    const doc = this.activeDoc
    if (!doc) return
    const current: ProofSettings = {
      enabled: false,
      gamutWarning: false,
      profile: 'cmyk-swop',
      intent: 'relative',
      blackPointCompensation: true,
      simulatePaperColor: false,
      ...doc.proof,
    }
    doc.proof = { ...current, ...structuredClone(settings) }
    // Proof setup is view state: do not dirty the document or add History.
    this.emitView()
  }

  toggleProofColors() {
    const doc = this.activeDoc
    if (!doc) return
    this.setProofSettings({ enabled: !(doc.proof?.enabled ?? false) })
  }

  toggleGamutWarning() {
    const doc = this.activeDoc
    if (!doc) return
    this.setProofSettings({ gamutWarning: !(doc.proof?.gamutWarning ?? false) })
  }

  emit() {
    // Keep multi-layer selection coherent no matter which subsystem changed
    // activeLayerId. The active layer is always the primary member.
    const doc = this.activeDoc
    this.syncPendingHdrCanvasEdits(doc)
    if (doc) {
      const valid = selectedLayerIdsForDocument(doc)
        .filter(id => doc.layers.some(layer => layer.id === id))
      doc.selectedLayerIds = valid
      if (!valid.length) {
        // An explicitly empty selection is an editing state. It must not be
        // revived merely because an active layer id is still present.
        doc.activeLayerId = null
      } else {
        const eligible = new Set(layersForActiveArtboard(
          doc.layers, doc.artboards ?? [], doc.activeArtboardId,
        ).map(layer => layer.id))
        const eligibleSelection = valid.filter(id => eligible.has(id))
        doc.activeLayerId = doc.activeLayerId && eligibleSelection.includes(doc.activeLayerId)
          ? doc.activeLayerId
          : eligibleSelection[eligibleSelection.length - 1] ?? null
      }
    }
    this.requestRender()
    for (const l of this.listeners) l()
  }
  /** selection-only change: listeners + overlay repaint, main canvas untouched */
  emitOverlay() {
    this.pokeOverlay()
    for (const l of this.listeners) l()
  }
  /** view-only change (pan/zoom): listeners (zoom readout) + re-blit, no composite */
  emitView() {
    this.viewChanged()
    for (const l of this.listeners) l()
  }

  get activeDoc(): PsDocument | null {
    return this.docs.find(d => d.id === this._activeId) ?? null
  }
  get doc(): PsDocument | null { return this.activeDoc }
  get activeLayer(): Layer | null {
    const d = this.activeDoc
    if (!d) return null
    return d.layers.find(l => l.id === d.activeLayerId) ?? null
  }
  get hasInternalClipboard(): boolean { return this._clip !== null }
  layerById(id: string): Layer | null {
    const d = this.activeDoc
    return d ? d.layers.find(l => l.id === id) ?? null : null
  }

  /**
   * Right-click action targets must match the layer under the pointer.
   * Keep an existing multi-selection when its member is clicked; otherwise
   * select only the clicked layer. Selection changes are UI state, not History.
   */
  /** Clear the active layer focus without changing layer contents or pixel selection. */
  deselectActiveLayer(): void {
    const doc = this.activeDoc
    if (!doc || (!doc.activeLayerId && !(doc.selectedLayerIds?.length))) return
    doc.activeLayerId = null
    doc.selectedLayerIds = []
    this.emit()
  }

  focusLayerFromContextMenu(id: string): void {
    const doc = this.activeDoc
    if (!doc || !doc.layers.some(layer => layer.id === id)) return
    const selected = doc.selectedLayerIds ?? []
    if (doc.activeLayerId === id && selected.includes(id)) return
    if (!selected.includes(id)) doc.selectedLayerIds = [id]
    doc.activeLayerId = id
    this.emit()
  }

  /** Select a layer from any ordered view, such as the flat Layers panel or a
   *  page-tree branch, while retaining the same modifier behavior. */
  selectLayerInView(
    id: string,
    view: { order?: readonly string[] } & LayerSelectionModifiers = {},
  ): void {
    const doc = this.activeDoc
    if (!doc || !doc.layers.some(layer => layer.id === id)) return
    const order = view.order?.length
      ? view.order
      : doc.layers.slice().reverse().map(layer => layer.id)
    const selection = selectLayerInOrder({
      activeLayerId: doc.activeLayerId,
      selectedLayerIds: selectedLayerIdsForDocument(doc)
        .filter(layerId => doc.layers.some(layer => layer.id === layerId)),
    }, id, order, view)
    doc.activeLayerId = selection.activeLayerId
    doc.selectedLayerIds = selection.selectedLayerIds
    this.emit()
  }

  /**
   * Select a layer in a derived Pages branch and switch to that branch
   * atomically.
   *
   * The selection is captured before the branch context changes. A Ctrl/Cmd
   * click can therefore preserve a selection made in another branch, while a
   * plain or Shift click still follows the normal branch-local behavior. The
   * active target is kept inside the destination branch so canvas commands
   * cannot accidentally act on a layer that is not visible there.
   */
  selectLayerInBranch(
    id: string,
    view: { order?: readonly string[]; activeArtboardId: string | null } & LayerSelectionModifiers,
  ): void {
    const doc = this.activeDoc
    if (!doc || !doc.layers.some(layer => layer.id === id)) return
    const activeArtboardId = view.activeArtboardId
    if (activeArtboardId && !doc.artboards?.some(board => board.id === activeArtboardId)) return
    const previousSelection = selectedLayerIdsForDocument(doc)
      .filter(layerId => doc.layers.some(layer => layer.id === layerId))
    const previousActiveLayerId = doc.activeLayerId
    const order = view.order?.length
      ? view.order
      : doc.layers.slice().reverse().map(layer => layer.id)
    const selection = selectLayerInOrder({
      activeLayerId: previousActiveLayerId,
      selectedLayerIds: previousSelection,
    }, id, order, view)

    const previousArtboardId = doc.activeArtboardId ?? null
    doc.activeArtboardId = activeArtboardId
    const eligible = new Set(layersForActiveArtboard(
      doc.layers, doc.artboards ?? [], activeArtboardId,
    ).map(layer => layer.id))
    const selectedLayerIds = selection.selectedLayerIds.filter(layerId =>
      doc.layers.some(layer => layer.id === layerId))
    const activeLayerId = selection.activeLayerId && eligible.has(selection.activeLayerId)
      ? selection.activeLayerId
      : [...selectedLayerIds].reverse().find(layerId => eligible.has(layerId)) ?? null
    doc.selectedLayerIds = selectedLayerIds
    doc.activeLayerId = activeLayerId
    if (previousArtboardId !== activeArtboardId) invalidateFlat(doc)
    this.emit()
  }

  /**
   * True when the current command may change the authoritative layer stack.
   *
   * An active artboard is a derived view. View-scoped commands must not
   * reorder or clip its shared source stack. The flat Layers panel can
   * request the global scope explicitly because that panel is authoritative.
   */
  canMutateLayerStack(scope: LayerStackScope = 'global'): boolean {
    const doc = this.activeDoc
    return !!doc && (scope === 'global' || !doc.activeArtboardId)
  }

  private refuseLayerStackMutation(action: string, scope: LayerStackScope): boolean {
    if (!this.activeDoc || this.canMutateLayerStack(scope)) return false
    this.ui?.toast(
      `${action} is unavailable in an active artboard. Return to Canvas or use the Layers panel.`,
      'info',
    )
    return true
  }

  /** Activate the shared canvas or one document artboard. */
  setActiveArtboard(
    id: string | null,
    opts: { emit?: boolean; preserveSelection?: boolean } = {},
  ): void {
    const doc = this.activeDoc
    if (!doc) return
    if (id && !doc.artboards?.some(board => board.id === id)) return
    if ((doc.activeArtboardId ?? null) === id) return
    doc.activeArtboardId = id
    // The active/selected layers are editing context as well as selection. A
    // layer that is not part of the new artboard must not remain the target
    // of a paint, delete or transform command. A context-menu activation can
    // preserve the complete cross-branch selection while keeping that active
    // target inside the destination branch.
    const eligible = new Set(layersForActiveArtboard(
      doc.layers, doc.artboards ?? [], id,
    ).map(layer => layer.id))
    const previousSelection = selectedLayerIdsForDocument(doc)
    const selected = opts.preserveSelection
      ? previousSelection.filter(layerId => doc.layers.some(layer => layer.id === layerId))
      : previousSelection.filter(layerId => eligible.has(layerId))
    doc.selectedLayerIds = selected
    // An explicitly empty selection is a valid editing state. Do not revive
    // the old active layer merely because it also belongs to the new view.
    const eligibleSelection = selected.filter(layerId => eligible.has(layerId))
    doc.activeLayerId = eligibleSelection.length === 0
      ? null
      : doc.activeLayerId && eligible.has(doc.activeLayerId)
        ? doc.activeLayerId
        : eligibleSelection[eligibleSelection.length - 1]
    invalidateFlat(doc)
    if (opts.emit !== false) {
      this.emitOverlay()
      this.emit()
    }
  }

  /**
   * Duplicate an artboard and the layers directly assigned to it.
   *
   * Shared layers remain shared. Board-specific layers receive fresh document
   * identities and move with the duplicate, while the duplicate's explicit
   * inclusion list is remapped to those new layer ids.
   */
  duplicateArtboard(id: string): Artboard | null {
    const doc = this.activeDoc
    if (!doc) return null
    const boards = normalizeArtboards(doc.artboards, doc.width, doc.height)
    const source = boards.find(board => board.id === id)
    if (!source || boards.length >= MAX_ARTBOARDS) return null

    const newId = uid()
    const originalLayers = [...doc.layers]
    const copiedLayers = new Map<string, Layer>()
    const nextLayers: Layer[] = []
    // Clone only layers assigned directly to the source board. Shared layers
    // remain the same document objects in every branch. Keep each copied group
    // next to its source group so a copied clipped child still resolves to the
    // same nearest unclipped base in the authoritative global stack.
    for (let index = 0; index < originalLayers.length;) {
      const group: Layer[] = [originalLayers[index]]
      let end = index + 1
      while (end < originalLayers.length && originalLayers[end].clipped) {
        group.push(originalLayers[end])
        end++
      }
      nextLayers.push(...group)
      const directMembers = group.filter(layer => layer.artboardId === source.id)
      if (directMembers.length) {
        const groupCopies = directMembers.map(layer => {
          const copy = this.cloneLayerForDuplicate(layer)
          copy.artboardId = newId
          copiedLayers.set(layer.id, copy)
          return copy
        })
        nextLayers.push(...groupCopies)
      }
      index = end
    }
    doc.layers = nextLayers

    const remapLayerId = (layerId: string): string => copiedLayers.get(layerId)?.id ?? layerId
    const copiedLayerIds = new Set([...copiedLayers.values()].map(layer => layer.id))
    const sharedIds = new Set(originalLayers
      .filter(layer => layer.artboardId === undefined && !copiedLayers.has(layer.id))
      .map(layer => layer.id))
    // Always give the duplicate an explicit list. When the source relied on
    // the default "all eligible layers" behavior, this replaces a shared
    // clipping anchor with its board-local copy instead of rendering both.
    const sourceVisibleIds = source.visibleLayerIds === undefined
      ? originalLayers
        .filter(layer => layer.artboardId === undefined || layer.artboardId === source.id)
        .map(layer => layer.id)
      : source.visibleLayerIds
    const visibleLayerIds = [...new Set(sourceVisibleIds
      .map(remapLayerId)
      .filter(layerId => copiedLayerIds.has(layerId) || sharedIds.has(layerId)))]
    const duplicate: Artboard = {
      ...structuredClone(source),
      id: newId,
      name: `${source.name} copy`.slice(0, 120),
      x: Math.min(doc.width - source.width, source.x + 20),
      y: Math.min(doc.height - source.height, source.y + 20),
      visibleLayerIds,
    }
    doc.artboards = [...boards, duplicate]

    // Carry the editing selection into the duplicate's effective stack. A
    // selected direct/shared group member maps to its board-local copy; an
    // explicitly empty selection remains empty.
    const previousSelection = selectedLayerIdsForDocument(doc)
    const eligibleIds = new Set(layersForActiveArtboard(
      doc.layers, doc.artboards, newId,
    ).map(layer => layer.id))
    const selected = previousSelection
      .map(remapLayerId)
      .filter(layerId => eligibleIds.has(layerId))
    doc.selectedLayerIds = selected
    const remappedActive = doc.activeLayerId ? remapLayerId(doc.activeLayerId) : null
    doc.activeLayerId = selected.length === 0
      ? null
      : remappedActive && eligibleIds.has(remappedActive)
        ? remappedActive
        : selected[selected.length - 1]
    doc.activeArtboardId = newId
    invalidateFlat(doc)
    this.pushHistory('Duplicate Artboard', doc)
    this.emit()
    return duplicate
  }

  /**
   * Apply a layer-visibility choice. Explicit user choices also clear PDF
   * import metadata overrides; temporary solo visibility does not.
   */
  applyLayerVisibility(layer: Layer, visible: boolean, explicit = true): void {
    layer.visible = visible
    if (explicit && layer.pdfSource?.sourceFormat === 'pdf' && layer.pdfSource.defaultHidden === true) {
      layer.pdfSource = { ...layer.pdfSource, defaultHidden: false }
    }
  }

  layerCanvas(layerId: string): HTMLCanvasElement | null {
    const l = this.layerById(layerId)
    if (!l) return null
    if (l.kind === 'raster') return l.canvas
    if (l.kind === 'smart' || l.kind === 'text' || l.kind === 'shape') return prepareLayer(this.activeDoc!, l)
    return null
  }

  /** Document-space layer surface with masks, vector masks, Smart Filters and
   *  layer styles baked in. Used by vector-preserving PDF export for layers
   *  that cannot be emitted as native PDF paths. */
  preparedLayerCanvas(layerId: string): HTMLCanvasElement | null {
    const doc = this.activeDoc
    const l = this.layerById(layerId)
    return doc && l ? prepareLayer(doc, l) : null
  }

  /** Source surface matching Transform Warp's normalized 0..1 coordinate space.
   * Used by the Puppet Warp editor for a faithful preview without mutating the layer. */
  warpSourceCanvas(layerId: string): HTMLCanvasElement | null {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.kind === 'adjustment') return null
    if (layer.kind === 'raster' && layer.canvas) return cloneCanvas(layer.canvas)
    if (layer.kind === 'smart' && layer.source) return cloneCanvas(layer.source)
    const r = this.layerContentRect(layerId)
    if (!r || r.w < 1 || r.h < 1) return null
    const full = layer.kind === 'text' && layer.text
      ? renderTextCanvas(doc, layer.text)
      : layer.kind === 'shape' && layer.shape
        ? renderShapeCanvas(doc, layer.shape)
        : null
    if (!full) return null
    const out = createCanvas(Math.max(1, Math.ceil(r.w)), Math.max(1, Math.ceil(r.h)))
    ctx2d(out).drawImage(full, -r.x, -r.y)
    return out
  }

  /** layer pixels registered in DOC space (for sampling at doc coordinates):
   *  smart/text/shape render doc-space; a raster layer with an offset gets a
   *  doc-space COPY (non-destructive — the layer keeps its off-canvas pixels). */
  layerCanvasDocSpace(layerId: string): HTMLCanvasElement | null {
    const l = this.layerById(layerId)
    const doc = this.activeDoc
    if (!l || !doc) return null
    if (l.kind === 'raster') {
      if (!l.canvas) return null
      const ox = l.offsetX ?? 0, oy = l.offsetY ?? 0
      if (!ox && !oy && l.canvas.width === doc.width && l.canvas.height === doc.height) return l.canvas
      const c = createCanvas(doc.width, doc.height)
      ctx2d(c).drawImage(l.canvas, ox, oy)
      return c
    }
    return this.layerCanvas(layerId)
  }

  /** BAKE a raster layer's offset into doc-space pixels (offset → 0).
   *  Used before ops that assume canvas == doc space (Liquify, canvas rotate).
   *  Off-canvas pixels beyond the doc rect are dropped — call only when needed. */
  bakeRasterLayer(layerId: string, scope: LayerStackScope = 'view'): Layer | null {
    const l = this.layerById(layerId)
    const doc = this.activeDoc
    if (!l || !doc || l.kind !== 'raster' || !l.canvas) return l ?? null
    if (this.refuseLayerTargetScope('Bake Raster Layer', layerId, scope)) return null
    const ox = l.offsetX ?? 0, oy = l.offsetY ?? 0
    if (!ox && !oy) return l
    const c = createCanvas(doc.width, doc.height, {
      bitDepth: canvasDepthForDocument(doc.workingBitDepth),
      colorSpace: doc.workingColorSpace ?? 'srgb',
    })
    ctx2d(c).drawImage(l.canvas, ox, oy)
    if (l.hdrPixels) {
      const srcW = l.canvas.width, srcH = l.canvas.height
      const baked = new Float32Array(doc.width * doc.height * 4)
      for (let y = 0; y < srcH; y++) {
        const dy = y + Math.round(oy)
        if (dy < 0 || dy >= doc.height) continue
        for (let x = 0; x < srcW; x++) {
          const dx = x + Math.round(ox)
          if (dx < 0 || dx >= doc.width) continue
          const si = (y * srcW + x) * 4
          const di = (dy * doc.width + dx) * 4
          baked[di] = l.hdrPixels[si]
          baked[di + 1] = l.hdrPixels[si + 1]
          baked[di + 2] = l.hdrPixels[si + 2]
          baked[di + 3] = l.hdrPixels[si + 3]
        }
      }
      l.hdrPixels = baked
      l.hdrColorSpace = 'linear-srgb'
      l._hdrPreviewBefore = null
    }
    l.canvas = c
    l.offsetX = 0
    l.offsetY = 0
    l._v++
    invalidateFlat(doc)
    return l
  }

  // ================================================== document management
  newDocument(opts: {
    name?: string
    width: number
    height: number
    resolutionPpi?: number
    bitDepth?: 8 | 16 | 32
    colorSpace?: 'srgb' | 'display-p3'
    fill?: 'white' | 'transparent' | 'background' | string
  }): PsDocument {
    const { width, height } = opts
    const caps = canvasPixelCapabilities()
    const wantsHighDepth = (opts.bitDepth === 16 || opts.bitDepth === 32) && caps.float16Context && caps.float16ImageData
    const profile = setCanvasWorkingProfile({
      bitDepth: wantsHighDepth ? 16 : 8,
      colorSpace: opts.colorSpace === 'display-p3' && opts.bitDepth !== 32 && caps.displayP3 ? 'display-p3' : 'srgb',
    })
    const workingBitDepth: 8 | 16 | 32 = opts.bitDepth === 32 && wantsHighDepth ? 32 : profile.bitDepth
    const doc: PsDocument = {
      id: uid(), name: opts.name || `Untitled-${this.docs.length + 1}`,
      width, height,
      resolutionPpi: clamp(Number(opts.resolutionPpi) || 72, 1, 12000),
      workingBitDepth, sourceBitDepth: workingBitDepth, workingColorSpace: profile.colorSpace,
      layers: [], activeLayerId: null,
      selection: null, channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null, savedChannels: [],
      view: { zoom: 1, panX: 0, panY: 0, rotation: 0 },
      history: { states: [], index: -1 },
      dirty: false,
      previewFilter: null, previewAdjustment: null,
      _epoch: 1, guides: [], _stroke: null, _strokeLayerId: null, _strokeErase: false, _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
    }
    const bg = newLayer('raster', 'Background', width, height)
    if (opts.fill && opts.fill !== 'transparent') {
      const c = ctx2d(bg.canvas!)
      if (opts.fill === 'white') { c.fillStyle = '#ffffff'; c.fillRect(0, 0, width, height) }
      else if (opts.fill === 'background') { /* transparent — placeholder */ }
      else { c.fillStyle = opts.fill; c.fillRect(0, 0, width, height) }
    } else {
      bg.name = 'Layer 1'
    }
    if (workingBitDepth === 32 && bg.canvas) {
      bg.hdrPixels = hdrPixelsFromCanvas(bg.canvas)
      bg.hdrColorSpace = 'linear-srgb'
      bg.canvas = hdrFloat32ToPreviewCanvas(bg.hdrPixels, width, height, 'srgb')
    }
    doc.layers.push(bg)
    doc.activeLayerId = bg.id
    this.docs.push(doc)
    this._activeId = doc.id
    setCanvasWorkingProfile({ bitDepth: canvasDepthForDocument(doc.workingBitDepth), colorSpace: doc.workingColorSpace ?? 'srgb' })
    this.pushHistory('New Document', doc)
    this.maybeCreateAutomaticHistorySnapshot('new', doc)
    this.emit()
    return doc
  }

  addCanvasDocument(
    canvas: HTMLCanvasElement,
    name: string,
    meta: { sourceBitDepth?: number; workingBitDepth?: 8 | 16 | 32; workingColorSpace?: 'srgb' | 'display-p3'; resolutionPpi?: number; hdrPixels?: Float32Array; metadata?: ImageMetadata; pdfSource?: PdfSourceFile; psdImageResources?: string[]; psdGlobalLayerMaskData?: string; psdGlobalAdditionalInfo?: string[]; psdGlobalOpaqueTail?: string; psdSourceColorMode?: number; psdColorModeData?: string; psdExtraMergedChannels?: string[] } = {},
  ): PsDocument {
    const incoming = canvasProfile(canvas)
    const hasSourcePdfId = !!meta.pdfSource &&
      Object.prototype.hasOwnProperty.call(meta.pdfSource, 'sourcePdfId')
    const sourcePdfId = normalizePdfSourceId(meta.pdfSource?.sourcePdfId)
    const requestedDepth = meta.workingBitDepth ?? incoming.bitDepth
    const profile = setCanvasWorkingProfile({
      bitDepth: requestedDepth === 8 ? 8 : 16,
      colorSpace: requestedDepth === 32 ? 'srgb' : (meta.workingColorSpace ?? incoming.colorSpace),
    })
    const workingBitDepth: 8 | 16 | 32 =
      requestedDepth === 32 && profile.bitDepth === 16 ? 32 : profile.bitDepth
    const doc: PsDocument = {
      id: uid(), name,
      width: canvas.width, height: canvas.height,
      resolutionPpi: clamp(Number(meta.resolutionPpi) || 72, 1, 12000),
      workingBitDepth,
      sourceBitDepth: meta.sourceBitDepth ?? workingBitDepth,
      psdImageResources: meta.psdImageResources ? [...meta.psdImageResources] : undefined,
      psdGlobalLayerMaskData: meta.psdGlobalLayerMaskData,
      psdGlobalAdditionalInfo: meta.psdGlobalAdditionalInfo ? [...meta.psdGlobalAdditionalInfo] : undefined,
      psdGlobalOpaqueTail: meta.psdGlobalOpaqueTail,
      psdSourceColorMode: meta.psdSourceColorMode,
      psdColorModeData: meta.psdColorModeData,
      psdExtraMergedChannels: meta.psdExtraMergedChannels ? [...meta.psdExtraMergedChannels] : undefined,
      workingColorSpace: profile.colorSpace,
      metadata: meta.metadata ? structuredClone(meta.metadata) : undefined,
      pdfSource: meta.pdfSource,
      pdfSourceOwnership: meta.pdfSource ? {
        ...(sourcePdfId ? { sourcePdfId } : {}),
        ...(hasSourcePdfId && !sourcePdfId
          ? { sourcePdfIdMalformed: true as const }
          : {}),
        importedPages: [...meta.pdfSource.importedPages],
        ...(meta.pdfSource.annotationOverflowPages?.length
          ? { annotationOverflowPages: [...meta.pdfSource.annotationOverflowPages] }
          : {}),
        ...(meta.pdfSource.navigationIncomplete
          ? { navigationIncomplete: true as const }
          : {}),
      } : undefined,
      layers: [], activeLayerId: null,
      selection: null, channelView: 'rgb', channelTarget: 'composite', channelEditingTarget: null, savedChannels: [],
      view: { zoom: 1, panX: 0, panY: 0 },
      history: { states: [], index: -1 },
      dirty: false,
      previewFilter: null, previewAdjustment: null,
      _epoch: 1, guides: [], _stroke: null, _strokeLayerId: null, _strokeErase: false, _strokeOpacity: 1, _strokeBlendMode: 'normal', _strokeBbox: null, _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
    }
    const layer = newLayer('raster', name.replace(/\.[^.]+$/, ''), canvas.width, canvas.height)
    ctx2d(layer.canvas!).drawImage(canvas, 0, 0)
    if (workingBitDepth === 32) {
      layer.hdrPixels = meta.hdrPixels && meta.hdrPixels.length === canvas.width * canvas.height * 4
        ? new Float32Array(meta.hdrPixels)
        : hdrPixelsFromCanvas(canvas)
      layer.hdrColorSpace = 'linear-srgb'
      layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, canvas.width, canvas.height, 'srgb')
    }
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    this.docs.push(doc)
    this._activeId = doc.id
    setCanvasWorkingProfile({ bitDepth: canvasDepthForDocument(doc.workingBitDepth), colorSpace: doc.workingColorSpace ?? 'srgb' })
    this.pushHistory('Open', doc)
    this.maybeCreateAutomaticHistorySnapshot('open', doc)
    this.emit()
    return doc
  }

  closeDocument(id: string, force = false) {
    const idx = this.docs.findIndex(d => d.id === id)
    if (idx < 0) return
    const doc = this.docs[idx]
    if (!force && doc.dirty && typeof window !== 'undefined') {
      const ok = window.confirm(`Close “${doc.name}” without saving?\n\nAn autosave recovery snapshot may exist, but you should save important work explicitly.`)
      if (!ok) return
    }
    this.docs.splice(idx, 1)
    if (this._activeId === id) {
      this._activeId = this.docs[Math.min(idx, this.docs.length - 1)]?.id ?? null
      const next = this.activeDoc
      setCanvasWorkingProfile({ bitDepth: canvasDepthForDocument(next?.workingBitDepth), colorSpace: next?.workingColorSpace ?? 'srgb' })
    }
    this.emit()
  }

  setActiveDocument(id: string) {
    const doc = this.docs.find(d => d.id === id)
    if (!doc) return
    this._activeId = id
    setCanvasWorkingProfile({ bitDepth: canvasDepthForDocument(doc.workingBitDepth), colorSpace: doc.workingColorSpace ?? 'srgb' })
    this.emit()
  }

  /** Photoshop-style Image > Duplicate. Make a fully editable document with
   * independent pixel buffers and fresh identities, rather than flattening the
   * source into a single 8-bit raster. The new document starts its own History. */
  duplicateDocument(): PsDocument | null {
    const src = this.activeDoc
    if (!src) return null
    this.syncPendingHdrCanvasEdits(src)
    const duplicatedPdfSourceOwnership = pdfSourceOwnership(src)

    const layerIds = new Map<string, string>()
    const layers = src.layers.map(layer => {
      const copy = this.cloneLayerForDuplicate(layer)
      // Keep the source name when duplicating the entire document.
      copy.name = layer.name
      layerIds.set(layer.id, copy.id)
      return copy
    })
    const remapLayerId = (id: string | null) => id ? layerIds.get(id) ?? null : null

    const compIds = new Map<string, string>()
    const layerComps = src.layerComps?.map(comp => {
      const copy = structuredClone(comp)
      copy.id = uid()
      compIds.set(comp.id, copy.id)
      copy.layers = Object.fromEntries(
        Object.entries(comp.layers)
          .filter(([id]) => layerIds.has(id))
          .map(([id, state]) => [layerIds.get(id)!, state]),
      )
      return copy
    })
    // Artboards share the duplicated document's newly identified editable layers,
    // never dangling references to layers belonging to the source document.
    const artboardIds = new Map<string, string>()
    const artboards = src.artboards?.map(board => {
      const id = uid()
      artboardIds.set(board.id, id)
      return { ...board, id,
        visibleLayerIds: board.visibleLayerIds?.map(old => layerIds.get(old))
          .filter((layerId): layerId is string => !!layerId),
        rollover: board.rollover ? {
          normalCompId: board.rollover.normalCompId ? compIds.get(board.rollover.normalCompId) : undefined,
          hoverCompId: board.rollover.hoverCompId ? compIds.get(board.rollover.hoverCompId) : undefined,
          pressedCompId: board.rollover.pressedCompId ? compIds.get(board.rollover.pressedCompId) : undefined,
        } : undefined,
      }
    })
    // Layers assigned to an artboard must follow that artboard's new identity.
    // A genuinely stale source assignment remains visible as stale in the Pages
    // tree instead of being silently turned into a shared layer.
    for (const layer of layers) {
      if (layer.artboardId) layer.artboardId = artboardIds.get(layer.artboardId) ?? layer.artboardId
    }
    const frames = src.frames?.map(frame => ({
      ...structuredClone(frame),
      id: uid(),
      layers: Object.fromEntries(
        Object.entries(frame.layers)
          .filter(([id]) => layerIds.has(id))
          .map(([id, state]) => [layerIds.get(id)!, structuredClone(state)]),
      ),
    }))
    const duplicatedActiveLayerId = remapLayerId(src.activeLayerId)
    const duplicatedSelectedLayerIds = selectedLayerIdsForDocument(src)
      .map(id => layerIds.get(id)).filter((id): id is string => !!id)
    const resolvedDuplicatedActiveLayerId = duplicatedSelectedLayerIds.length === 0
      ? null
      : duplicatedActiveLayerId && duplicatedSelectedLayerIds.includes(duplicatedActiveLayerId)
        ? duplicatedActiveLayerId
        : duplicatedSelectedLayerIds[duplicatedSelectedLayerIds.length - 1]
    const doc: PsDocument = {
      id: uid(), name: `${src.name} copy`,
      width: src.width, height: src.height,
      resolutionPpi: src.resolutionPpi,
      workingBitDepth: src.workingBitDepth,
      sourceBitDepth: src.sourceBitDepth,
      workingColorSpace: src.workingColorSpace,
      psdImageResources: src.psdImageResources ? [...src.psdImageResources] : undefined,
      psdEditablePathResourceIds: src.psdEditablePathResourceIds ? [...src.psdEditablePathResourceIds] : undefined,
      psdGlobalOpaqueTail: src.psdGlobalOpaqueTail,
      psdGlobalLayerMaskData: src.psdGlobalLayerMaskData,
      psdGlobalAdditionalInfo: src.psdGlobalAdditionalInfo ? [...src.psdGlobalAdditionalInfo] : undefined,
      psdColorModeData: src.psdColorModeData,
      psdSourceColorMode: src.psdSourceColorMode,
      psdExtraMergedChannels: src.psdExtraMergedChannels ? [...src.psdExtraMergedChannels] : undefined,
      psdSectionMarkers: src.psdSectionMarkers ? structuredClone(src.psdSectionMarkers) : undefined,
      psdSectionLayerOrder: src.psdSectionLayerOrder?.map(id => layerIds.get(id) ?? id),
      metadata: src.metadata ? structuredClone(src.metadata) : undefined,
      pdfSource: src.pdfSource ? structuredClone(src.pdfSource) : undefined,
      pdfSourceOwnership: duplicatedPdfSourceOwnership
        ? {
            ...duplicatedPdfSourceOwnership,
            importedPages: [...duplicatedPdfSourceOwnership.importedPages],
            ...(duplicatedPdfSourceOwnership.annotationOverflowPages
              ? { annotationOverflowPages: [...duplicatedPdfSourceOwnership.annotationOverflowPages] }
              : {}),
            ...(duplicatedPdfSourceOwnership.navigationIncomplete
              ? { navigationIncomplete: true as const }
              : {}),
          }
        : undefined,
      pdfHandledAnnotations: src.pdfHandledAnnotations?.map(annotation => ({
        ...annotation,
        rect: [...annotation.rect],
        ...(annotation.canvasRect ? { canvasRect: [...annotation.canvasRect] } : {}),
      })),
      proof: src.proof ? structuredClone(src.proof) : undefined,
      layers,
      linkedDesignStyles: src.linkedDesignStyles?.map(t => structuredClone(t)),
      activeLayerId: resolvedDuplicatedActiveLayerId,
      selectedLayerIds: duplicatedSelectedLayerIds,
      selection: this.cloneHistorySelection(src.selection),
      channelView: src.channelView,
      channelTarget: src.channelTarget,
      channelEditingTarget: src.channelEditingTarget,
      savedChannels: this.cloneHistoryChannels(src.savedChannels).map(c => ({ ...c, id: uid() })),
      savedPaths: src.savedPaths?.map(path => ({ ...structuredClone(path), id: uid() })),
      guides: src.guides.map(guide => ({ ...guide, id: uid() })),
      colorSamplers: src.colorSamplers?.map(sampler => ({ ...sampler, id: uid() })),
      measurements: src.measurements?.map(measurement => ({ ...structuredClone(measurement), id: uid() })),
      frames,
      artboards,
      activeArtboardId: src.activeArtboardId ? artboardIds.get(src.activeArtboardId) ?? null : null,
      showArtboardOutlines: src.showArtboardOutlines !== false,
      webRegions: src.webRegions?.map(region => ({ ...region, id: uid() })),
      countMarkers: src.countMarkers?.map(marker => ({ ...marker, id: uid() })),
      layerComps,
      activeLayerCompId: src.activeLayerCompId ? compIds.get(src.activeLayerCompId) ?? null : null,
      lastLayerCompState: null,
      view: structuredClone(src.view),
      history: { states: [], index: -1 },
      historyBrushSourceIndex: 0,
      historyBrushSnapshotId: null,
      historySnapshots: [],
      historySnapshotAutoPolicy: src.historySnapshotAutoPolicy ?? 'inherit',
      dirty: false,
      previewFilter: null, previewAdjustment: null,
      _epoch: 1, _stroke: null, _strokeLayerId: null,
      _strokeErase: false, _strokeOpacity: 1, _strokeBlendMode: 'normal',
      _strokeBbox: null, _strokeBgColor: null, _strokeV: 0, _liveDrag: null,
    }
    this.docs.push(doc)
    this._activeId = doc.id
    setCanvasWorkingProfile({
      bitDepth: canvasDepthForDocument(doc.workingBitDepth),
      colorSpace: doc.workingColorSpace ?? 'srgb',
    })
    this.pushHistory('Duplicate Document', doc)
    this.maybeCreateAutomaticHistorySnapshot('new', doc)
    this.emit()
    return doc
  }

  // ================================================== history
  /** Estimated bytes pinned by one history state: canvas + source + mask
   *  pixel buffers (RGBA8-equivalent), plus the HDR Float32 store when present.
   *  Purely dimensional — no pixel readback, so pushing history stays cheap. */
  private estimatedStateBytes(st: HistoryState): number {
    const bpp = 4 // HTMLCanvasElement layers/masks are RGBA8
    let bytes = 0
    for (const layer of st.layers) {
      if (layer.canvas) bytes += layer.canvas.width * layer.canvas.height * bpp
      if (layer.source) bytes += layer.source.width * layer.source.height * bpp
      if (layer.mask) bytes += layer.mask.width * layer.mask.height * bpp
      if (layer.hdrPixels) bytes += layer.hdrPixels.byteLength
    }
    return bytes
  }

  private estimatedHistoryBytes(states: HistoryState[]): number {
    let total = 0
    for (const st of states) total += this.estimatedStateBytes(st)
    return total
  }

  pushHistory(label: string, doc: PsDocument = this.activeDoc!) {
    if (!doc) return
    this.syncPendingHdrCanvasEdits(doc)
    const h = doc.history
    // Reuse immutable pixel snapshots of unchanged layers, not their live canvases.
    // This keeps the 50-step History buffer usable on multi-layer documents.
    const st = this.captureState(doc, label, h.states[h.index])
    h.states = h.states.slice(0, h.index + 1)
    h.states.push(st)
    while (
      h.states.length > 1 &&
      (h.states.length > MAX_HISTORY || this.estimatedHistoryBytes(h.states) > MAX_HISTORY_BYTES)
    ) {
      h.states.shift()
      if (typeof doc.historyBrushSourceIndex === 'number') doc.historyBrushSourceIndex--
    }
    h.index = h.states.length - 1
    if (typeof doc.historyBrushSourceIndex === 'number') {
      doc.historyBrushSourceIndex = clamp(doc.historyBrushSourceIndex, 0, Math.max(0, h.states.length - 1))
    }
    if (!label.startsWith('Layer Comp:')) {
      doc.activeLayerCompId = null
      doc.lastLayerCompState = null
    }
    doc.dirty = true
  }

  /** History entries are immutable. Live layer canvases must never be retained
   * here: brush, fill, selection and mask tools edit their backing stores in-place.
   * Share pixels ONLY with another frozen history entry at the same version. */
  private cloneHistoryLayer(layer: Layer, previous?: Layer): Layer {
    const samePixels = !!previous && layer._v === previous._v &&
      layer.kind === previous.kind &&
      layer.canvas?.width === previous.canvas?.width &&
      layer.canvas?.height === previous.canvas?.height &&
      layer.source?.width === previous.source?.width &&
      layer.source?.height === previous.source?.height
    const sameMask = !!previous && layer._mv === previous._mv &&
      layer.mask?.width === previous.mask?.width &&
      layer.mask?.height === previous.mask?.height
    return {
      ...layer,
      canvas: samePixels ? previous!.canvas : (layer.canvas ? cloneCanvas(layer.canvas) : null),
      source: samePixels ? previous!.source : (layer.source ? cloneCanvas(layer.source) : null),
      hdrPixels: samePixels ? previous!.hdrPixels : (layer.hdrPixels ? new Float32Array(layer.hdrPixels) : layer.hdrPixels),
      _hdrPreviewBefore: null,
      mask: sameMask ? previous!.mask : (layer.mask ? cloneCanvas(layer.mask) : null),
      transform: layer.transform ? structuredClone(layer.transform) : null,
      smartFilters: layer.smartFilters.map(filter => structuredClone(filter)),
      vectorMask: layer.vectorMask ? structuredClone(layer.vectorMask) : layer.vectorMask,
      adjustment: layer.adjustment ? structuredClone(layer.adjustment) : null,
      text: layer.text ? structuredClone(layer.text) : null,
      shape: layer.shape ? structuredClone(layer.shape) : null,
      frame: layer.frame ? structuredClone(layer.frame) : layer.frame,
      linkedDesignStyles: layer.linkedDesignStyles ? { ...layer.linkedDesignStyles } : undefined,
      blendIf: layer.blendIf ? structuredClone(layer.blendIf) : null,
      fx: layer.fx ? structuredClone(layer.fx) : null,
      psdAdditionalInfo: layer.psdAdditionalInfo ? [...layer.psdAdditionalInfo] : layer.psdAdditionalInfo,
      psdBlendingRanges: layer.psdBlendingRanges,
      psdBlendKey: layer.psdBlendKey,
      psdTransparencyProtected: layer.psdTransparencyProtected,
      psdUnsupportedRealMask: layer.psdUnsupportedRealMask,
      psdPreservedMaskChannels: layer.psdPreservedMaskChannels
        ? structuredClone(layer.psdPreservedMaskChannels) : undefined,
      pdfSource: layer.pdfSource ? structuredClone(layer.pdfSource) : undefined,
      psdNativeOrigin: layer.psdNativeOrigin ? structuredClone(layer.psdNativeOrigin) : undefined,
      psdGroupPath: layer.psdGroupPath ? [...layer.psdGroupPath] : undefined,
    }
  }

  private cloneHistorySelection(selection: SelectionState | null, previous?: SelectionState | null): SelectionState | null {
    if (!selection) return null
    const sameMask = !!previous && selection._v === previous._v &&
      selection.mask.width === previous.mask.width && selection.mask.height === previous.mask.height
    return {
      ...selection,
      bounds: { ...selection.bounds },
      mask: sameMask ? previous!.mask : cloneCanvas(selection.mask),
      // Path2D objects are derived from the selection alpha, never persistent state.
      _paths: null,
      _pathsV: -1,
    }
  }

  private cloneHistoryChannels(channels: SavedChannel[], previous?: SavedChannel[]): SavedChannel[] {
    return channels.map(channel => {
      const old = previous?.find(item => item.id === channel.id)
      const sameMask = !!old && old._v === channel._v &&
        old.mask.width === channel.mask.width && old.mask.height === channel.mask.height
      return {
        ...channel,
        mask: sameMask ? old!.mask : cloneCanvas(channel.mask),
      }
    })
  }

  private captureState(doc: PsDocument, label: string, previous?: HistoryState) : HistoryState {
    const previousLayers = new Map(previous?.layers.map(layer => [layer.id, layer]) ?? [])
    return {
      label, time: Date.now(),
      layers: doc.layers.map(layer => this.cloneHistoryLayer(layer, previousLayers.get(layer.id))),
      activeLayerId: doc.activeLayerId,
      selectedLayerIds: doc.selectedLayerIds === undefined
        ? undefined
        : doc.selectedLayerIds === null
          ? null
          : [...doc.selectedLayerIds],
      selection: this.cloneHistorySelection(doc.selection, previous?.selection),
      view: { ...doc.view },
      width: doc.width, height: doc.height,
      resolutionPpi: doc.resolutionPpi ?? 72,
      channelView: doc.channelView,
      channelTarget: doc.channelTarget ?? 'composite',
      channelEditingTarget: doc.channelEditingTarget,
      savedChannels: this.cloneHistoryChannels(doc.savedChannels, previous?.savedChannels),
      savedPaths: (doc.savedPaths ?? []).map(path => structuredClone(path)),
      guides: (doc.guides ?? []).map(guide => ({ ...guide })),
      colorSamplers: doc.colorSamplers?.map(sampler => ({ ...sampler })),
      measurements: doc.measurements?.map(measurement => structuredClone(measurement)),
      frames: doc.frames?.map(frame => structuredClone(frame)),
      artboards: doc.artboards?.map(a => structuredClone(a)),
      countMarkers: doc.countMarkers?.map(m => ({ ...m })),
      webRegions: doc.webRegions?.map(r => ({ ...r })),
      pdfHandledAnnotations: (doc.pdfHandledAnnotations ?? []).map(annotation => ({
        ...annotation,
        rect: [...annotation.rect],
        ...(annotation.canvasRect ? { canvasRect: [...annotation.canvasRect] } : {}),
      })),
      pdfSourceOwnership: pdfSourceOwnership(doc),
      activeArtboardId: doc.activeArtboardId ?? null,
      showArtboardOutlines: doc.showArtboardOutlines !== false,
      linkedDesignStyles: doc.linkedDesignStyles?.map(t => structuredClone(t)),
    }
  }

  private restoreState(doc: PsDocument, st: HistoryState) {
    // Restore into separate live buffers. Undo/redo must not expose the frozen
    // snapshot's canvases to tools that draw into them in-place.
    doc.layers = st.layers.map(layer => this.cloneHistoryLayer(layer))
    doc.activeLayerId = st.activeLayerId
    const capturedSelection = st.selectedLayerIds === undefined
      ? (st.activeLayerId ? [st.activeLayerId] : [])
      : (st.selectedLayerIds ?? [])
    doc.selectedLayerIds = capturedSelection.filter(id => doc.layers.some(layer => layer.id === id))
    doc.selection = this.cloneHistorySelection(st.selection)
    doc.width = st.width; doc.height = st.height
    doc.resolutionPpi = Number.isFinite(st.resolutionPpi) ? Math.max(1, Number(st.resolutionPpi)) : 72
    doc.channelView = st.channelView
    doc.channelTarget = st.channelTarget ?? 'composite'
    doc.channelEditingTarget = st.channelEditingTarget
    doc.savedChannels = this.cloneHistoryChannels(st.savedChannels)
    doc.savedPaths = Array.isArray(st.savedPaths) ? st.savedPaths.map(path => structuredClone(path)) : []
    // Older serialized snapshots lack these optional properties; preserve their
    // current values rather than wiping document metadata on Undo.
    if (st.guides) doc.guides = st.guides.map(guide => ({ ...guide }))
    if ('colorSamplers' in st) doc.colorSamplers = st.colorSamplers?.map(sampler => ({ ...sampler }))
    if ('measurements' in st) doc.measurements = st.measurements?.map(measurement => structuredClone(measurement))
    if ('frames' in st) doc.frames = st.frames?.map(frame => structuredClone(frame))
    if ('artboards' in st) doc.artboards = st.artboards?.map(a => structuredClone(a))
    if ('countMarkers' in st) doc.countMarkers = st.countMarkers?.map(m => ({ ...m }))
    if ('webRegions' in st) doc.webRegions = st.webRegions?.map(r => ({ ...r }))
    if ('pdfHandledAnnotations' in st) {
      doc.pdfHandledAnnotations = (st.pdfHandledAnnotations ?? []).map(annotation => ({
        ...annotation,
        rect: [...annotation.rect],
        ...(annotation.canvasRect ? { canvasRect: [...annotation.canvasRect] } : {}),
      }))
    }
    if ('pdfSourceOwnership' in st) {
      doc.pdfSourceOwnership = st.pdfSourceOwnership
        ? {
            ...st.pdfSourceOwnership,
            importedPages: [...st.pdfSourceOwnership.importedPages],
            ...(st.pdfSourceOwnership.annotationOverflowPages
              ? { annotationOverflowPages: [...st.pdfSourceOwnership.annotationOverflowPages] }
              : {}),
            ...(st.pdfSourceOwnership.navigationIncomplete
              ? { navigationIncomplete: true as const }
              : {}),
          }
        : undefined
    }
    // The active artboard is view context captured with the History state. It
    // is restored when that board still exists, so duplicating a board and
    // undoing/redoing the operation returns to the same view.
    if ('activeArtboardId' in st) {
      const captured = st.activeArtboardId ?? null
      doc.activeArtboardId = captured && doc.artboards?.some(board => board.id === captured)
        ? captured
        : null
    } else if (doc.activeArtboardId && !doc.artboards?.some(board => board.id === doc.activeArtboardId)) {
      doc.activeArtboardId = null
    }
    const eligible = new Set(layersForActiveArtboard(
      doc.layers, doc.artboards ?? [], doc.activeArtboardId,
    ).map(layer => layer.id))
    const eligibleSelection = doc.selectedLayerIds.filter(id => eligible.has(id))
    if (doc.selectedLayerIds.length === 0) {
      // A captured empty selection is intentional, not a request to fall back
      // to the active layer.
      doc.activeLayerId = null
    } else if (!doc.activeLayerId || !eligibleSelection.includes(doc.activeLayerId)) {
      // A Pages selection may span branches. Keep that complete selection, but
      // keep the active editing target inside the restored branch.
      doc.activeLayerId = eligibleSelection[eligibleSelection.length - 1] ?? null
    }
    // Canvas viewport is view context captured with the History state; legacy
    // states lack it, so preserve the current view rather than wiping it.
    if ('view' in st && st.view) doc.view = { ...st.view }
    if ('showArtboardOutlines' in st) doc.showArtboardOutlines = st.showArtboardOutlines !== false
    if ('linkedDesignStyles' in st) doc.linkedDesignStyles = st.linkedDesignStyles?.map(t => structuredClone(t))
    doc._stroke = null; doc._strokeLayerId = null; doc._strokeBlendMode = 'normal'; doc._strokeBbox = null
    doc._strokeBgColor = null
    doc.previewFilter = null; doc.previewAdjustment = null
    doc._epoch++
    invalidateFlat(doc)
  }

  undo() {
    const doc = this.activeDoc
    if (!doc || doc.history.index <= 0) return
    doc.history.index--
    this.restoreState(doc, doc.history.states[doc.history.index])
    this.emit()
  }

  redo() {
    const doc = this.activeDoc
    const h = doc?.history
    if (!doc || !h || h.index >= h.states.length - 1) return
    h.index++
    this.restoreState(doc, h.states[h.index])
    this.emit()
  }

  jumpHistory(i: number) {
    const doc = this.activeDoc
    if (!doc) return
    const h = doc.history
    const idx = clamp(i, 0, h.states.length - 1)
    if (idx === h.index) return
    h.index = idx
    this.restoreState(doc, h.states[idx])
    this.emit()
  }

  setHistoryBrushSource(i: number) {
    const doc = this.activeDoc
    if (!doc?.history.states.length) return
    doc.historyBrushSourceIndex = clamp(Math.round(i), 0, doc.history.states.length - 1)
    this.emit()
  }

  getHistorySnapshotPreferences(): HistorySnapshotPreferences {
    return loadHistorySnapshotPreferences()
  }

  setHistorySnapshotPreferences(next: Partial<HistorySnapshotPreferences>): HistorySnapshotPreferences {
    const prefs = { ...loadHistorySnapshotPreferences(), ...next }
    if (typeof localStorage !== 'undefined') {
      try { localStorage.setItem(HISTORY_SNAPSHOT_PREFS_KEY, JSON.stringify(prefs)) } catch { /* noop */ }
    }
    this.emit()
    return prefs
  }

  private historySnapshotThumbnail(doc: PsDocument): string | undefined {
    try {
      const src = getFlatComposite(doc)
      const maxW = 96, maxH = 64
      const scale = Math.min(maxW / Math.max(1, src.width), maxH / Math.max(1, src.height), 1)
      const drawW = Math.max(1, Math.round(src.width * scale))
      const drawH = Math.max(1, Math.round(src.height * scale))
      const thumb = createCanvas(maxW, maxH, { bitDepth: 8, colorSpace: 'srgb' })
      const c = ctx2d(thumb)
      c.clearRect(0, 0, maxW, maxH)
      c.imageSmoothingQuality = 'high'
      c.drawImage(src, Math.round((maxW - drawW) / 2), Math.round((maxH - drawH) / 2), drawW, drawH)
      return thumb.toDataURL('image/webp', 0.78)
    } catch {
      return undefined
    }
  }

  createHistorySnapshot(
    name?: string,
    doc: PsDocument | null = this.activeDoc,
    opts: { markDirty?: boolean; note?: string } = {},
  ): HistorySnapshot | null {
    if (!doc) return null
    const snapshots = doc.historySnapshots ?? (doc.historySnapshots = [])
    const fallback = `Snapshot ${snapshots.length + 1}`
    const label = (name ?? fallback).trim().slice(0, 80) || fallback
    const note = typeof opts.note === 'string' ? opts.note.trim().slice(0, 2000) : ''
    const snap: HistorySnapshot = {
      id: uid(),
      name: label,
      note: note || undefined,
      time: Date.now(),
      state: this.captureState(doc, label),
      thumbnail: this.historySnapshotThumbnail(doc),
    }
    snapshots.push(snap)
    // Photoshop snapshots are durable within the document but should not grow
    // without bound in a browser session/project file.
    while (snapshots.length > 20) snapshots.shift()
    if (opts.markDirty !== false) doc.dirty = true
    this.emit()
    return snap
  }

  maybeCreateAutomaticHistorySnapshot(kind: 'new' | 'open', doc: PsDocument | null = this.activeDoc): HistorySnapshot | null {
    if (!doc || (doc.historySnapshots?.length ?? 0) > 0) return null
    const policy = doc.historySnapshotAutoPolicy ?? 'inherit'
    const prefs = loadHistorySnapshotPreferences()
    const globalEnabled = kind === 'new' ? prefs.autoNewDocument : prefs.autoOpenedDocument
    const enabled = policy === 'always' ? true : policy === 'never' ? false : globalEnabled
    if (!enabled) return null
    const wasDirty = doc.dirty
    const snap = this.createHistorySnapshot(kind === 'new' ? 'New Document' : doc.name, doc, { markDirty: false })
    doc.dirty = wasDirty
    return snap
  }

  setDocumentHistorySnapshotPolicy(policy: HistorySnapshotAutoPolicy) {
    const doc = this.activeDoc
    if (!doc || !['inherit', 'always', 'never'].includes(policy)) return
    if ((doc.historySnapshotAutoPolicy ?? 'inherit') === policy) return
    doc.historySnapshotAutoPolicy = policy
    doc.dirty = true
    if (policy === 'always' && !(doc.historySnapshots?.length ?? 0)) {
      this.createHistorySnapshot(doc.name || 'Current Document', doc, { markDirty: false })
    }
    this.emit()
  }

  renameHistorySnapshot(id: string, name: string) {
    const doc = this.activeDoc
    const snap = doc?.historySnapshots?.find(s => s.id === id)
    if (!doc || !snap) return
    const next = name.trim().slice(0, 80)
    if (!next || next === snap.name) return
    snap.name = next
    doc.dirty = true
    this.emit()
  }

  setHistorySnapshotNote(id: string, note: string) {
    const doc = this.activeDoc
    const snap = doc?.historySnapshots?.find(s => s.id === id)
    if (!doc || !snap) return
    const next = note.trim().slice(0, 2000)
    if ((snap.note ?? '') === next) return
    snap.note = next || undefined
    doc.dirty = true
    this.emit()
  }

  deleteHistorySnapshot(id: string) {
    const doc = this.activeDoc
    if (!doc?.historySnapshots) return
    const before = doc.historySnapshots.length
    doc.historySnapshots = doc.historySnapshots.filter(s => s.id !== id)
    if (doc.historySnapshots.length === before) return
    if (doc.historyBrushSnapshotId === id) doc.historyBrushSnapshotId = null
    doc.dirty = true
    this.emit()
  }

  applyHistorySnapshot(id: string) {
    const doc = this.activeDoc
    const snap = doc?.historySnapshots?.find(s => s.id === id)
    if (!doc || !snap) return
    this.restoreState(doc, snap.state)
    this.pushHistory(`Snapshot: ${snap.name}`, doc)
    this.emit()
  }

  setHistoryBrushSnapshot(id: string | null) {
    const doc = this.activeDoc
    if (!doc) return
    if (id && !doc.historySnapshots?.some(s => s.id === id)) return
    doc.historyBrushSnapshotId = id
    this.emit()
  }

  private captureLayerCompState(layer: Layer, options: LayerCompOptions): LayerCompLayerState {
    const state: LayerCompLayerState = {}
    if (options.visibility) state.visible = layer.visible
    if (options.position) {
      state.offsetX = layer.offsetX ?? 0
      state.offsetY = layer.offsetY ?? 0
      state.transform = layer.transform ? structuredClone(layer.transform) : null
    }
    if (options.appearance) {
      state.opacity = layer.opacity
      state.blendMode = layer.blendMode
      state.clipped = layer.clipped
      state.maskEnabled = layer.maskEnabled
      state.blendIf = layer.blendIf ? structuredClone(layer.blendIf) : null
      state.fx = layer.fx ? structuredClone(layer.fx) : null
    }
    return state
  }

  createLayerComp(
    name?: string,
    options: LayerCompOptions = { visibility: true, position: true, appearance: true },
    comment = '',
  ): LayerComp | null {
    const doc = this.activeDoc
    if (!doc) return null
    const comps = doc.layerComps ?? (doc.layerComps = [])
    const fallback = `Layer Comp ${comps.length + 1}`
    const now = Date.now()
    const comp: LayerComp = {
      id: uid(),
      name: (name ?? fallback).trim().slice(0, 80) || fallback,
      comment: comment.trim().slice(0, 240),
      createdAt: now,
      updatedAt: now,
      options: { ...options },
      layers: {},
    }
    for (const layer of doc.layers) comp.layers[layer.id] = this.captureLayerCompState(layer, comp.options)
    comps.push(comp)
    doc.activeLayerCompId = comp.id
    doc.dirty = true
    this.emit()
    return comp
  }

  updateLayerComp(id: string, options?: LayerCompOptions) {
    const doc = this.activeDoc
    const comp = doc?.layerComps?.find(c => c.id === id)
    if (!doc || !comp) return
    if (options) comp.options = { ...options }
    comp.layers = {}
    for (const layer of doc.layers) comp.layers[layer.id] = this.captureLayerCompState(layer, comp.options)
    comp.updatedAt = Date.now()
    doc.activeLayerCompId = comp.id
    doc.dirty = true
    this.emit()
  }

  renameLayerComp(id: string, name: string) {
    const doc = this.activeDoc
    const comp = doc?.layerComps?.find(c => c.id === id)
    if (!doc || !comp) return
    const next = name.trim().slice(0, 80)
    if (!next || next === comp.name) return
    comp.name = next
    comp.updatedAt = Date.now()
    doc.dirty = true
    this.emit()
  }

  duplicateLayerComp(id: string): LayerComp | null {
    const doc = this.activeDoc
    const comp = doc?.layerComps?.find(c => c.id === id)
    if (!doc || !comp) return null
    const copy: LayerComp = structuredClone(comp)
    copy.id = uid()
    copy.name = `${comp.name} copy`.slice(0, 80)
    copy.createdAt = copy.updatedAt = Date.now()
    ;(doc.layerComps ?? (doc.layerComps = [])).push(copy)
    doc.activeLayerCompId = copy.id
    doc.dirty = true
    this.emit()
    return copy
  }

  deleteLayerComp(id: string) {
    const doc = this.activeDoc
    if (!doc?.layerComps) return
    const before = doc.layerComps.length
    doc.layerComps = doc.layerComps.filter(c => c.id !== id)
    if (doc.layerComps.length === before) return
    if (doc.activeLayerCompId === id) doc.activeLayerCompId = null
    doc.dirty = true
    this.emit()
  }

  private applyLayerCompRecordedState(doc: PsDocument, comp: LayerComp) {
    for (const layer of doc.layers) {
      const state = comp.layers[layer.id]
      if (!state) continue
      if (comp.options.visibility && typeof state.visible === 'boolean') layer.visible = state.visible
      if (comp.options.position) {
        if (Number.isFinite(state.offsetX)) layer.offsetX = Number(state.offsetX)
        if (Number.isFinite(state.offsetY)) layer.offsetY = Number(state.offsetY)
        layer.transform = state.transform ? structuredClone(state.transform) : null
      }
      if (comp.options.appearance) {
        if (Number.isFinite(state.opacity)) layer.opacity = clamp(Number(state.opacity), 0, 100)
        if (state.blendMode) layer.blendMode = state.blendMode
        if (typeof state.clipped === 'boolean') layer.clipped = state.clipped
        if (typeof state.maskEnabled === 'boolean') layer.maskEnabled = state.maskEnabled
        layer.blendIf = state.blendIf ? structuredClone(state.blendIf) : null
        layer.fx = state.fx ? structuredClone(state.fx) : null
      }
      layer._v++
    }
    doc.activeLayerCompId = comp.id
    invalidateFlat(doc)
  }

  applyLayerComp(id: string) {
    const doc = this.activeDoc
    const comp = doc?.layerComps?.find(c => c.id === id)
    if (!doc || !comp) return
    // Preserve the non-comp state once, then let users cycle through comps
    // without losing Photoshop's "Last Document State" return point.
    if (!doc.lastLayerCompState) doc.lastLayerCompState = this.captureState(doc, 'Last Document State')
    this.applyLayerCompRecordedState(doc, comp)
    this.pushHistory(`Layer Comp: ${comp.name}`)
    this.emit()
  }

  /** Render one layer in isolation to a detached document-size canvas.
   * Uses the normal compositor so masks, vector masks, opacity, Blend-If and
   * Layer FX match the document renderer. The live document is restored exactly. */
  renderIsolatedLayer(id: string): HTMLCanvasElement | null {
    const doc = this.activeDoc
    const target = doc?.layers.find(layer => layer.id === id)
    if (!doc || !target || target.kind === 'adjustment') return null
    const saved = this.captureState(doc, 'Layer Export Restore')
    const savedActiveCompId = doc.activeLayerCompId ?? null
    const savedLastState = doc.lastLayerCompState ?? null
    const savedDirty = doc.dirty
    try {
      for (const layer of doc.layers) {
        layer.visible = layer.id === id
        if (layer.id === id) layer.clipped = false
        layer._v++
      }
      invalidateFlat(doc)
      return cloneCanvas(compositeDocument(doc))
    } finally {
      this.restoreState(doc, saved)
      doc.activeLayerCompId = savedActiveCompId
      doc.lastLayerCompState = savedLastState
      doc.dirty = savedDirty
    }
  }

  /** Render one Layer Comp to a detached canvas without changing the visible
   * document, History stack, dirty flag, active comp, or Last Document State. */
  renderLayerComp(id: string): HTMLCanvasElement | null {
    const doc = this.activeDoc
    const comp = doc?.layerComps?.find(c => c.id === id)
    if (!doc || !comp) return null
    const saved = this.captureState(doc, 'Layer Comp Export Restore')
    const savedActiveCompId = doc.activeLayerCompId ?? null
    const savedLastState = doc.lastLayerCompState ?? null
    const savedDirty = doc.dirty
    try {
      this.applyLayerCompRecordedState(doc, comp)
      return cloneCanvas(compositeDocument(doc))
    } finally {
      this.restoreState(doc, saved)
      doc.activeLayerCompId = savedActiveCompId
      doc.lastLayerCompState = savedLastState
      doc.dirty = savedDirty
    }
  }

  cycleLayerComp(dir: -1 | 1) {
    const doc = this.activeDoc
    const comps = doc?.layerComps ?? []
    if (!doc || !comps.length) return
    const current = comps.findIndex(c => c.id === doc.activeLayerCompId)
    const next = current < 0
      ? (dir > 0 ? 0 : comps.length - 1)
      : (current + dir + comps.length) % comps.length
    this.applyLayerComp(comps[next].id)
  }

  restoreLastLayerCompState() {
    const doc = this.activeDoc
    const state = doc?.lastLayerCompState
    if (!doc || !state) return
    this.restoreState(doc, state)
    doc.activeLayerCompId = null
    this.pushHistory('Restore Last Document State')
    this.emit()
  }

  /**
   * Read-only pixels that would be used by Rasterize Layer. Painting tools can
   * inspect them before deciding to rasterize. Masks and layer styles are not
   * baked twice because this matches rasterizeLayer's source path.
   */
  rasterizationPreviewCanvas(layerId: string): HTMLCanvasElement | null {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked || layer.kind === 'adjustment') return null
    if (layer.kind === 'raster') return layer.canvas
    return prepareLayer(doc, layerContentForRasterization(layer)) ?? createCanvas(doc.width, doc.height)
  }

  // ================================================== COW mutation helpers
  /** Call BEFORE mutating a layer's pixels — clones canvas so history stays intact. */
  mutateLayerPixels(layerId: string, scope: LayerStackScope = 'view'): Layer | null {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked) return null
    if (this.refuseLayerTargetScope('Edit Layer Pixels', layerId, scope)) return null
    if (layer.kind === 'adjustment') { this.ui?.toast('Adjustment layers have no pixels — rasterize first', 'error'); return null }
    if (layer.kind !== 'raster') this.rasterizeLayer(layer.id)
    const l = this.layerById(layerId)!
    this.mergeHdrCanvasEdits(l)
    if (l.canvas) l.canvas = cloneCanvas(l.canvas)
    if (l.hdrPixels && l.canvas) {
      l.hdrPixels = new Float32Array(l.hdrPixels)
      l._hdrPreviewBefore = canvasFloatSnapshot(l.canvas)
    }
    l._v++
    invalidateFlat(doc)
    return l
  }

  mutateLayerMask(layerId: string, scope: LayerStackScope = 'view'): Layer | null {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked) return null
    if (this.refuseLayerTargetScope('Edit Layer Mask', layerId, scope)) return null
    if (!layer.mask) return null
    layer.mask = cloneCanvas(layer.mask)
    layer._mv++
    invalidateFlat(doc)
    return layer
  }

  mutateSelection(): SelectionState | null {
    const doc = this.activeDoc
    if (!doc || !doc.selection) return null
    doc.selection = { ...doc.selection, mask: cloneCanvas(doc.selection.mask), _v: doc.selection._v + 1, _paths: null, _pathsV: -1 }
    return doc.selection
  }

  // ================================================== layers
  addRasterLayer(name?: string, opts?: { canvas?: HTMLCanvasElement; hdrPixels?: Float32Array }): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const layer = newLayer('raster', name || this.nextLayerName(), doc.width, doc.height)
    this.assignLayerToActiveArtboard(layer, doc)
    if (opts?.canvas) ctx2d(layer.canvas!).drawImage(opts.canvas, 0, 0)
    if (doc.workingBitDepth === 32 && layer.canvas) {
      layer.hdrPixels = opts?.hdrPixels && opts.hdrPixels.length === layer.canvas.width * layer.canvas.height * 4
        ? new Float32Array(opts.hdrPixels)
        : hdrPixelsFromCanvas(layer.canvas)
      layer.hdrColorSpace = 'linear-srgb'
      layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, layer.canvas.width, layer.canvas.height, 'srgb')
    }
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    this.pushHistory('New Layer')
    this.recordStep({ op: 'addLayer', args: { name: layer.name }, label: 'Add Layer' })
    this.emit()
    return layer
  }

  addLayerFromCanvas(canvas: HTMLCanvasElement, name?: string, opts?: { center?: boolean; hdrPixels?: Float32Array; aboveActive?: boolean; aboveLayerId?: string; historyLabel?: string }): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const centeredNativeSize = opts?.center !== false &&
      (canvas.width !== doc.width || canvas.height !== doc.height)
    // The centered branch replaces its backing canvas immediately. Avoid
    // allocating a huge throwaway document-sized canvas first.
    const layer = newLayer('raster', name || this.nextLayerName(),
      centeredNativeSize ? 1 : doc.width, centeredNativeSize ? 1 : doc.height)
    this.assignLayerToActiveArtboard(layer, doc)
    if (centeredNativeSize) {
      // keep the pixels at native size, registered in the doc CENTER — nothing
      // is cropped and the layer can be moved/transformed losslessly afterwards
      const placed = createCanvas(canvas.width, canvas.height, {
        bitDepth: canvasDepthForDocument(doc.workingBitDepth),
        colorSpace: doc.workingColorSpace ?? 'srgb',
      })
      ctx2d(placed).drawImage(canvas, 0, 0)
      layer.canvas = placed
      layer.offsetX = Math.round((doc.width - canvas.width) / 2)
      layer.offsetY = Math.round((doc.height - canvas.height) / 2)
    } else {
      ctx2d(layer.canvas!).drawImage(canvas, 0, 0)
    }
    if (doc.workingBitDepth === 32 && layer.canvas) {
      const expected = layer.canvas.width * layer.canvas.height * 4
      layer.hdrPixels = opts?.hdrPixels?.length === expected
        ? new Float32Array(opts.hdrPixels) : hdrPixelsFromCanvas(layer.canvas)
      layer.hdrColorSpace = 'linear-srgb'
      layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, layer.canvas.width, layer.canvas.height, 'srgb')
      layer._hdrPreviewBefore = null
    }
    const referenceLayerId = opts?.aboveLayerId ?? (opts?.aboveActive ? doc.activeLayerId : null)
    const referenceIndex = referenceLayerId ? doc.layers.findIndex(item => item.id === referenceLayerId) : -1
    if (referenceIndex >= 0) doc.layers.splice(referenceIndex + 1, 0, layer)
    else doc.layers.push(layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    invalidateFlat(doc)
    this.pushHistory(opts?.historyLabel ?? 'Place Layer', doc)
    this.emit()
    return layer
  }

  /** Photoshop-style "Layer via Copy" for AI-detected object boxes: lifts the
   *  doc-space region out of the FLATTENED composite (so an object spanning
   *  several layers comes out whole) into a new raster layer. The layer keeps
   *  native pixel size and is registered at the region origin via offsets —
   *  no resampling, fully movable/transformable afterwards, and the original
   *  pixels below stay untouched (non-destructive copy, like Ctrl+J). */
  addObjectLayer(rect: { x: number; y: number; w: number; h: number }, name?: string): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    // clamp to doc space (ints; boxes arrive as fractions × doc size)
    const x = Math.round(clamp(rect.x, 0, doc.width - 1))
    const y = Math.round(clamp(rect.y, 0, doc.height - 1))
    const w = Math.round(clamp(rect.w, 1, doc.width - x))
    const h = Math.round(clamp(rect.h, 1, doc.height - y))
    if (w < 1 || h < 1) return null
    // In HDR, the SDR display composite is not an authoritative pixel
    // source. Copy an actual scene-linear composite or reject complex stacks
    // that cannot be composited without discarding HDR highlights.
    let hdrRegion: Float32Array | null = null
    let region: HTMLCanvasElement
    if (doc.workingBitDepth === 32) {
      const scene = this.simpleHdrComposite(doc, doc.layers)
      if (!scene) {
        this.ui?.toast('Layer via Object Selection needs a simple HDR raster stack; complex effects cannot be copied without precision loss', 'info')
        return null
      }
      hdrRegion = cropHdrPixels(scene, doc.width, doc.height, w, h, x, y)
      region = hdrFloat32ToPreviewCanvas(hdrRegion, w, h, 'srgb')
    } else {
      const flat = getFlatComposite(doc)
      region = createCanvas(w, h, canvasProfile(flat))
      ctx2d(region).drawImage(flat, -x, -y)
    }
    const label = (name || 'Object').trim().slice(0, 32) || 'Object'
    const layerName = label.charAt(0).toUpperCase() + label.slice(1)
    // A detected object is stored at native pixel size, not document size.
    // Avoid allocating and immediately discarding a full-document canvas.
    const layer = newLayer('raster', layerName, w, h)
    this.assignLayerToActiveArtboard(layer, doc)
    layer.canvas = region
    if (hdrRegion) {
      layer.hdrPixels = hdrRegion
      layer.hdrColorSpace = 'linear-srgb'
      layer._hdrPreviewBefore = null
    }
    layer.offsetX = x
    layer.offsetY = y
    layer.origin = 'detect'
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    invalidateFlat(doc)
    this.pushHistory(`Layer from “${layerName}”`, doc)
    this.emit()
    return layer
  }

  placeSmartLayer(canvas: HTMLCanvasElement, name?: string, opts?: { transform?: TransformSpec; mask?: HTMLCanvasElement; frame?: { layerId: string; geometry: NonNullable<Layer['frame']> } }): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const targetFrame = opts?.frame
      ? doc.layers.find(item => item.id === opts.frame!.layerId)
      : null
    if (opts?.frame && (!targetFrame?.frame || !this.layerEligibleForScope(doc, targetFrame.id, 'view'))) {
      this.ui?.toast('The target frame is unavailable in the active artboard.', 'info')
      return null
    }
    const layer = newLayer('smart', name || this.nextLayerName(), doc.width, doc.height)
    this.assignLayerToActiveArtboard(layer, doc)
    layer.source = canvas
    layer.transform = opts?.transform ? structuredClone(opts.transform) : { x: doc.width / 2, y: doc.height / 2, scale: Math.min(1, Math.min(doc.width / canvas.width, doc.height / canvas.height)), rotation: 0 }
    layer.mask = opts?.mask ?? null
    layer.maskEnabled = true
    layer.canvas = null
    doc.layers.push(layer)
    if (opts?.frame) {
      const frameLayer = doc.layers.find(item => item.id === opts.frame!.layerId)
      if (frameLayer?.frame) {
        const previousContentId = frameLayer.frame.contentLayerId
        if (previousContentId && previousContentId !== layer.id) doc.layers = doc.layers.filter(item => item.id !== previousContentId)
        frameLayer.frame = { ...structuredClone(opts.frame.geometry), contentLayerId: layer.id }
        frameLayer.visible = false
        frameLayer._v++
      }
    }
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    this.pushHistory('Place Smart Object')
    this.emit()
    return layer
  }

  addAdjustmentLayer(type: AdjustmentType, params?: Record<string, any>): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const layer = newLayer('adjustment', `${typeLabel(type)} 1`, doc.width, doc.height)
    this.assignLayerToActiveArtboard(layer, doc)
    layer.canvas = null
    layer.adjustment = { type, params: params ?? structuredClone(imageOps.ADJUSTMENTS[type]?.defaults ?? {}) }
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    this.pushHistory('New Adjustment Layer')
    this.recordStep({ op: 'addAdjustmentLayer', args: { type, params: layer.adjustment.params }, label: 'Add Adjustment' })
    this.emit()
    return layer
  }

  addTextLayer(spec: Partial<TextSpec>): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const layer = newLayer('text', spec.content?.split('\n')[0]?.slice(0, 24) || 'Type Layer', doc.width, doc.height)
    this.assignLayerToActiveArtboard(layer, doc)
    layer.text = {
      content: 'Type here', fontFamily: 'Georgia, serif', fontSize: 48, color: '#ffffff',
      bold: false, italic: false, underline: false, strikethrough: false,
      align: 'left', lineHeight: 1.2, tracking: 0,
      x: 40, y: 40, ...spec,
    }
    layer.canvas = null
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    this.pushHistory('New Text Layer')
    this.emit()
    return layer
  }

  addShapeLayer(spec: Partial<ShapeSpec>): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const layer = newLayer('shape', 'Shape Layer', doc.width, doc.height)
    this.assignLayerToActiveArtboard(layer, doc)
    layer.shape = {
      shape: 'rect', x: 0, y: 0, w: 100, h: 100, radius: 12,
      fill: '#e8a33d', fillOpacity: 100, stroke: null, strokeWidth: 4, strokeOpacity: 100,
      lineCap: 'round', dash: 'solid', arrowStart: false, arrowEnd: false,
      sides: 5, starInset: 45, ...spec,
    }
    layer.canvas = null
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    this.pushHistory('New Shape Layer')
    this.emit()
    return layer
  }

  private cloneLayerForDuplicate(src: Layer): Layer {
    return {
      ...src,
      id: uid(),
      name: `${src.name} copy`,
      visible: src.frame ? true : src.visible,
      frame: src.frame ? { ...structuredClone(src.frame), contentLayerId: undefined } : src.frame,
      canvas: src.canvas ? cloneCanvas(src.canvas) : null,
      hdrPixels: src.hdrPixels ? new Float32Array(src.hdrPixels) : src.hdrPixels,
      _hdrPreviewBefore: src._hdrPreviewBefore ? new Float32Array(src._hdrPreviewBefore) : src._hdrPreviewBefore,
      source: src.source ? cloneCanvas(src.source) : null,
      transform: src.transform ? structuredClone(src.transform) : null,
      smartFilters: src.smartFilters.map(filter => ({ ...structuredClone(filter), id: uid() })),
      mask: src.mask ? cloneCanvas(src.mask) : null,
      vectorMask: src.vectorMask ? structuredClone(src.vectorMask) : src.vectorMask,
      adjustment: src.adjustment ? structuredClone(src.adjustment) : null,
      text: src.text ? structuredClone(src.text) : null,
      shape: src.shape ? structuredClone(src.shape) : null,
      blendIf: src.blendIf ? structuredClone(src.blendIf) : null,
      fx: src.fx ? structuredClone(src.fx) : null,
      psdAdditionalInfo: src.psdAdditionalInfo ? [...src.psdAdditionalInfo] : src.psdAdditionalInfo,
      psdBlendingRanges: src.psdBlendingRanges,
      psdBlendKey: src.psdBlendKey,
      psdTransparencyProtected: src.psdTransparencyProtected,
      psdUnsupportedRealMask: src.psdUnsupportedRealMask,
      psdPreservedMaskChannels: src.psdPreservedMaskChannels
        ? structuredClone(src.psdPreservedMaskChannels) : undefined,
      psdNativeOrigin: src.psdNativeOrigin ? structuredClone(src.psdNativeOrigin) : undefined,
      psdGroupPath: src.psdGroupPath ? [...src.psdGroupPath] : undefined,
      pdfSource: src.pdfSource ? structuredClone(src.pdfSource) : undefined,
      _v: src._v + 1,
      _mv: src._mv + 1,
    }
  }

  /** Intersection of a selection with the raster backing store, in document
   * pixel coordinates. Avoid allocating the entire document for small copies. */
  private selectedPixelRegion(doc: PsDocument, layer: Layer): { x: number; y: number; w: number; h: number } | null {
    if (!doc.selection || doc.selection.bounds.w <= 0 || doc.selection.bounds.h <= 0) return null
    const b = doc.selection.bounds
    const ox = Math.round(layer.kind === 'raster' ? (layer.offsetX ?? 0) : 0)
    const oy = Math.round(layer.kind === 'raster' ? (layer.offsetY ?? 0) : 0)
    const layerW = layer.kind === 'raster' ? layer.canvas?.width ?? 0 : doc.width
    const layerH = layer.kind === 'raster' ? layer.canvas?.height ?? 0 : doc.height
    const x = Math.max(0, Math.floor(b.x), ox)
    const y = Math.max(0, Math.floor(b.y), oy)
    const x1 = Math.min(doc.width, Math.ceil(b.x + b.w), ox + layerW)
    const y1 = Math.min(doc.height, Math.ceil(b.y + b.h), oy + layerH)
    return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null
  }

  private selectionRegionAlpha(mask: HTMLCanvasElement, region: { x: number; y: number; w: number; h: number }): Uint8ClampedArray {
    const data = ctx2d(mask).getImageData(region.x, region.y, region.w, region.h).data
    const alpha = new Uint8ClampedArray(region.w * region.h)
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]
    return alpha
  }

  /** Photoshop's Layer via Copy / Cut lifts only the selected pixels from
   * the ACTIVE layer, retaining feathered mask edges and the source placement.
   * HDR layers are split directly in scene-linear Float32 precision. */
  layerViaSelection(mode: 'copy' | 'cut', scope: LayerStackScope = 'view'): Layer | null {
    const doc = this.activeDoc
    const source = this.activeLayer
    if (!doc?.selection || !source || source.kind === 'adjustment') return null
    if (this.refuseLayerTargetScope('Layer via Copy/Cut', source.id, scope)) return null
    if (mode === 'cut' && (source.locked || source.kind !== 'raster')) {
      this.ui?.toast('Layer via Cut requires an unlocked raster layer', 'error')
      return null
    }
    const region = this.selectedPixelRegion(doc, source)
    if (!region) { this.ui?.toast('No selected pixels overlap the active layer', 'info'); return null }
    this.syncPendingHdrCanvasEdits(doc)
    const selected = this.selectionRegionAlpha(doc.selection.mask, region)
    if (!selected.some(a => a > 0)) return null
    const layerMaskAlpha = source.maskEnabled && source.mask &&
      source.mask.width === doc.width && source.mask.height === doc.height
      ? this.selectionRegionAlpha(source.mask, region) : undefined

    let output: HTMLCanvasElement
    let hdrPixels: Float32Array | null = null
    let remainder: Float32Array | null = null
    if (source.kind === 'raster' && source.canvas && source.hdrPixels) {
      const result = splitHdrSelectionPixels(source.hdrPixels, source.canvas.width, source.canvas.height,
        Math.round(source.offsetX ?? 0), Math.round(source.offsetY ?? 0),
        region, selected, mode === 'cut', layerMaskAlpha)
      if (!result.hasPixels) return null
      hdrPixels = result.pixels
      remainder = result.remaining
      output = hdrFloat32ToPreviewCanvas(hdrPixels, region.w, region.h, 'srgb')
    } else {
      const src = this.layerCanvasDocSpace(source.id)
      if (!src) return null
      output = createCanvas(region.w, region.h, canvasProfile(src))
      const ctx = ctx2d(output)
      ctx.drawImage(src, -region.x, -region.y)
      ctx.save()
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(doc.selection.mask, -region.x, -region.y)
      // prepareLayer() already applied masks to Smart Objects, text and shapes.
      if (layerMaskAlpha && source.kind === 'raster') ctx.drawImage(source.mask!, -region.x, -region.y)
      ctx.restore()
      const data = getImageData(output).data
      if (!data.some((v, i) => i % 4 === 3 && v > 0)) return null
    }

    if (mode === 'cut') {
      const live = this.mutateLayerPixels(source.id, scope)
      if (!live?.canvas) return null
      if (remainder) {
        live.hdrPixels = remainder
        live.canvas = hdrFloat32ToPreviewCanvas(remainder, live.canvas.width, live.canvas.height, 'srgb')
        live._hdrPreviewBefore = null
      } else {
        const ctx = ctx2d(live.canvas)
        ctx.save()
        ctx.globalCompositeOperation = 'destination-out'
        ctx.drawImage(doc.selection.mask, -Math.round(live.offsetX ?? 0), -Math.round(live.offsetY ?? 0))
        ctx.restore()
      }
    }

    const lifted = newLayer('raster', `${source.name} via ${mode === 'cut' ? 'Cut' : 'Copy'}`, doc.width, doc.height)
    this.assignLayerToActiveArtboard(lifted, doc)
    lifted.canvas = output
    lifted.offsetX = region.x
    lifted.offsetY = region.y
    lifted.clipped = false
    if (hdrPixels) {
      lifted.hdrPixels = hdrPixels
      lifted.hdrColorSpace = 'linear-srgb'
      lifted._hdrPreviewBefore = null
    }
    const index = doc.layers.findIndex(layer => layer.id === source.id)
    doc.layers.splice(index + 1, 0, lifted)
    doc.activeLayerId = lifted.id
    doc.selectedLayerIds = [lifted.id]
    invalidateFlat(doc)
    this.pushHistory(mode === 'cut' ? 'Layer via Cut' : 'Layer via Copy', doc)
    this.emit()
    return lifted
  }

  /** The Photoshop Ctrl+J behavior: selected pixels become a new raster layer,
   * while no selection duplicates the whole editable layer. */
  duplicateLayerOrSelection(opts: LayerStackMutationOptions = {}): Layer | null {
    if (this.refuseLayerStackMutation('Duplicate Layer', opts.scope ?? 'view')) return null
    if (this.activeDoc?.selection) {
      const source = this.activeLayer
      if (!source || this.refuseLayerTargetScope('Duplicate Layer', source.id, opts.scope ?? 'view')) return null
      return this.layerViaSelection('copy', opts.scope ?? 'view')
    }
    return this.duplicateSelectedLayers(opts)[0] ?? null
  }

  duplicateLayer(id?: string, opts: LayerStackMutationOptions = {}): Layer | null {
    const doc = this.activeDoc
    const scope = opts.scope ?? 'view'
    const src = id ? this.layerById(id) : this.activeLayer
    if (!doc || !src || this.refuseLayerStackMutation('Duplicate Layer', scope)) return null
    if (this.refuseLayerTargetScope('Duplicate Layer', src.id, scope)) return null
    const copy = this.cloneLayerForDuplicate(src)
    const idx = doc.layers.findIndex(l => l.id === src.id)
    doc.layers.splice(idx + 1, 0, copy)
    doc.activeLayerId = copy.id
    doc.selectedLayerIds = [copy.id]
    invalidateFlat(doc)
    this.pushHistory('Duplicate Layer')
    this.emit()
    return copy
  }

  /** Photoshop-style Layer > Duplicate Layer… destination workflow.
   * Preserves editable pixels, masks, vector masks, Smart Object source and
   * transforms, smart filters, Blend-If and Layer FX rather than flattening. */
  duplicateLayerToDocument(layerId: string, targetDocumentId: string, name?: string): Layer | null {
    const sourceDoc = this.activeDoc
    const source = sourceDoc?.layers.find(layer => layer.id === layerId)
    const target = this.docs.find(doc => doc.id === targetDocumentId)
    if (!sourceDoc || !source || !target) return null
    if (target.id === sourceDoc.id) return this.duplicateLayer(layerId)

    const copy = this.cloneLayerForDuplicate(source)
    const cleanName = name?.trim()
    if (cleanName) copy.name = cleanName.slice(0, 255)
    // A clipped layer cannot retain clipping semantics if its base was not
    // duplicated with it. Export the layer as independent editable artwork.
    copy.clipped = false
    // Artboard identities belong to the source document. Retaining one here
    // would either create a stale assignment or accidentally attach the copy
    // to an unrelated destination board with the same id.
    copy.artboardId = undefined
    target.layers.push(copy)
    target.activeLayerId = copy.id
    target.selectedLayerIds = [copy.id]
    invalidateFlat(target)
    this.pushHistory(`Duplicate “${source.name}” Into Document`, target)
    target.dirty = true
    this.emit()
    return copy
  }

  /** Apply a layer-property change to the current layer selection as one undo step. */
  setSelectedLayerProps(
    patch: Partial<Layer>,
    label = 'Layer Properties',
    opts: { history?: boolean; scope?: LayerStackScope } = {},
  ): void {
    const doc = this.activeDoc
    if (!doc) return
    const scope = opts.scope ?? 'view'
    if (scope !== 'global' && ('artboardId' in patch || 'clipped' in patch)) {
      this.ui?.toast(
        'Layer assignment and clipping can only be changed from the global Layers panel.',
        'info',
      )
      return
    }
    const ids = new Set(this.selectedLayerIdsForScope(doc, scope))
    const targets = doc.layers.filter(layer => ids.has(layer.id) && !layer.locked
      && (typeof patch.visible === 'boolean'
        || Object.entries(patch).some(([key, value]) => (layer as any)[key] !== value)))
    if (!targets.length) return
    for (const layer of targets) {
      Object.assign(layer, patch)
      if ('visible' in patch && typeof patch.visible === 'boolean') {
        this.applyLayerVisibility(layer, patch.visible)
      }
      layer._v++
      if (layer.kind === 'adjustment' && patch.adjustment) layer._v++
      if (this.timelineActive && doc.frames?.length) {
        const frame = doc.frames[this.activeFrameIndex]
        if (frame) {
          const rec = frame.layers[layer.id] ?? {}
          if ('visible' in patch) rec.visible = patch.visible
          if ('opacity' in patch) rec.opacity = patch.opacity
          frame.layers[layer.id] = rec
        }
      }
    }
    invalidateFlat(doc)
    if (opts.history !== false) this.pushHistory(targets.length > 1 ? label : 'Layer Properties', doc)
    this.emit()
  }

  /** Duplicate every selected layer together, preserving their relative stack order. */
  duplicateSelectedLayers(opts: LayerStackMutationOptions = {}): Layer[] {
    const doc = this.activeDoc
    const scope = opts.scope ?? 'view'
    if (!doc || this.refuseLayerStackMutation('Duplicate Layer', scope)) return []
    const selected = this.selectedLayerIdsForScope(doc, scope)
    const selectedSet = new Set(selected)
    const sources = doc.layers.filter(layer => selectedSet.has(layer.id))
    if (!sources.length) return []
    const copies = new Map<string, Layer>()
    const next: Layer[] = []
    for (const layer of doc.layers) {
      next.push(layer)
      if (selectedSet.has(layer.id)) {
        const copy = this.cloneLayerForDuplicate(layer)
        next.push(copy)
        copies.set(layer.id, copy)
      }
    }
    doc.layers = next
    const orderedCopies = selected.map(id => copies.get(id)).filter((layer): layer is Layer => !!layer)
    doc.selectedLayerIds = orderedCopies.map(layer => layer.id)
    const primaryCopy = copies.get(doc.activeLayerId ?? '') ?? orderedCopies[orderedCopies.length - 1]
    doc.activeLayerId = primaryCopy?.id ?? null
    invalidateFlat(doc)
    this.pushHistory(orderedCopies.length > 1 ? 'Duplicate Layers' : 'Duplicate Layer', doc)
    this.emit()
    return orderedCopies
  }

  /** Remove the selected layer set in one operation, keeping a nearby survivor active. */
  deleteSelectedLayers(opts: LayerStackMutationOptions = {}): void {
    const doc = this.activeDoc
    const scope = opts.scope ?? 'view'
    if (!doc || this.refuseLayerStackMutation('Delete Layer', scope)) return
    const selected = new Set(this.selectedLayerIdsForScope(doc, scope))
    if (!selected.size) return
    const primaryIndex = doc.layers.findIndex(layer => layer.id === doc.activeLayerId)
    const removedBefore = doc.layers.slice(0, Math.max(0, primaryIndex)).filter(layer => selected.has(layer.id)).length
    const removed = doc.layers.filter(layer => selected.has(layer.id))
    const survivors = doc.layers.filter(layer => !selected.has(layer.id))
    if (survivors.length === doc.layers.length) return
    rememberDeletedPdfAnnotations(doc, removed, survivors)
    const nextIndex = Math.max(0, Math.min(survivors.length - 1, primaryIndex - removedBefore))
    const nextActive = survivors[nextIndex] ?? null
    doc.layers = survivors
    doc.activeLayerId = nextActive?.id ?? null
    doc.selectedLayerIds = nextActive ? [nextActive.id] : []
    invalidateFlat(doc)
    this.pushHistory(selected.size > 1 ? 'Delete Layers' : 'Delete Layer', doc)
    this.emit()
  }

  /** Rasterize all selected editable layers with a single undo entry. */
  rasterizeSelectedLayers(scope: LayerStackScope = 'view'): void {
    const doc = this.activeDoc
    if (!doc) return
    const ids = this.selectedLayerIdsForScope(doc, scope)
    const targets = doc.layers.filter(layer => ids.includes(layer.id)
      && !layer.locked && layer.kind !== 'raster' && layer.kind !== 'adjustment')
    if (!targets.length) {
      if (doc.layers.some(layer => ids.includes(layer.id) && layer.kind === 'adjustment'))
        this.ui?.toast('Adjustment layers cannot be rasterized independently; use Merge Visible or Flatten explicitly', 'info')
      return
    }
    for (const layer of targets) this.rasterizeLayer(layer.id, {
      history: false,
      emit: false,
      scope,
    })
    invalidateFlat(doc)
    this.pushHistory(targets.length > 1 ? 'Rasterize Layers' : 'Rasterize Layer', doc)
    this.emit()
  }

  /** Toggle clipping independently on every selected layer that can be clipped. */
  toggleSelectedClipping(opts: LayerStackMutationOptions = {}): void {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('Clipping masks', opts.scope ?? 'view')) return
    const ids = this.selectedLayerIdsForScope(doc, opts.scope ?? 'view')
    const targets = doc.layers.filter((layer, index) => ids.includes(layer.id) && index > 0 && !layer.locked)
    if (!targets.length) return
    const overrides = new Map(targets.map(layer => [layer.id, !layer.clipped]))
    if (!clippingRelationshipsAreValid(doc.layers, doc.artboards ?? [], overrides)) {
      if (opts.scope === 'global') {
        this.ui?.toast('This clipping mask will be excluded from artboards that do not include its base', 'info')
      } else {
        this.ui?.toast('Clipping masks require an included base layer in the same artboard', 'info')
        return
      }
    }
    for (const layer of targets) {
      layer.clipped = !layer.clipped
      layer._v++
    }
    invalidateFlat(doc)
    this.pushHistory(targets.length > 1 ? 'Toggle Clipping Masks' : 'Toggle Clipping Mask', doc)
    this.emit()
  }

  /** Move the selected stack block together without changing its internal order. */
  moveSelectedLayersBy(delta: number, opts: LayerStackMutationOptions = {}): void {
    const doc = this.activeDoc
    if (this.refuseLayerStackMutation('Layer ordering', opts.scope ?? 'view')) return
    const steps = doc ? Math.max(-doc.layers.length, Math.min(doc.layers.length, Math.trunc(delta))) : 0
    if (!doc || !steps) return
    const selected = new Set(selectedLayerIdsForDocument(doc))
    if (!selected.size) return
    const layers = [...doc.layers]
    const direction = Math.sign(steps)
    for (let step = 0; step < Math.abs(steps); step++) {
      if (direction > 0) {
        for (let i = layers.length - 2; i >= 0; i--) {
          if (selected.has(layers[i].id) && !selected.has(layers[i + 1].id))
            [layers[i], layers[i + 1]] = [layers[i + 1], layers[i]]
        }
      } else {
        for (let i = 1; i < layers.length; i++) {
          if (selected.has(layers[i].id) && !selected.has(layers[i - 1].id))
            [layers[i], layers[i - 1]] = [layers[i - 1], layers[i]]
        }
      }
    }
    if (layers.every((layer, index) => layer === doc.layers[index])) return
    doc.layers = layers
    invalidateFlat(doc)
    this.pushHistory('Reorder Layers', doc)
    this.emit()
  }

  reorderSelectedLayersAt(targetId: string, opts: LayerStackMutationOptions = {}): void {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('Layer ordering', opts.scope ?? 'view')) return
    const selected = new Set(selectedLayerIdsForDocument(doc))
    const targetIndex = doc.layers.findIndex(layer => layer.id === targetId)
    if (!selected.size || targetIndex < 0 || selected.has(targetId)) return
    const moving = doc.layers.filter(layer => selected.has(layer.id))
    const remaining = doc.layers.filter(layer => !selected.has(layer.id))
    const targetInRemaining = remaining.findIndex(layer => layer.id === targetId)
    if (targetInRemaining < 0) return
    remaining.splice(targetInRemaining, 0, ...moving)
    if (remaining.every((layer, index) => layer === doc.layers[index])) return
    doc.layers = remaining
    invalidateFlat(doc)
    this.pushHistory('Reorder Layers')
    this.emit()
  }

  reorderSelectedLayers(edge: 'front' | 'back', opts: LayerStackMutationOptions = {}): void {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('Layer ordering', opts.scope ?? 'view')) return
    const selected = new Set(selectedLayerIdsForDocument(doc))
    if (!selected.size) return
    const moving = doc.layers.filter(layer => selected.has(layer.id))
    const remaining = doc.layers.filter(layer => !selected.has(layer.id))
    if (!moving.length || !remaining.length) return
    doc.layers = edge === 'front' ? [...remaining, ...moving] : [...moving, ...remaining]
    invalidateFlat(doc)
    this.pushHistory('Reorder Layers', doc)
    this.emit()
  }

  deleteLayer(id?: string, opts: LayerStackMutationOptions = {}) {
    const doc = this.activeDoc
    const scope = opts.scope ?? 'view'
    const layer = id ? this.layerById(id) : this.activeLayer
    if (!doc || !layer || this.refuseLayerStackMutation('Delete Layer', scope)) return
    if (this.refuseLayerTargetScope('Delete Layer', layer.id, scope)) return
    const removedAt = doc.layers.findIndex(l => l.id === layer.id)
    if (removedAt < 0) return
    doc.layers.splice(removedAt, 1)
    // Drop the deleted layer from any group's children so no dangling refs remain
    for (const g of doc.layers) {
      if (g.kind === 'group' && g.children) g.children = g.children.filter(id => id !== layer.id)
    }
    rememberDeletedPdfAnnotations(doc, [layer], doc.layers)
    // Choose the neighbor at the original stack position, not a lookup for
    // the already deleted ID (which always returned -1 and selected the top).
    if (doc.activeLayerId === layer.id) {
      doc.activeLayerId = doc.layers[Math.min(removedAt, doc.layers.length - 1)]?.id ?? null
    }
    const liveIds = new Set(doc.layers.map(l => l.id))
    doc.selectedLayerIds = (doc.selectedLayerIds ?? []).filter(id => liveIds.has(id))
    if (doc.activeLayerId && !doc.selectedLayerIds.includes(doc.activeLayerId)) {
      doc.selectedLayerIds = [doc.activeLayerId]
    }
    invalidateFlat(doc)
    this.pushHistory('Delete Layer', doc)
    this.emit()
  }

  moveLayerBy(id: string, delta: number, opts: LayerStackMutationOptions = {}) {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('Layer ordering', opts.scope ?? 'view')) return
    const idx = doc.layers.findIndex(l => l.id === id)
    if (idx < 0) return
    const to = clamp(idx + Math.trunc(delta), 0, doc.layers.length - 1)
    if (idx === to) return
    const [l] = doc.layers.splice(idx, 1)
    doc.layers.splice(to, 0, l)
    // The flat-composite cache key omits layer IDs. Identical properties on
    // adjacent layers could otherwise reuse a composite with the OLD z-order.
    invalidateFlat(doc)
    this.pushHistory('Reorder Layer')
    this.emit()
  }

  reorderLayer(id: string, toIndex: number, opts: LayerStackMutationOptions = {}) {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('Layer ordering', opts.scope ?? 'view')) return
    const idx = doc.layers.findIndex(l => l.id === id)
    if (idx < 0 || !Number.isFinite(toIndex)) return
    const to = clamp(Math.round(toIndex), 0, doc.layers.length - 1)
    if (to === idx) return
    const [l] = doc.layers.splice(idx, 1)
    doc.layers.splice(to, 0, l)
    invalidateFlat(doc)
    this.pushHistory('Reorder Layer')
    this.emit()
  }

  /** Id of the group that directly contains `id`, or null when `id` is a top-level layer. */
  private layerParentGroupId(doc: PsDocument, id: string): string | null {
    for (const layer of doc.layers) {
      if (layer.kind === 'group' && layer.children?.includes(id)) return layer.id
    }
    return null
  }

  /** True when `ancestorId`'s subtree (group children, recursive) contains `descendantId`. */
  private isAncestorOf(doc: PsDocument, ancestorId: string, descendantId: string): boolean {
    const ancestor = this.layerById(ancestorId)
    if (!ancestor || !ancestor.children) return false
    for (const cid of ancestor.children) {
      if (cid === descendantId) return true
      const child = this.layerById(cid)
      if (child?.kind === 'group' && this.isAncestorOf(doc, cid, descendantId)) return true
    }
    return false
  }

  /** Create a new group layer above the active layer (Photoshop convention) as one History step. */
  createGroup(name?: string, opts: LayerStackMutationOptions = {}): Layer | null {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('New Group', opts.scope ?? 'view')) return null
    const group = newLayer('group', name || this.nextLayerName(), doc.width, doc.height)
    const activeIdx = doc.activeLayerId ? doc.layers.findIndex(l => l.id === doc.activeLayerId) : -1
    const insertAt = activeIdx >= 0 ? clamp(activeIdx + 1, 0, doc.layers.length) : doc.layers.length
    doc.layers.splice(insertAt, 0, group)
    doc.activeLayerId = group.id
    doc.selectedLayerIds = [group.id]
    invalidateFlat(doc)
    this.pushHistory('New Group', doc)
    this.emit()
    return group
  }

  /** Move top-level layers into a group as one History step. `layerIds` keeps their
   *  relative stacking order inside the group. Layers already nested or locked are
   *  skipped/refused, and a group can never be nested inside itself or a descendant. */
  moveLayersIntoGroup(groupId: string, layerIds: string[], opts: LayerStackMutationOptions = {}): boolean {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('Move Layers into Group', opts.scope ?? 'view')) return false
    const group = this.layerById(groupId)
    if (!group || group.kind !== 'group') { this.ui?.toast('Target is not a group layer', 'info'); return false }
    if (group.locked) { this.ui?.toast('Cannot move layers into a locked group', 'info'); return false }
    const already = new Set(group.children ?? [])
    const target: string[] = []
    for (const id of layerIds) {
      if (id === groupId || already.has(id)) continue
      const layer = doc.layers.find(l => l.id === id)
      if (!layer) continue
      if (layer.locked) { this.ui?.toast('Cannot move a locked layer into a group', 'info'); return false }
      if (this.refuseLayerTargetScope('Move Layers into Group', id, opts.scope ?? 'view')) return false
      if (this.isAncestorOf(doc, id, groupId)) { this.ui?.toast('Cannot nest a group inside itself', 'info'); return false }
      target.push(id)
    }
    if (!target.length) return false
    group.children = [...(group.children ?? []), ...target]
    invalidateFlat(doc)
    this.pushHistory('Move Layers into Group', doc)
    this.emit()
    return true
  }

  /** Move direct children out of a group back to the top level as one History step.
   *  They keep their current stack index and simply start rendering at top level. */
  moveLayersOutOfGroup(groupId: string, layerIds: string[], opts: LayerStackMutationOptions = {}): boolean {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('Move Layers out of Group', opts.scope ?? 'view')) return false
    const group = this.layerById(groupId)
    if (!group || group.kind !== 'group') { this.ui?.toast('Target is not a group layer', 'info'); return false }
    if (group.locked) { this.ui?.toast('Cannot move layers out of a locked group', 'info'); return false }
    const toMove = layerIds.filter(id => (group.children ?? []).includes(id))
    if (!toMove.length) return false
    group.children = (group.children ?? []).filter(id => !toMove.includes(id))
    invalidateFlat(doc)
    this.pushHistory('Move Layers out of Group', doc)
    this.emit()
    return true
  }

  /** Lock or unlock all selected layers as one Photoshop-style History step.
   * Unlike selectedLayers(), this includes currently locked layers so the
   * Unlock command can actually unlock them. */
  canSetSelectedLayersLocked(locked: boolean, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    if (!doc) return false
    const ids = this.selectedLayerIdsForScope(doc, scope)
    const selected = new Set(ids)
    return doc.layers.some(layer => selected.has(layer.id) && layer.locked !== locked)
  }

  setSelectedLayersLocked(locked: boolean, scope: LayerStackScope = 'view'): void {
    const doc = this.activeDoc
    if (!doc || !this.canSetSelectedLayersLocked(locked, scope)) return
    const ids = this.selectedLayerIdsForScope(doc, scope)
    const selected = new Set(ids)
    for (const layer of doc.layers) if (selected.has(layer.id)) layer.locked = locked
    this.pushHistory(locked ? 'Lock Layers' : 'Unlock Layers', doc)
    this.emit()
  }

  setLayerProps(
    id: string,
    patch: Partial<Layer>,
    opts?: { history?: boolean; label?: string; silent?: boolean; scope?: LayerStackScope },
  ) {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer) return
    const scope = opts?.scope ?? 'view'
    if (this.refuseLayerTargetScope('Layer property change', id, scope)) return
    // Stack membership is structural. It cannot be changed through a
    // view-scoped content/property command, even when the target layer itself
    // is visible in the active artboard.
    if (scope !== 'global' && ('artboardId' in patch || 'clipped' in patch)) {
      this.ui?.toast(
        'Layer assignment and clipping can only be changed from the global Layers panel.',
        'info',
      )
      return
    }
    Object.assign(layer, patch)
    // An imported PDF hides its recovered structure behind the page image. Once
    // the user shows or hides one of those layers themselves, the choice is
    // theirs and a structure export must keep it.
    if ('visible' in patch && typeof patch.visible === 'boolean') {
      this.applyLayerVisibility(layer, patch.visible)
    }
    // keep the active animation frame in sync (Task 9-c) — defensive, no-op
    // when the document has no frame animation
    if (this.timelineActive && doc.frames?.length) {
      const fr = doc.frames[this.activeFrameIndex]
      if (fr) {
        const rec = fr.layers[id] ?? {}
        if ('visible' in patch) rec.visible = patch.visible
        if ('opacity' in patch) rec.opacity = patch.opacity
        if ('x' in patch) rec.x = patch.x as number | undefined
        if ('y' in patch) rec.y = patch.y as number | undefined
        if (patch.offsetX !== undefined) rec.x = patch.offsetX
        if (patch.offsetY !== undefined) rec.y = patch.offsetY
        if (patch.transform) { rec.x = patch.transform.x; rec.y = patch.transform.y }
        if (patch.text) { rec.x = patch.text.x; rec.y = patch.text.y }
        if (patch.shape) { rec.x = patch.shape.x; rec.y = patch.shape.y }
        fr.layers[id] = rec
      }
    }
    layer._v++
    if (layer.kind === 'adjustment' && patch.adjustment) layer._v++
    invalidateFlat(doc)
    if (opts?.history !== false) this.pushHistory(opts?.label || 'Layer Properties')
    if (!opts?.silent) this.emit()
  }

  setLayerAdjustment(
    id: string,
    type: AdjustmentType,
    params: Record<string, any>,
    scope: LayerStackScope = 'view',
  ) {
    const layer = this.layerById(id)
    const doc = this.activeDoc
    if (!layer || !doc || layer.locked || layer.kind !== 'adjustment' || !imageOps.ADJUSTMENTS[type]) return
    if (this.refuseLayerTargetScope('Adjustment Properties', id, scope)) return
    // Slider/dialog reopen without changes must not dirty the document.
    if (layer.adjustment?.type === type &&
        JSON.stringify(layer.adjustment.params) === JSON.stringify(params)) return
    // Clone nested curve/LUT settings: caller-side mutations must never alter
    // the committed adjustment outside of History.
    const parameters = structuredClone(params)
    layer.adjustment = { type, params: parameters }
    layer._v++
    invalidateFlat(doc)
    this.pushHistory(`${typeLabel(type)} (edited)`, doc)
    this.recordStep({ op: 'setAdjustmentParams', args: { id, type, params: structuredClone(parameters) }, label: 'Edit Adjustment' })
    this.emit()
  }

  rasterizeLayer(
    id?: string,
    opts: { history?: boolean; emit?: boolean; scope?: LayerStackScope } = {},
  ) {
    const doc = this.activeDoc
    const layer = id ? this.layerById(id) : this.activeLayer
    if (!doc || !layer || layer.kind === 'raster') return
    const scope = opts.scope ?? 'view'
    if (this.refuseLayerTargetScope('Rasterize Layer', layer.id, scope)) return
    if (layer.locked) { this.ui?.toast('Unlock the layer before rasterizing', 'info'); return }
    if (layer.kind === 'adjustment') {
      // A standalone adjustment has no independent pixels: the old fallback
      // copied the *entire* document composite onto a new top layer while
      // retaining the underlying layers, effectively double-compositing it.
      // Require an explicit Flatten/Merge instead of silently changing scope.
      this.ui?.toast('Adjustment layers cannot be rasterized independently; use Merge Visible or Flatten explicitly', 'info')
      return
    } else {
      // Rasterize editable content/Smart Filters, but preserve the existing
      // editable layer mask, vector mask and layer style ONCE. Rendering the
      // fully decorated layer here would bake those effects and apply again.
      const prepared = prepareLayer(doc, layerContentForRasterization(layer))
      layer.canvas = prepared ? cloneCanvas(prepared) : createCanvas(doc.width, doc.height)
      layer.kind = 'raster'
      layer.offsetX = 0 // prepared is doc-space
      layer.offsetY = 0
      layer.source = null; layer.transform = null; layer.smartFilters = []
      layer.text = null; layer.shape = null
      if (doc.workingBitDepth === 32) {
        layer.hdrPixels = hdrPixelsFromCanvas(layer.canvas)
        layer.hdrColorSpace = 'linear-srgb'
        layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, layer.canvas.width, layer.canvas.height, 'srgb')
        layer._hdrPreviewBefore = null
      } else {
        layer.hdrPixels = null
        layer._hdrPreviewBefore = null
      }
      layer._v++
    }
    invalidateFlat(doc)
    if (opts.history !== false) this.pushHistory('Rasterize Layer')
    if (opts.emit !== false) this.emit()
  }

  /** True Float32 scene-linear compositing is available for normal raster
   * layers with simple pixel masks. Unsupported vector/fx/blend/adjustment
   * paths must never silently use an 8-bit preview in 32-bit documents. */
  private simpleHdrComposite(doc: PsDocument, layers: Layer[]): Float32Array | null {
    const visible = layers.filter(l => l.visible)
    const safe = visible.every(l =>
      l.kind === 'raster' && !!l.canvas &&
      l.blendMode === 'normal' && !l.clipped && !l.blendIf && !l.fx &&
      !(l.vectorMask && l.vectorMask.enabled !== false) &&
      Number.isInteger(l.offsetX ?? 0) && Number.isInteger(l.offsetY ?? 0) &&
      (!l.maskEnabled || !l.mask || (l.mask.width === doc.width && l.mask.height === doc.height)))
    if (!safe) return null
    this.syncPendingHdrCanvasEdits(doc)
    const inputs: HdrCompositeLayer[] = visible.map(l => ({
      pixels: l.hdrPixels ?? hdrPixelsFromCanvas(l.canvas!),
      width: l.canvas!.width,
      height: l.canvas!.height,
      offsetX: l.offsetX ?? 0,
      offsetY: l.offsetY ?? 0,
      opacity: l.opacity / 100,
      mask: l.maskEnabled && l.mask ? getMaskAlpha(l.mask) : undefined,
    }))
    return compositeHdrRasters(doc.width, doc.height, inputs)
  }

  /** Safe, scene-linear export surface. Refuse complex 32-bit documents that
   * would require rasterizing Photoshop features through an SDR canvas. */
  hdrCompositeForPsd(): Float32Array | null {
    const doc = this.activeDoc
    return doc && doc.workingBitDepth === 32 ? this.simpleHdrComposite(doc, doc.layers) : null
  }

  /** Photoshop Merge Down: source-over composition must BAKE both opacities
   * and layer masks exactly once. Never duplicate the lower layer's mask or
   * properties on the already-composited output. */
  mergeDown(id?: string, opts: LayerStackMutationOptions = {}) {
    const doc = this.activeDoc
    const upper = id ? this.layerById(id) : this.activeLayer
    if (!doc || !upper || this.refuseLayerStackMutation('Merge Down', opts.scope ?? 'view')) return
    const idx = doc.layers.findIndex(l => l.id === upper.id)
    if (idx <= 0) { this.ui?.toast('No layer below to merge into', 'error'); return }
    const lower = doc.layers[idx - 1]
    if (lower.artboardId !== upper.artboardId) {
      this.ui?.toast('Merge Down requires both layers to have the same artboard assignment', 'info')
      return
    }
    const inclusionByBoard = new Map<string, boolean>()
    for (const board of doc.artboards ?? []) {
      const lowerIncluded = artboardIncludesLayer(lower, board)
      const upperIncluded = artboardIncludesLayer(upper, board)
      inclusionByBoard.set(board.id, lowerIncluded && upperIncluded)
      if (lowerIncluded !== upperIncluded) {
        this.ui?.toast('Merge Down requires both layers to have the same artboard inclusion', 'info')
        return
      }
    }
    if (lower.locked || upper.locked) {
      this.ui?.toast('Unlock both layers before merging', 'info')
      return
    }
    if (lower.kind === 'adjustment' || upper.kind === 'adjustment') {
      this.ui?.toast('Merge Down on an adjustment layer is not yet supported; layers were left intact', 'info')
      return
    }
    // A clipped stack could otherwise unexpectedly change its anchor and
    // appearance. Respect layer order rather than flattening the whole file.
    if (lower.clipped || upper.clipped || doc.layers[idx + 1]?.clipped ||
        lower.blendMode !== 'normal' || upper.blendMode !== 'normal' ||
        lower.blendIf || upper.blendIf) {
      this.ui?.toast('Merge Down requires un-clipped layers with Normal blend mode', 'info')
      return
    }
    const hdr = doc.workingBitDepth === 32 || !!lower.hdrPixels || !!upper.hdrPixels
    let pixels: Float32Array | null = null
    if (hdr) {
      pixels = this.simpleHdrComposite(doc, [lower, upper])
      if (!pixels) {
        this.ui?.toast('Cannot merge complex 32-bit HDR layers without losing precision', 'info')
        return
      }
    }
    const merged = newLayer('raster', lower.name, doc.width, doc.height)
    if (lower.artboardId !== undefined) merged.artboardId = lower.artboardId
    merged.visible = lower.visible || upper.visible
    if (pixels) {
      merged.hdrPixels = pixels
      merged.hdrColorSpace = 'linear-srgb'
      merged.canvas = hdrFloat32ToPreviewCanvas(pixels, doc.width, doc.height, 'srgb')
      merged._hdrPreviewBefore = null
    } else {
      const ctx = ctx2d(merged.canvas!)
      if (lower.visible) {
        const c = prepareLayer(doc, lower)
        if (c) {
          ctx.globalAlpha = lower.opacity / 100
          ctx.drawImage(c, 0, 0)
        }
      }
      if (upper.visible) {
        const c = prepareLayer(doc, upper)
        if (c) {
          ctx.globalAlpha = upper.opacity / 100
          ctx.drawImage(c, 0, 0)
        }
      }
      ctx.globalAlpha = 1
    }
    // Keep explicit artboard inclusion lists valid when either source layer
    // is replaced by the merged result. If both sources were excluded, the
    // merged pixels must stay excluded too.
    for (const board of doc.artboards ?? []) {
      if (!board.visibleLayerIds) continue
      const included = inclusionByBoard.get(board.id) ?? false
      board.visibleLayerIds = [...new Set(board.visibleLayerIds.flatMap(id => {
        if (id !== lower.id && id !== upper.id) return [id]
        return included ? [merged.id] : []
      }))]
    }
    // Raster is a precomposited, default-opacity layer: no re-applied mask
    // or opacity. The original layers remain available through Undo.
    rememberDeletedPdfAnnotations(
      doc,
      [lower, upper],
      doc.layers.filter(layer => layer.id !== lower.id && layer.id !== upper.id),
    )
    doc.layers.splice(idx - 1, 2, merged)
    doc.activeLayerId = merged.id
    doc.selectedLayerIds = [merged.id]
    invalidateFlat(doc)
    this.pushHistory('Merge Down', doc)
    this.emit()
  }

  /** Flattening / merging 32-bit pixel layers must never silently replace the
   * authoritative Float32 buffers with clamped preview RGBA. */
  private visibleCompositeForMerge(doc: PsDocument): { canvas: HTMLCanvasElement; hdr: Float32Array | null } | null {
    const visible = doc.layers.filter(l => l.visible)
    const needsFloat = doc.workingBitDepth === 32 ||
      visible.some(l => l.kind === 'raster' && !!l.hdrPixels)
    if (!needsFloat) {
      return { canvas: compositeDocument(doc, undefined, { layers: doc.layers }), hdr: null }
    }
    const hdr = this.simpleHdrComposite(doc, visible)
    if (!hdr) {
      this.ui?.toast('Cannot flatten complex 32-bit HDR layers without losing precision', 'info')
      return null
    }
    return { canvas: hdrFloat32ToPreviewCanvas(hdr, doc.width, doc.height, 'srgb'), hdr }
  }

  flatten(opts: LayerStackMutationOptions = {}) {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('Flatten Image', opts.scope ?? 'view')) return
    const result = this.visibleCompositeForMerge(doc)
    if (!result) return
    const layer = newLayer('raster', 'Background', doc.width, doc.height)
    layer.canvas = result.canvas
    if (result.hdr) {
      layer.hdrPixels = result.hdr
      layer.hdrColorSpace = 'linear-srgb'
      layer._hdrPreviewBefore = null
    }
    // The flattened result replaces every source layer. Recovered PDF objects
    // must remain handled so the retained source bytes cannot carry them back
    // into the next export.
    rememberDeletedPdfAnnotations(doc, [...doc.layers], [])
    doc.layers = [layer]
    // The flattened result replaces every source layer. Keep explicit
    // artboard allow-lists valid instead of leaving them pointing at IDs that
    // no longer exist and rendering an empty branch.
    for (const board of doc.artboards ?? []) {
      if (board.visibleLayerIds !== undefined) board.visibleLayerIds = [layer.id]
    }
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    invalidateFlat(doc)
    this.pushHistory('Flatten Image', doc)
    this.emit()
  }

  mergeVisible(opts: LayerStackMutationOptions = {}) {
    const doc = this.activeDoc
    if (!doc || this.refuseLayerStackMutation('Merge Visible', opts.scope ?? 'view')) return
    const visible = doc.layers.filter(l => l.visible)
    if (visible.length === 0) return
    const result = this.visibleCompositeForMerge(doc)
    if (!result) return
    const layer = newLayer('raster', 'Merged Visible', doc.width, doc.height)
    layer.canvas = result.canvas
    if (result.hdr) {
      layer.hdrPixels = result.hdr
      layer.hdrColorSpace = 'linear-srgb'
      layer._hdrPreviewBefore = null
    }
    const visibleLayerIds = new Set(visible.map(item => item.id))
    // The merged raster replaces the visible source layers. Explicit
    // artboard allow-lists must point at the replacement instead of stale IDs.
    for (const board of doc.artboards ?? []) {
      if (!board.visibleLayerIds) continue
      board.visibleLayerIds = [...new Set([
        ...board.visibleLayerIds.filter(id => !visibleLayerIds.has(id)),
        layer.id,
      ])]
    }
    // The merged raster replaces every visible source layer. Hidden recovered
    // objects remain exact survivors; every visible recovered object must be
    // recorded as handled before its layer disappears.
    rememberDeletedPdfAnnotations(
      doc,
      visible,
      doc.layers.filter(layer => !layer.visible),
    )
    doc.layers = doc.layers.filter(l => !l.visible)
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    invalidateFlat(doc)
    this.pushHistory('Merge Visible', doc)
    this.emit()
  }

  moveLayerPixels(id: string, dx: number, dy: number, scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer) return
    if (this.refuseLayerTargetScope('Move Layer', id, scope)) return
    if (this.refusePartialChannelTarget('Moving layers')) return
    if (layer.kind === 'adjustment') {
      // An adjustment has no geometry of its own; move its mask instead.
      if (!layer.mask) return
      const l = this.mutateLayerMask(id, scope)
      if (l?.mask) {
        const c = createCanvas(doc.width, doc.height)
        ctx2d(c).drawImage(l.mask, dx, dy)
        l.mask = c
        l._mv++
      }
    } else {
      const version = layer._v
      this.translateLayerGeometry(layer, dx, dy)
      if (layer._v === version) return
    }
    invalidateFlat(doc)
    this.pushHistory('Move Layer')
    this.emit()
  }

  flipLayer(
    id: string,
    dir: 'horizontal' | 'vertical',
    scope: LayerStackScope = 'view',
  ) {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer) return
    if (this.refuseLayerTargetScope('Flip Layer', id, scope)) return
    if (layer.locked) { this.ui?.toast('Layer is locked', 'error'); return }
    const l = this.mutateLayerPixels(id, scope)
    if (!l?.canvas) return
    if (l.kind === 'raster' && l.hdrPixels) {
      l.hdrPixels = flipHdrPixels(l.hdrPixels, l.canvas.width, l.canvas.height, dir)
      l.canvas = hdrFloat32ToPreviewCanvas(l.hdrPixels, l.canvas.width, l.canvas.height, 'srgb')
      l._hdrPreviewBefore = null
    } else {
      const c = ctx2d(l.canvas)
      const tmp = cloneCanvas(l.canvas)
      c.save()
      c.clearRect(0, 0, l.canvas.width, l.canvas.height)
      c.translate(dir === 'horizontal' ? l.canvas.width : 0, dir === 'vertical' ? l.canvas.height : 0)
      c.scale(dir === 'horizontal' ? -1 : 1, dir === 'vertical' ? -1 : 1)
      c.drawImage(tmp, 0, 0)
      c.restore()
    }
    l._v++
    invalidateFlat(doc)
    this.pushHistory('Flip Layer')
    this.emit()
  }

  // ================================================== layer geometry (Task 12)

  /** full doc-space bounding rect of a layer — the REGISTRATION (where its
   *  pixels live), not the opaque-content box: raster canvas rect at its
   *  offset, the smart source rect through its transform (rotation-aware
   *  AABB), the shape spec rect, text measured with a memoized font metrics
   *  pass. Used by the move-tool highlight and Expand-to-Frame. */
  layerContentRect(id: string): Rect | null {
    const doc = this.activeDoc
    const l = this.layerById(id)
    if (!doc || !l) return null
    if (l.kind === 'raster' && l.canvas) {
      return { x: l.offsetX ?? 0, y: l.offsetY ?? 0, w: l.canvas.width, h: l.canvas.height }
    }
    if (l.kind === 'smart' && l.source) {
      const t = l.transform ?? { x: doc.width / 2, y: doc.height / 2, scale: 1, rotation: 0 }
      let quad: [Point2, Point2, Point2, Point2]
      if (t.quad?.length === 4) {
        quad = t.quad.map(p => ({ ...p })) as [Point2, Point2, Point2, Point2]
      } else {
        const hw = l.source.width * t.scale / 2, hh = l.source.height * t.scale / 2
        const cos = Math.cos(t.rotation), sin = Math.sin(t.rotation)
        const map = (x: number, y: number): Point2 => ({
          x: t.x + x * cos - y * sin,
          y: t.y + x * sin + y * cos,
        })
        quad = [map(-hw, -hh), map(hw, -hh), map(hw, hh), map(-hw, hh)]
      }
      const mesh = validateWarpMesh(t.warp)
      const pts = mesh ? warpMeshDestinationPoints(mesh, quad) : quad
      const xs = pts.map(p => p.x), ys = pts.map(p => p.y)
      const x0 = Math.min(...xs), x1 = Math.max(...xs)
      const y0 = Math.min(...ys), y1 = Math.max(...ys)
      return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }
    }
    if (l.kind === 'shape' && l.shape) {
      const s = l.shape
      const x = Math.min(s.x, s.x + s.w), y = Math.min(s.y, s.y + s.h)
      let rect = { x, y, w: Math.abs(s.w), h: Math.abs(s.h) }
      // A vector mask clips the shape's fill, so Pathfinder/Divide results and
      // masked shapes must be bounded by the visible mask, not the document-
      // sized backing rectangle.
      if (l.vectorMask && l.vectorMask.enabled !== false) {
        if (vectorMaskComponents(l.vectorMask).length) {
          const mask = vectorMaskBounds(l.vectorMask)
          // No bounds means the compound operation clips everything away.
          if (!mask) return null
          const left = Math.max(rect.x, mask.x)
          const top = Math.max(rect.y, mask.y)
          const right = Math.min(rect.x + rect.w, mask.x + mask.w)
          const bottom = Math.min(rect.y + rect.h, mask.y + mask.h)
          if (right <= left || bottom <= top) return null
          rect = { x: left, y: top, w: right - left, h: bottom - top }
        }
      }
      return rect
    }
    if (l.kind === 'text' && l.text) {
      const t = l.text
      // memoize the metrics on the layer — keyed by every spec field that
      // affects measurement (font, size, tracking, content, line height)
      if (t.boxWidth) {
        return {
          x: t.x, y: t.y,
          w: Math.max(1, t.boxWidth),
          h: Math.max(t.fontSize * (t.lineHeight || 1.2), t.boxHeight ?? t.fontSize * (t.lineHeight || 1.2)),
        }
      }
      const key = `${t.content}|${t.fontSize}|${t.fontFamily}|${t.bold ? 1 : 0}|${t.italic ? 1 : 0}|${t.tracking}|${t.lineHeight}`
      const any = l as any
      if (any._textMetricsKey !== key) {
        const ctx = textMeasureCtx()
        ctx.font = `${t.italic ? 'italic ' : ''}${t.bold ? 700 : 400} ${t.fontSize}px ${t.fontFamily}`
        const lines = t.content.split('\n')
        let maxW = 1
        for (const ln of lines) {
          const w = ctx.measureText(ln).width + (t.tracking ? t.tracking * Math.max(0, ln.length - 1) : 0)
          if (w > maxW) maxW = w
        }
        any._textMetricsKey = key
        any._textMetrics = { w: maxW, h: lines.length * t.fontSize * (t.lineHeight || 1.2) }
      }
      return { x: t.x, y: t.y, w: any._textMetrics.w, h: any._textMetrics.h }
    }
    return null
  }

  /**
   * True when one layer may be mutated by a command with the requested scope.
   *
   * View scope is an authorization boundary, not a copy operation: it allows
   * only layers that are actually present in the active derived view. Global
   * scope is reserved for authoritative surfaces such as the flat Layers
   * panel, automation, or an explicitly disclosed Pages-tree action.
   */
  private layerEligibleForScope(
    doc: PsDocument,
    id: string,
    scope: LayerStackScope,
  ): boolean {
    if (scope === 'global') return doc.layers.some(layer => layer.id === id)
    return layersForActiveArtboard(
      doc.layers, doc.artboards ?? [], doc.activeArtboardId,
    ).some(layer => layer.id === id)
  }

  /** The board that owns newly created content in the current editing context. */
  private artboardIdForNewLayer(doc: PsDocument): string | undefined {
    const id = doc.activeArtboardId ?? null
    if (!id) return undefined
    return doc.artboards?.some(board => board.id === id) ? id : undefined
  }

  /** Keep newly created content inside the active derived artboard. */
  assignLayerToActiveArtboard(layer: Layer, doc: PsDocument): void {
    const artboardId = this.artboardIdForNewLayer(doc)
    if (artboardId) layer.artboardId = artboardId
  }

  /** Resolve command operands without ever crossing the requested scope. */
  private layersForScopeRequest(
    doc: PsDocument,
    ids: readonly string[],
    scope: LayerStackScope,
  ): Layer[] {
    const requested = new Set(ids)
    return doc.layers.filter(layer => requested.has(layer.id)
      && this.layerEligibleForScope(doc, layer.id, scope))
  }

  /** Refuse a direct target that is outside the command's authorized view. */
  private refuseLayerTargetScope(
    action: string,
    id: string,
    scope: LayerStackScope,
  ): boolean {
    const doc = this.activeDoc
    if (!doc || this.layerEligibleForScope(doc, id, scope)) return false
    this.ui?.toast(
      `${action} is unavailable for a layer outside the active artboard.`,
      'info',
    )
    return true
  }

  /**
   * Capture the derived branch that authorized an asynchronous edit.
   * A worker may finish after the user has switched artboards; committing to
   * the old branch would make the result appear in the wrong page.
   */
  private captureBranchContext(doc: PsDocument): string | null {
    return doc.activeArtboardId ?? null
  }

  private branchContextMatches(doc: PsDocument, context: string | null): boolean {
    return (doc.activeArtboardId ?? null) === context
  }

  /**
   * The selected layers that a command may mutate.
   *
   * Cross-branch selection is retained in the document, but a command scoped
   * to the active view must not mutate a layer that is invisible in that
   * artboard. The flat Layers panel can request the global scope explicitly.
   */
  private selectedLayerIdsForScope(doc: PsDocument, scope: LayerStackScope): string[] {
    const ids = selectedLayerIdsForDocument(doc)
      .filter(id => doc.layers.some(layer => layer.id === id))
    if (scope === 'global') return ids
    const eligible = new Set(layersForActiveArtboard(
      doc.layers, doc.artboards ?? [], doc.activeArtboardId,
    ).map(layer => layer.id))
    return ids.filter(id => eligible.has(id))
  }

  /** Current transformable multi-layer selection, primary layer first. */
  selectedLayers(scope: LayerStackScope = 'view'): Layer[] {
    const doc = this.activeDoc
    if (!doc) return []
    const ids = this.selectedLayerIdsForScope(doc, scope)
    const set = new Set(ids)
    const out = doc.layers.filter(l => set.has(l.id) && !l.locked && l.kind !== 'adjustment')
    const primary = doc.activeLayerId ? out.find(l => l.id === doc.activeLayerId) : undefined
    return primary ? [primary, ...out.filter(l => l.id !== primary.id)] : out
  }

  private translateLayerGeometry(layer: Layer, dx: number, dy: number) {
    if (!dx && !dy) return
    if (layer.kind === 'raster' && layer.canvas) {
      layer.offsetX = (layer.offsetX ?? 0) + dx
      layer.offsetY = (layer.offsetY ?? 0) + dy
    } else if (layer.kind === 'smart' && layer.transform) {
      layer.transform = {
        ...layer.transform,
        x: layer.transform.x + dx,
        y: layer.transform.y + dy,
        quad: layer.transform.quad?.map(p => ({ x: p.x + dx, y: p.y + dy })) as typeof layer.transform.quad,
      }
    } else if (layer.kind === 'text' && layer.text) {
      layer.text = { ...layer.text, x: layer.text.x + dx, y: layer.text.y + dy }
    } else if (layer.kind === 'shape' && layer.shape) {
      if (layer.shape.shape === 'path' && layer.shape.pathAnchors?.length) {
        layer.shape = {
          ...layer.shape,
          x: layer.shape.x + dx,
          y: layer.shape.y + dy,
          pathAnchors: layer.shape.pathAnchors.map(a => ({ ...a, x: a.x + dx, y: a.y + dy })),
          vectorPaint: layer.shape.vectorPaint ? mapVectorPaintGeometry(layer.shape.vectorPaint, a => ({ ...a, x: a.x + dx, y: a.y + dy })) : undefined,
        }
      } else {
        layer.shape = {
          ...layer.shape, x: layer.shape.x + dx, y: layer.shape.y + dy,
          vectorPaint: layer.shape.vectorPaint ? mapVectorPaintGeometry(layer.shape.vectorPaint, a => ({ ...a, x: a.x + dx, y: a.y + dy })) : undefined,
        }
      }
    } else return
    // Vector-mask contours are document-space geometry, so a layer move must
    // move them too. Pathfinder and Divide results depend on this.
    if (layer.vectorMask) {
      layer.vectorMask = mapVectorMask(layer.vectorMask, a => ({
        ...a, x: a.x + dx, y: a.y + dy,
      }))
    }
    // A layer mask is linked to its content by default. The live Move preview
    // already translates the masked silhouette, so leaving the mask fixed
    // here would snap the visible region back on release.
    if (layer.mask) {
      const next = createCanvas(layer.mask.width, layer.mask.height)
      ctx2d(next).drawImage(layer.mask, dx, dy)
      layer.mask = next
      layer._mv++
    }
    layer._v++
  }

  /** Live multi-layer translation used by the Move tool. No history entry or
   * listener churn; caller commits one history state on pointer-up. */
  translateLayersPreview(ids: string[], dx: number, dy: number, scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    if (!doc || (!dx && !dy)) return
    const eligible = new Set(scope === 'global'
      ? doc.layers.map(layer => layer.id)
      : layersForActiveArtboard(
          doc.layers, doc.artboards ?? [], doc.activeArtboardId,
        ).map(layer => layer.id))
    let changed = false
    for (const id of ids) {
      if (!eligible.has(id)) continue
      const l = this.layerById(id)
      if (!l || l.locked || l.kind === 'adjustment') continue
      this.translateLayerGeometry(l, dx, dy)
      changed = true
    }
    if (changed) {
      invalidateFlat(doc)
      this.requestRender()
    }
  }

  /** Translate several layers as one edit/history step. */
  translateLayers(ids: string[], dx: number, dy: number, label = 'Move Layers', scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    if (!doc || (!dx && !dy)) return
    const eligible = new Set(scope === 'global'
      ? doc.layers.map(layer => layer.id)
      : layersForActiveArtboard(
          doc.layers, doc.artboards ?? [], doc.activeArtboardId,
        ).map(layer => layer.id))
    let changed = false
    for (const id of ids) {
      if (!eligible.has(id)) continue
      const l = this.layerById(id)
      if (!l || l.locked || l.kind === 'adjustment') continue
      this.translateLayerGeometry(l, dx, dy)
      changed = true
    }
    if (!changed) return
    invalidateFlat(doc)
    this.pushHistory(label)
    this.emit()
  }

  /** Align selected layers to their collective bounds, canvas, or primary layer. */
  alignSelected(
    kind: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom',
    reference: 'selection' | 'canvas' | 'primary' = 'selection',
    scope: LayerStackScope = 'view',
  ) {
    const doc = this.activeDoc
    const layers = this.selectedLayers(scope)
    if (!doc || !layers.length) return
    const items = layers
      .map(layer => ({ layer, rect: this.layerContentRect(layer.id) }))
      .filter((x): x is { layer: Layer; rect: Rect } => !!x.rect)
    if (!items.length) return
    if (reference !== 'canvas' && items.length < 2) return

    let ref: Rect
    if (reference === 'canvas') ref = { x: 0, y: 0, w: doc.width, h: doc.height }
    else if (reference === 'primary') ref = items.find(x => x.layer.id === doc.activeLayerId)?.rect ?? items[0].rect
    else {
      const x0 = Math.min(...items.map(x => x.rect.x))
      const y0 = Math.min(...items.map(x => x.rect.y))
      const x1 = Math.max(...items.map(x => x.rect.x + x.rect.w))
      const y1 = Math.max(...items.map(x => x.rect.y + x.rect.h))
      ref = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    }

    let changed = false
    for (const { layer, rect } of items) {
      if (reference === 'primary' && layer.id === doc.activeLayerId) continue
      let dx = 0, dy = 0
      if (kind === 'left') dx = ref.x - rect.x
      else if (kind === 'hcenter') dx = (ref.x + ref.w / 2) - (rect.x + rect.w / 2)
      else if (kind === 'right') dx = (ref.x + ref.w) - (rect.x + rect.w)
      else if (kind === 'top') dy = ref.y - rect.y
      else if (kind === 'vcenter') dy = (ref.y + ref.h / 2) - (rect.y + rect.h / 2)
      else if (kind === 'bottom') dy = (ref.y + ref.h) - (rect.y + rect.h)
      if (Math.abs(dx) > .001 || Math.abs(dy) > .001) {
        this.translateLayerGeometry(layer, dx, dy)
        changed = true
      }
    }
    if (!changed) return
    invalidateFlat(doc)
    this.pushHistory('Align Layers')
    this.emit()
  }

  /** Evenly distribute selected layer centers between the outermost layers. */
  distributeSelected(axis: 'horizontal' | 'vertical', scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    const items = this.selectedLayers(scope)
      .map(layer => ({ layer, rect: this.layerContentRect(layer.id) }))
      .filter((x): x is { layer: Layer; rect: Rect } => !!x.rect)
    if (!doc || items.length < 3) return
    const center = (r: Rect) => axis === 'horizontal' ? r.x + r.w / 2 : r.y + r.h / 2
    items.sort((a, b) => center(a.rect) - center(b.rect))
    const first = center(items[0].rect)
    const last = center(items[items.length - 1].rect)
    const step = (last - first) / (items.length - 1)
    let changed = false
    for (let i = 1; i < items.length - 1; i++) {
      const delta = first + step * i - center(items[i].rect)
      if (Math.abs(delta) <= .001) continue
      this.translateLayerGeometry(items[i].layer, axis === 'horizontal' ? delta : 0, axis === 'vertical' ? delta : 0)
      changed = true
    }
    if (!changed) return
    invalidateFlat(doc)
    this.pushHistory(axis === 'horizontal' ? 'Distribute Layers Horizontally' : 'Distribute Layers Vertically')
    this.emit()
  }

  /** Evenly distribute the gaps BETWEEN selected layer bounds. The outermost
   * layers stay fixed, matching Photoshop's "Distribute Spacing" behavior. */
  distributeSelectedSpacing(axis: 'horizontal' | 'vertical', scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    const items = this.selectedLayers(scope)
      .map(layer => ({ layer, rect: this.layerContentRect(layer.id) }))
      .filter((x): x is { layer: Layer; rect: Rect } => !!x.rect)
    if (!doc || items.length < 3) return
    const pos = (r: Rect) => axis === 'horizontal' ? r.x : r.y
    const size = (r: Rect) => axis === 'horizontal' ? r.w : r.h
    items.sort((a, b) => pos(a.rect) - pos(b.rect))
    const firstStart = pos(items[0].rect)
    const lastEnd = pos(items[items.length - 1].rect) + size(items[items.length - 1].rect)
    const totalSize = items.reduce((sum, x) => sum + size(x.rect), 0)
    const gap = (lastEnd - firstStart - totalSize) / (items.length - 1)
    let cursor = firstStart + size(items[0].rect) + gap
    let changed = false
    for (let i = 1; i < items.length - 1; i++) {
      const current = pos(items[i].rect)
      const delta = cursor - current
      if (Math.abs(delta) > .001) {
        this.translateLayerGeometry(items[i].layer, axis === 'horizontal' ? delta : 0, axis === 'vertical' ? delta : 0)
        changed = true
      }
      cursor += size(items[i].rect) + gap
    }
    if (!changed) return
    invalidateFlat(doc)
    this.pushHistory(axis === 'horizontal' ? 'Distribute Horizontal Spacing' : 'Distribute Vertical Spacing')
    this.emit()
  }

  /** Crop transparent padding from a raster layer without changing its document-space position. */
  trimLayerToContent(id?: string, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const target = id ? this.layerById(id) : this.activeLayer
    if (!doc || !target) return false
    if (this.refuseLayerTargetScope('Trim Layer to Content', target.id, scope)) return false
    if (target.locked) { this.ui?.toast('Unlock the layer before trimming it', 'info'); return false }
    if (target.kind !== 'raster' || !target.canvas) {
      this.ui?.toast('Trim Layer works on raster layers — rasterize first', 'info')
      return false
    }
    this.syncPendingHdrCanvasEdits(doc)
    const src = target.canvas
    const hdr = target.hdrPixels
    const data = hdr ? null : getImageData(src).data
    let minX = src.width, minY = src.height, maxX = -1, maxY = -1
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        const alpha = hdr ? hdr[(y * src.width + x) * 4 + 3] : data![(y * src.width + x) * 4 + 3]
        if (alpha <= 0) continue
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
    if (maxX < 0) { this.ui?.toast('Layer is fully transparent', 'info'); return false }
    if (minX === 0 && minY === 0 && maxX === src.width - 1 && maxY === src.height - 1) {
      this.ui?.toast('Layer is already trimmed', 'info')
      return false
    }
    const layer = this.mutateLayerPixels(target.id, scope)
    if (!layer?.canvas) return false
    const newW = maxX - minX + 1, newH = maxY - minY + 1
    if (layer.hdrPixels) {
      layer.hdrPixels = cropHdrPixels(layer.hdrPixels, layer.canvas.width, layer.canvas.height, newW, newH, minX, minY)
      layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, newW, newH, 'srgb')
      layer._hdrPreviewBefore = null
    } else {
      const out = createCanvas(newW, newH, canvasProfile(layer.canvas))
      ctx2d(out).drawImage(layer.canvas, -minX, -minY)
      layer.canvas = out
    }
    layer.offsetX = (layer.offsetX ?? 0) + minX
    layer.offsetY = (layer.offsetY ?? 0) + minY
    // mutateLayerPixels already incremented the pixel version.
    invalidateFlat(doc)
    this.pushHistory('Trim Layer to Content', doc)
    this.emit()
    return true
  }

  private selectionAlphaForLayer(layer: Layer): Uint8ClampedArray | null {
    const doc = this.activeDoc
    if (!doc?.selection || !layer.canvas) return null
    const source = getMaskAlpha(doc.selection.mask)
    const out = new Uint8ClampedArray(layer.canvas.width * layer.canvas.height)
    const ox = Math.round(layer.offsetX ?? 0)
    const oy = Math.round(layer.offsetY ?? 0)
    for (let y = 0; y < layer.canvas.height; y++) {
      const dy = y + oy
      if (dy < 0 || dy >= doc.height) continue
      for (let x = 0; x < layer.canvas.width; x++) {
        const dx = x + ox
        if (dx < 0 || dx >= doc.width) continue
        out[y * layer.canvas.width + x] = source[dy * doc.width + dx]
      }
    }
    return out
  }

  private applyLayerMatting(
    id: string,
    operation: 'white' | 'black' | 'defringe',
    width = 1,
    scope: LayerStackScope = 'view',
  ): boolean {
    const doc = this.activeDoc
    const target = this.layerById(id)
    if (!doc || !target) return false
    if (this.refuseLayerTargetScope('Layer Matting', id, scope)) return false
    if (target.locked) { this.ui?.toast('Layer is locked', 'error'); return false }
    if (target.kind === 'adjustment') { this.ui?.toast('Adjustment layers have no pixels to matte', 'error'); return false }
    if (doc.workingBitDepth === 32) {
      this.ui?.toast('Layer Matting requires an SDR document, not 32-bit HDR', 'info')
      return false
    }
    const wasRaster = target.kind === 'raster'
    try {
      // Inspect detached image data first; no-op and failing operations must
      // not rasterize Smart Objects or advance History.
      const canvas = wasRaster ? target.canvas : prepareLayer(doc, layerContentForRasterization(target))
      if (!canvas) return false
      if (doc.workingBitDepth === 16 && canvasProfile(canvas).bitDepth !== 16) {
        this.ui?.toast('Layer Matting needs a float16 source canvas to preserve precision', 'error')
        return false
      }
      const proxy = wasRaster ? target : { ...target, canvas, offsetX: 0, offsetY: 0 }
      const selection = this.selectionAlphaForLayer(proxy)
      const image = getProcessingPixelData(canvas)
      const original = image.data.slice()
      if (operation === 'defringe') defringe(image, width, selection)
      else removeMatte(image, operation, selection)
      if (!image.data.some((value, index) => value !== original[index])) return false
      if (!this.commitComputedPixelOp(target, image, undefined, scope)) return false
    } catch (error) {
      this.ui?.toast(error instanceof Error ? `Layer Matting failed: ${error.message}` : 'Layer Matting failed', 'error')
      return false
    }
    invalidateFlat(doc)
    const label = operation === 'white' ? 'Remove White Matte'
      : operation === 'black' ? 'Remove Black Matte'
      : `Defringe ${Math.max(1, Math.round(width))} px`
    this.pushHistory(label, doc)
    this.emit()
    if (!wasRaster) this.ui?.toast('Layer rasterized for Matting', 'info')
    return true
  }

  removeLayerMatte(id: string, matte: 'white' | 'black', scope: LayerStackScope = 'view'): boolean {
    return this.applyLayerMatting(id, matte, 1, scope)
  }

  defringeLayer(id: string, width = 1, scope: LayerStackScope = 'view'): boolean {
    return this.applyLayerMatting(id, 'defringe', Math.max(1, Math.min(64, Math.round(width) || 1)), scope)
  }

  /** "Expand to Fill Frame" / smart-fill the empty space around a layer:
   *  scale the layer's own bounds so it COVERS the whole document — aspect
   *  ratio preserved (CSS background-size: cover semantics), centered on the
   *  frame; the parts that overflow hang off-canvas like any moved layer.
   *  Smart layers scale non-destructively (transform.scale); raster layers
   *  resample once (registration offset recentered — history restores the
   *  original); text/shape scale their specs. Returns the applied scale. */
  expandLayerToFrame(id?: string, scope: LayerStackScope = 'view'): number | null {
    const doc = this.activeDoc
    const layer = id ? this.layerById(id) : this.activeLayer
    if (!doc || !layer) { this.ui?.toast('No active layer', 'error'); return null }
    if (this.refuseLayerTargetScope('Expand to Fill Frame', layer.id, scope)) return null
    if (layer.kind === 'adjustment') { this.ui?.toast('Adjustment layers have no pixels to expand', 'error'); return null }
    const r = this.layerContentRect(layer.id)
    if (!r || r.w < 1 || r.h < 1) { this.ui?.toast('This layer has no expandable content', 'error'); return null }
    this.syncPendingHdrCanvasEdits(doc)
    const s = Math.max(doc.width / r.w, doc.height / r.h)
    if (s <= 1) { this.ui?.toast('Layer already covers the frame', 'info'); return null }
    // Scale about the old content center c: map doc-space point p ->
    // docCenter + s * (p - c) (CSS cover semantics, centered on the frame).
    const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 }
    const dc = { x: doc.width / 2, y: doc.height / 2 }
    const map = (p: Point2) => ({ x: dc.x + s * (p.x - c.x), y: dc.y + s * (p.y - c.y) })
    // Map an anchor point geometrically; control-point offsets are pure vectors
    // and scale by s only.
    const mapAnchor = (a: PathAnchor): PathAnchor => {
      const pa = map({ x: a.x, y: a.y })
      return { ...a, x: pa.x, y: pa.y, inX: a.inX * s, inY: a.inY * s, outX: a.outX * s, outY: a.outY * s }
    }
    // Map every anchor of a saved path (point/path/vertical text geometry).
    const mapSavedPath = (p: SavedPath): SavedPath => ({
      ...p,
      anchors: p.anchors.map(mapAnchor),
    })
    // Redraw a document-space pixel mask so its silhouette follows the same map.
    const mapMask = (mask: HTMLCanvasElement): HTMLCanvasElement => {
      const next = createCanvas(doc.width, doc.height, canvasProfile(mask))
      const mx = ctx2d(next)
      mx.save()
      mx.translate(dc.x, dc.y)
      mx.scale(s, s)
      mx.translate(-c.x, -c.y)
      mx.drawImage(mask, 0, 0)
      mx.restore()
      return next
    }
    if (layer.kind === 'raster' && layer.canvas) {
      const newW = Math.max(1, Math.ceil(layer.canvas.width * s))
      const newH = Math.max(1, Math.ceil(layer.canvas.height * s))
      if (layer.hdrPixels) {
        layer.hdrPixels = resampleHdrPixels(layer.hdrPixels, layer.canvas.width, layer.canvas.height, newW, newH)
        layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, newW, newH, 'srgb')
        layer._hdrPreviewBefore = null
      } else {
        layer.canvas = resampleCanvas(layer.canvas, newW, newH)
      }
      // registration offset: old top-left corner o maps to docCenter + s*(o-c)
      const o = map({ x: layer.offsetX ?? 0, y: layer.offsetY ?? 0 })
      layer.offsetX = Math.ceil(o.x)
      layer.offsetY = Math.ceil(o.y)
      if (layer.mask) {
        layer.mask = mapMask(layer.mask)
        layer._mv++
      }
    } else if (layer.kind === 'smart' && layer.source) {
      const t = layer.transform ?? { x: dc.x, y: dc.y, scale: 1, rotation: 0 }
      const next: TransformSpec = { ...t, scale: t.scale * s, x: map({ x: t.x, y: t.y }).x, y: map({ x: t.x, y: t.y }).y }
      if (t.quad?.length === 4) next.quad = t.quad.map(map) as TransformSpec['quad']
      layer.transform = next
    } else if (layer.kind === 'text' && layer.text) {
      const t = layer.text
      const origin = map({ x: t.x, y: t.y })
      const extra: Partial<TextSpec> = {
        fontSize: Math.max(1, t.fontSize * s),
        tracking: t.tracking * s,
        wordSpacing: (t.wordSpacing ?? 0) * s,
        baselineShift: (t.baselineShift ?? 0) * s,
        x: origin.x,
        y: origin.y,
      }
      if (t.boxWidth) {
        extra.boxWidth = Math.max(1, t.boxWidth * s)
        extra.boxHeight = Math.max(1, (t.boxHeight ?? t.fontSize * (t.lineHeight || 1.2)) * s)
      }
      // Map a referenced saved path so point/path/vertical text keeps covering.
      if (t.pathId) {
        const paths = doc.savedPaths
        if (paths) {
          const found = paths.find(p => p.id === t.pathId)
          if (found) doc.savedPaths = paths.map(p => p.id === t.pathId ? mapSavedPath(p) : p)
        }
      }
      layer.text = { ...t, ...extra }
    } else if (layer.kind === 'shape' && layer.shape) {
      const sh = layer.shape
      const x = Math.min(sh.x, sh.x + sh.w), y = Math.min(sh.y, sh.y + sh.h)
      const w = Math.abs(sh.w), h = Math.abs(sh.h)
      const nw = w * s, nh = h * s
      const nx = dc.x - nw / 2, ny = dc.y - nh / 2
      const next: ShapeSpec = {
        ...sh,
        x: nx, y: ny, w: nw, h: nh,
        radius: sh.radius * s,
        strokeWidth: sh.strokeWidth * s,
        dashLength: sh.dashLength ? sh.dashLength * s : undefined,
        gapLength: sh.gapLength ? sh.gapLength * s : undefined,
      }
      if (sh.shape === 'path' && sh.pathAnchors?.length) {
        next.pathAnchors = sh.pathAnchors.map(mapAnchor)
        next.pathClosed = sh.pathClosed
      }
      // Geometry is mapped by mapAnchor; the third argument is the intended
      // stroke-width scale, not a geometry scale.
      next.vectorPaint = sh.vectorPaint ? mapVectorPaintGeometry(sh.vectorPaint, mapAnchor, s) : undefined
      // Gradient-mesh nodes live in shape-local normalized coordinates. The
      // scaled shape frame carries them, so the nodes themselves are unchanged.
      if (layer.vectorMask) layer.vectorMask = mapVectorMask(layer.vectorMask, mapAnchor)
      if (layer.mask) layer.mask = mapMask(layer.mask)
      layer.shape = next
    }
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Expand to Fill Frame')
    this.emit()
    this.ui?.toast(`Layer expanded ×${s.toFixed(2).replace(/\.?0+$/, '')} — now covers the whole frame`, 'success')
    return s
  }

  // layer masks
  /** Keep the legacy call signature used by tools and panels. The explicit
   * menu variants use addLayerMaskMode so a missing selection is not silently
   * interpreted as Reveal All. */
  addLayerMask(id: string, fromSelection = true, scope: LayerStackScope = 'view') {
    // Legacy tools/panels call addLayerMask(id) even without a selection.
    // Retain their Reveal All fallback. The explicit Reveal Selection menu
    // still requires a selection through addLayerMaskMode().
    this.addLayerMaskMode(id,
      fromSelection && this.activeDoc?.selection ? 'reveal-selection' : 'reveal-all', scope)
  }

  addLayerMaskMode(id: string, mode: LayerMaskCreationMode, scope: LayerStackScope = 'view'): void {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer) return
    if (this.refuseLayerTargetScope('Add Layer Mask', id, scope)) return
    if (layer.locked) { this.ui?.toast('Unlock the layer to add a mask', 'error'); return }
    if (layer.mask) { this.ui?.toast('Layer already has a mask', 'info'); return }
    const selectionMode = mode === 'reveal-selection' || mode === 'hide-selection'
    if (selectionMode && !doc.selection) {
      this.ui?.toast('Select an area before creating a selection mask', 'info')
      return
    }
    const selectionAlpha = selectionMode ? getMaskAlpha(doc.selection!.mask) : undefined
    const alpha = createLayerMaskAlpha(doc.width, doc.height, mode, selectionAlpha)
    layer.mask = maskCanvasFromAlpha(alpha, doc.width, doc.height)
    layer.maskEnabled = true
    layer._mv++
    invalidateFlat(doc)
    this.pushHistory('Add Layer Mask: ' + mode, doc)
    this.emit()
  }

  /** Mask clipboard is stored as detached document-space alpha so editing the
   * original layer, mask or selection cannot silently change a later paste. */
  private copiedLayerMask: {
    alpha: Uint8ClampedArray; width: number; height: number; enabled: boolean
  } | null = null

  copyLayerMask(id: string): boolean {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer?.mask || layer.mask.width !== doc.width ||
        layer.mask.height !== doc.height) return false
    this.copiedLayerMask = {
      alpha: new Uint8ClampedArray(getMaskAlpha(layer.mask)),
      width: doc.width, height: doc.height, enabled: layer.maskEnabled,
    }
    this.ui?.toast('Layer mask copied', 'success')
    return true
  }

  canPasteLayerMask(replace = false): boolean {
    const doc = this.activeDoc
    const layer = this.activeLayer
    const clip = this.copiedLayerMask
    return !!doc && !!layer && !layer.locked && !!clip &&
      clip.width === doc.width && clip.height === doc.height &&
      (replace ? !!layer.mask : !layer.mask)
  }

  pasteLayerMask(id: string, replace = false, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    const clip = this.copiedLayerMask
    if (!doc || !layer || layer.locked || !clip ||
        clip.width !== doc.width || clip.height !== doc.height ||
        (replace ? !layer.mask : !!layer.mask)) return false
    if (this.refuseLayerTargetScope('Paste Layer Mask', id, scope)) return false
    layer.mask = maskCanvasFromAlpha(new Uint8ClampedArray(clip.alpha), clip.width, clip.height)
    layer.maskEnabled = clip.enabled
    layer._mv++
    invalidateFlat(doc)
    this.pushHistory(replace ? 'Replace Layer Mask' : 'Paste Layer Mask', doc)
    this.emit()
    return true
  }

  /** Inverting a mask edits the mask alpha without destructively changing the
   * source pixels. The mask remains independent of an active selection. */
  invertLayerMask(id: string, scope: LayerStackScope = 'view'): void {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer?.mask || layer.locked) return
    if (this.refuseLayerTargetScope('Invert Layer Mask', id, scope)) return
    const alpha = getMaskAlpha(layer.mask)
    for (let i = 0; i < alpha.length; i++) alpha[i] = 255 - alpha[i]
    layer.mask = maskCanvasFromAlpha(alpha, layer.mask.width, layer.mask.height)
    layer._mv++
    invalidateFlat(doc)
    this.pushHistory('Invert Layer Mask', doc)
    this.emit()
  }

  deleteLayerMask(id: string, apply = false, scope: LayerStackScope = 'view'): void {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer?.mask || layer.locked) return
    if (this.refuseLayerTargetScope(apply ? 'Apply Layer Mask' : 'Delete Layer Mask', id, scope)) return
    if (apply && !layer.maskEnabled) {
      // A disabled mask is not currently part of the rendered layer. Do not
      // interpret "Apply" as "Delete" and silently throw its data away.
      this.ui?.toast('Enable the layer mask before applying it', 'info')
      return
    }
    if (apply) {
      // Never discard the only editable mask on a text/shape/Smart Object,
      // nor bake a 32-bit HDR mask through its 8-bit display preview.
      if (layer.kind !== 'raster' || !layer.canvas) {
        this.ui?.toast('Rasterize the layer before applying its mask', 'error')
        return
      }
      if (layer.mask.width !== doc.width || layer.mask.height !== doc.height) {
        this.ui?.toast('Layer mask dimensions do not match the document', 'error')
        return
      }
      if (layer.maskEnabled) {
        this.syncPendingHdrCanvasEdits(doc)
        const alpha = getMaskAlpha(layer.mask)
        const live = this.mutateLayerPixels(id, scope)
        if (!live?.canvas) return
        if (live.hdrPixels) {
          live.hdrPixels = applyHdrRasterMask(live.hdrPixels,
            live.canvas.width, live.canvas.height,
            Math.round(live.offsetX ?? 0), Math.round(live.offsetY ?? 0),
            alpha, doc.width, doc.height)
          live.canvas = hdrFloat32ToPreviewCanvas(live.hdrPixels, live.canvas.width, live.canvas.height, 'srgb')
          live._hdrPreviewBefore = null
        } else {
          const ctx = ctx2d(live.canvas)
          ctx.save()
          ctx.globalCompositeOperation = 'destination-in'
          ctx.drawImage(layer.mask, -Math.round(live.offsetX ?? 0), -Math.round(live.offsetY ?? 0))
          ctx.restore()
        }
      }
    }
    layer.mask = null
    layer.maskEnabled = true
    layer._mv++
    invalidateFlat(doc)
    this.pushHistory(apply ? 'Apply Layer Mask' : 'Delete Layer Mask', doc)
    this.emit()
  }

  setLayerMaskEnabled(id: string, enabled: boolean, scope: LayerStackScope = 'view'): void {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer?.mask || layer.locked || layer.maskEnabled === enabled) return
    if (this.refuseLayerTargetScope(enabled ? 'Enable Layer Mask' : 'Disable Layer Mask', id, scope)) return
    layer.maskEnabled = enabled
    layer._mv++
    invalidateFlat(doc)
    this.pushHistory(enabled ? 'Enable Layer Mask' : 'Disable Layer Mask', doc)
    this.emit()
  }

  toggleClipping(id: string, opts: LayerStackMutationOptions = {}) {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer || this.refuseLayerStackMutation('Clipping masks', opts.scope ?? 'view')) return
    const idx = doc.layers.findIndex(l => l.id === id)
    if (idx === 0) { this.ui?.toast('Bottom layer cannot clip', 'error'); return }
    const overrides = new Map([[layer.id, !layer.clipped]])
    if (!clippingRelationshipsAreValid(doc.layers, doc.artboards ?? [], overrides)) {
      if (opts.scope === 'global') {
        this.ui?.toast('This clipping mask will be excluded from artboards that do not include its base', 'info')
      } else {
        this.ui?.toast('Clipping masks require an included base layer in the same artboard', 'info')
        return
      }
    }
    layer.clipped = !layer.clipped
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Toggle Clipping Mask')
    this.emit()
  }

  setBlendIf(id: string, settings: BlendIfSettings | null, scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer) return
    if (this.refuseLayerTargetScope('Advanced Blending', id, scope)) return
    layer.blendIf = settings
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Advanced Blending')
    this.emit()
  }

  // ================================================== layer styles (fx)

  /** set the non-destructive layer styles — history + cache invalidation flow
   *  through setLayerProps (_v bump rebuilds the prepareLayer fx cache) */
  setLayerFX(
    id: string,
    fx: LayerFX | null,
    opts?: { history?: boolean; silent?: boolean; label?: string; scope?: LayerStackScope },
  ) {
    this.setLayerProps(id, { fx }, {
      history: opts?.history,
      silent: opts?.silent,
      label: opts?.label ?? 'Layer Style',
      scope: opts?.scope ?? 'view',
    })
  }

  private copiedLayerStyle: LayerFX | null = null

  get canPasteLayerStyle(): boolean { return !!this.copiedLayerStyle }

  copyLayerStyle(id: string): boolean {
    const layer = this.layerById(id)
    if (!layer?.fx) {
      this.ui?.toast('Layer has no style to copy', 'info')
      return false
    }
    this.copiedLayerStyle = structuredClone(layer.fx)
    this.ui?.toast('Layer style copied', 'success')
    return true
  }

  pasteLayerStyle(id: string, scope: LayerStackScope = 'view'): boolean {
    const layer = this.layerById(id)
    if (!layer || !this.copiedLayerStyle) {
      if (!this.copiedLayerStyle) this.ui?.toast('Copy a layer style first', 'info')
      return false
    }
    if (this.refuseLayerTargetScope('Paste Layer Style', id, scope)) return false
    if (layer.kind === 'adjustment') {
      this.ui?.toast('Adjustment layers cannot use layer styles', 'info')
      return false
    }
    this.setLayerFX(id, structuredClone(this.copiedLayerStyle), { label: 'Paste Layer Style', scope })
    return true
  }

  clearLayerStyle(id: string, scope: LayerStackScope = 'view'): boolean {
    const layer = this.layerById(id)
    if (!layer?.fx) return false
    if (this.refuseLayerTargetScope('Clear Layer Style', id, scope)) return false
    this.setLayerFX(id, null, { label: 'Clear Layer Style', scope })
    return true
  }

  // ================================================== direct on-canvas transform

  /** Shift a layer's registration by (dx, dy). Shared by nudge + the clip-stack
   *  commit loop so custom path anchors and vector masks stay attached. */
  private shiftLayerBy(l: Layer, dx: number, dy: number) {
    this.translateLayerGeometry(l, dx, dy)
  }

  /** arrow-key nudge of the active layer (1px, Shift = 10px like Photoshop).
   *  A clip-stack base carries its clipped children. Rapid repeats coalesce
   *  into ONE undo step (the last state is replaced while the burst lasts). */
  nudgeActiveLayer(dx: number, dy: number) {
    const doc = this.activeDoc
    const l = this.activeLayer
    if (!doc || !l || l.locked || l.kind === 'adjustment') return
    const scoped = layersForActiveArtboard(
      doc.layers, doc.artboards ?? [], doc.activeArtboardId,
    )
    const idx = scoped.findIndex(x => x.id === l.id)
    if (idx < 0) return
    this.shiftLayerBy(l, dx, dy)
    let j = idx + 1
    while (j < scoped.length && scoped[j].clipped) {
      if (!scoped[j].locked && scoped[j].kind !== 'adjustment') this.shiftLayerBy(scoped[j], dx, dy)
      j++
    }
    invalidateFlat(doc)
    const h = doc.history
    const last = h.states[h.index]
    if (last && last.label === 'Move Layer' && Date.now() - last.time < 400 && h.index === h.states.length - 1) {
      h.states[h.index] = this.captureState(doc, 'Move Layer')
    } else {
      this.pushHistory('Move Layer')
    }
    this.emit()
  }

  /** Commit an on-canvas free-transform drag: scale (sx, sy — negative = flip),
   *  optional shear tangents and rotation (radians, delta) about the doc-space
   *  anchor (ax, ay) that stayed fixed during the gesture —
   *  p → a + R·S·H·(p − a), the exact map the live preview rendered. Raster
   *  bakes once into a rotation/shear-aware AABB canvas (content center
   *  re-registered); HDR rasters resample their Float32 buffer directly; smart
   *  layers keep a projective quad for non-uniform/sheared gestures; text and
   *  shape keep their specs for ordinary uniform scaling and rasterize for
   *  rotation, flips, shear or non-uniform scale. */
  directTransformLayer(id: string, spec: { sx: number; sy: number; rotation: number; ax: number; ay: number; shearX?: number; shearY?: number }, opts?: { skipHistory?: boolean; silent?: boolean }) {
    const doc = this.activeDoc
    if (!doc) return
    const layer = this.layerById(id)
    if (!layer) return
    const eligible = layersForActiveArtboard(
      doc.layers, doc.artboards ?? [], doc.activeArtboardId,
    ).some(candidate => candidate.id === layer.id)
    if (!eligible) return
    if (layer.kind === 'adjustment') { this.ui?.toast('Adjustment layers have no pixels to transform', 'error'); return }
    if (layer.locked) { this.ui?.toast('Layer is locked', 'error'); return }
    const sx = Math.abs(spec.sx) < 0.02 ? (spec.sx < 0 ? -0.02 : 0.02) : spec.sx
    const sy = Math.abs(spec.sy) < 0.02 ? (spec.sy < 0 ? -0.02 : 0.02) : spec.sy
    const rot = spec.rotation
    const shearX = Number(spec.shearX) || 0
    const shearY = Number(spec.shearY) || 0
    const shearDet = 1 - shearX * shearY
    if (Math.abs(shearDet) < 1e-6) {
      this.ui?.toast('This transform would collapse the layer', 'error')
      return
    }
    const ax = spec.ax, ay = spec.ay
    const cos = Math.cos(rot), sin = Math.sin(rot)
    /** doc-space linear map p → a + R·S·H·(p − a) */
    const map = (px: number, py: number): [number, number] => {
      const dx = px - ax, dy = py - ay
      const hx = dx + shearX * dy
      const hy = shearY * dx + dy
      return [ax + sx * hx * cos - sy * hy * sin, ay + sx * hx * sin + sy * hy * cos]
    }
    // HDR rasters carry authoritative Float32 pixels. Absorb pending Canvas2D
    // paint edits before measuring or resampling them.
    if (layer.kind === 'raster' && layer.hdrPixels) this.syncPendingHdrCanvasEdits(doc)
    const r = this.layerContentRect(id)
    if (!r || r.w < 1 || r.h < 1) { this.ui?.toast('This layer has no content to transform', 'error'); return }

    let mutated = false
    const baseKind = layer.kind

    if (baseKind === 'shape' && layer.shape?.vectorPaint) {
      const mapAnchor = (a: PathAnchor): PathAnchor => {
        const [x, y] = map(a.x, a.y)
        const [ix, iy] = map(a.x + a.inX, a.y + a.inY)
        const [ox, oy] = map(a.x + a.outX, a.y + a.outY)
        return { ...a, x, y, inX: ix - x, inY: iy - y, outX: ox - x, outY: oy - y }
      }
      const paint = mapVectorPaintGeometry(layer.shape.vectorPaint, mapAnchor, Math.sqrt(Math.abs(sx * sy * shearDet)))
      const anchors = [
        ...paint.regions.flatMap(region => [...region.anchors, ...(region.holes ?? []).flat()]),
        ...paint.boundaries.flatMap(boundary => boundary.anchors),
      ]
      const points = anchors.flatMap(anchor => [
        { x: anchor.x, y: anchor.y },
        { x: anchor.x + anchor.inX, y: anchor.y + anchor.inY },
        { x: anchor.x + anchor.outX, y: anchor.y + anchor.outY },
      ])
      const minX = Math.min(...points.map(point => point.x)), maxX = Math.max(...points.map(point => point.x))
      const minY = Math.min(...points.map(point => point.y)), maxY = Math.max(...points.map(point => point.y))
      layer.shape = { ...layer.shape, vectorPaint: paint, x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) }
      mutated = true
    } else if (baseKind === 'shape' && layer.shape?.shape === 'path' && layer.shape.pathAnchors?.length) {
      // Arbitrary path shapes remain vectors for every affine transform.
      const mapped = layer.shape.pathAnchors.map(a => {
        const [x, y] = map(a.x, a.y)
        const [ix, iy] = map(a.x + a.inX, a.y + a.inY)
        const [ox, oy] = map(a.x + a.outX, a.y + a.outY)
        return { ...a, x, y, inX: ix - x, inY: iy - y, outX: ox - x, outY: oy - y }
      })
      const pts = mapped.flatMap(a => [
        { x: a.x, y: a.y },
        { x: a.x + a.inX, y: a.y + a.inY },
        { x: a.x + a.outX, y: a.y + a.outY },
      ])
      const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x))
      const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y))
      layer.shape = {
        ...layer.shape,
        pathAnchors: mapped,
        x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY),
      }
      mutated = true
    } else if (baseKind === 'smart' && layer.source) {
      const s = Math.abs((sx + sy) / 2) || 0.01
      const t = layer.transform ?? { x: doc.width / 2, y: doc.height / 2, scale: 1, rotation: 0 }
      const [nx, ny] = map(t.x, t.y)
      if (t.quad || t.warp || shearX || shearY || sx < 0 || sy < 0 || Math.abs(sx - sy) > 1e-6) {
        const currentQuad = this.layerTransformQuad(id)
        const nextQuad = currentQuad?.map(p => {
          const [x, y] = map(p.x, p.y)
          return { x, y }
        }) as typeof t.quad
        layer.transform = {
          ...t,
          x: nx,
          y: ny,
          quad: nextQuad,
        }
      } else {
        layer.transform = {
          ...t,
          x: nx, y: ny,
          scale: Math.max(0.01, t.scale * s),
          rotation: t.rotation + rot,
        }
      }
      mutated = true
    } else if ((baseKind === 'text' || baseKind === 'shape') &&
        Math.abs(rot) < 0.002 && sx > 0 && sy > 0 &&
        (baseKind === 'shape' || Math.abs(sx - sy) < 1e-6) &&
        shearX === 0 && shearY === 0) {
      // spec scaling without rotation/flip: linear rect mapping. Shapes can
      // keep non-uniform scaling in their w/h spec; text only scales uniformly
      // (fontSize), so a stretched text layer rasterizes above.
      const [nx, ny] = map(r.x, r.y)
      if (baseKind === 'text' && layer.text) {
        layer.text = { ...layer.text, fontSize: Math.max(1, layer.text.fontSize * sy), x: Math.round(nx), y: Math.round(ny) }
      } else if (baseKind === 'shape' && layer.shape) {
        layer.shape = { ...layer.shape, x: Math.round(nx), y: Math.round(ny), w: r.w * sx, h: r.h * sy }
      }
      mutated = true
    } else {
      // raster bake (also the path for rotated/flipped/sheared text & shape
      // after rasterizing — specs carry no rotation field)
      if (baseKind === 'text' || baseKind === 'shape') {
        this.rasterizeLayer(id, { history: false, emit: false })
      }
      const l = this.layerById(id)!
      if (l.kind === 'raster' && l.canvas) {
        const src = l.canvas
        const hdr = l.hdrPixels
        // full alpha-bounds scan (content may be smaller than the canvas)
        const d = hdr ? null : getImageData(src).data
        let minX = src.width, minY = src.height, maxX = -1, maxY = -1
        for (let y = 0; y < src.height; y++) {
          const row = y * src.width
          for (let x = 0; x < src.width; x++) {
            const alpha = hdr ? hdr[(row + x) * 4 + 3] : d![(row + x) * 4 + 3]
            if (alpha > 0) {
              if (x < minX) minX = x; if (x > maxX) maxX = x
              if (y < minY) minY = y; if (y > maxY) maxY = y
            }
          }
        }
        if (maxX >= minX) {
          const bw = maxX - minX + 1, bh = maxY - minY + 1
          const bcx = minX + bw / 2, bcy = minY + bh / 2
          const ox = l.offsetX ?? 0, oy = l.offsetY ?? 0
          // content center in doc space → through the gesture map
          const [ncx, ncy] = map(ox + bcx, oy + bcy)
          // transformed content AABB (rotation/shear-aware), 2px AA margin
          let minTX = Infinity, minTY = Infinity, maxTX = -Infinity, maxTY = -Infinity
          for (const [cx, cy] of [[-bw / 2, -bh / 2], [bw / 2, -bh / 2], [bw / 2, bh / 2], [-bw / 2, bh / 2]]) {
            const hx = cx + shearX * cy
            const hy = shearY * cx + cy
            const tx = sx * hx * cos - sy * hy * sin
            const ty = sx * hx * sin + sy * hy * cos
            if (tx < minTX) minTX = tx; if (tx > maxTX) maxTX = tx
            if (ty < minTY) minTY = ty; if (ty > maxTY) maxTY = ty
          }
          const nw = Math.max(1, Math.ceil(maxTX - minTX) + 2)
          const nh = Math.max(1, Math.ceil(maxTY - minTY) + 2)
          if (hdr) {
            // Resample the authoritative scene-linear Float32 buffer directly
            // so highlights above 1 survive the affine transform.
            const hdrOut = affineHdrPixels(hdr, src.width, src.height, nw, nh, {
              sourceCenterX: bcx,
              sourceCenterY: bcy,
              rotationRadians: rot,
              scale: 1,
              scaleX: sx,
              scaleY: sy,
              shearX,
              shearY,
            })
            l.hdrPixels = hdrOut
            l.canvas = hdrFloat32ToPreviewCanvas(hdrOut, nw, nh, 'srgb')
            l._hdrPreviewBefore = null
          } else {
            const out = createCanvas(nw, nh)
            const c = ctx2d(out)
            c.imageSmoothingEnabled = true
            c.imageSmoothingQuality = 'high'
            c.translate(nw / 2, nh / 2)
            c.rotate(rot)
            c.scale(sx, sy)
            if (shearX || shearY) c.transform(1, shearY, shearX, 1, 0, 0)
            c.drawImage(src, -bcx, -bcy)
            l.canvas = out
          }
          l.offsetX = Math.round(ncx - nw / 2)
          l.offsetY = Math.round(ncy - nh / 2)
          mutated = true
        }
      }
    }

    if (!mutated) return

    // Layer masks are document-space assets. Transform them through the same
    // gesture map as the layer so masked edges stay attached to the content.
    if (layer.mask) {
      const maskOut = createCanvas(doc.width, doc.height)
      const mc = ctx2d(maskOut)
      mc.imageSmoothingEnabled = true
      mc.imageSmoothingQuality = 'high'
      mc.translate(ax, ay)
      mc.rotate(rot)
      mc.scale(sx, sy)
      if (shearX || shearY) mc.transform(1, shearY, shearX, 1, 0, 0)
      mc.drawImage(layer.mask, -ax, -ay)
      layer.mask = maskOut
      layer._mv++
    }

    // Vector masks stay vector/editable; every compound component follows
    // the identical affine map.
    if (layer.vectorMask) {
      layer.vectorMask = mapVectorMask(layer.vectorMask, a => {
        const [x, y] = map(a.x, a.y)
        const [ix, iy] = map(a.x + a.inX, a.y + a.inY)
        const [ox, oy] = map(a.x + a.outX, a.y + a.outY)
        return { ...a, x, y, inX: ix - x, inY: iy - y, outX: ox - x, outY: oy - y }
      })
      layer._mv++
    }

    layer._v++
    invalidateFlat(doc)
    if (opts?.skipHistory) {
      if (!opts.silent) this.emit()
      else this.requestRender()
      return
    }
    this.pushHistory('Free Transform')
    if (!opts?.silent) this.emit()
    else this.requestRender()
    const pct = Math.round((Math.abs((sx + sy) / 2)) * 100)
    const deg = Math.round((rot * 180) / Math.PI)
    this.ui?.toast(`Scaled to ${pct}%${deg ? ` · rotated ${deg}°` : ''}`, 'info')
  }

  // ================================================== clipboard (internal + system interop)

  private _clip: { canvas: HTMLCanvasElement; hdrPixels?: Float32Array | null; offsetX: number; offsetY: number; name: string; components?: number[] } | null = null

  /** Copy the active layer (or the merged composite with merged=true) to the
   *  internal clipboard AND the system clipboard (PNG). With an active
   *  selection, copies the selection region position-preserving so a paste
   *  lands exactly where it was. Raster layers keep their full canvas incl.
   *  off-canvas pixels. */
  copyLayer(merged = false): boolean {
    const doc = this.activeDoc
    if (!doc) { this.ui?.toast('No document open', 'error'); return false }
    let canvas: HTMLCanvasElement
    let hdrPixels: Float32Array | null = null
    let ox = 0, oy = 0, name = 'Layer'
    let copyComponents: number[] | undefined = undefined
    this.syncPendingHdrCanvasEdits(doc)
    if (merged) {
      const composite = compositeDocument(doc)
      if (doc.selection) {
        const bounds = doc.selection.bounds
        const x0 = clamp(Math.floor(bounds.x), 0, doc.width)
        const y0 = clamp(Math.floor(bounds.y), 0, doc.height)
        const x1 = clamp(Math.ceil(bounds.x + bounds.w), 0, doc.width)
        const y1 = clamp(Math.ceil(bounds.y + bounds.h), 0, doc.height)
        if (x1 <= x0 || y1 <= y0) return false
        canvas = createCanvas(x1 - x0, y1 - y0, canvasProfile(composite))
        const ctx = ctx2d(canvas)
        ctx.drawImage(composite, -x0, -y0)
        ctx.save()
        ctx.globalCompositeOperation = 'destination-in'
        ctx.drawImage(doc.selection.mask, -x0, -y0)
        ctx.restore()
        ox = x0; oy = y0
      } else {
        canvas = cloneCanvas(composite)
      }
      name = doc.name
    } else {
      const l = this.activeLayer
      if (!l || l.kind === 'adjustment') { this.ui?.toast('No pixel layer to copy — use Copy Merged (Ctrl+Shift+C)', 'error'); return false }
      // Channel target: only the targeted colour planes are copied; protected
      // planes are zeroed so a paste re-applies only those components.
      const target = doc.channelTarget ?? 'composite'
      copyComponents = target === 'composite' ? undefined : channelTargetComponents(target)
      if (doc.selection) {
        const b = doc.selection.bounds
        const x0 = clamp(Math.floor(b.x), 0, doc.width), y0 = clamp(Math.floor(b.y), 0, doc.height)
        const x1 = clamp(Math.ceil(b.x + b.w), 0, doc.width), y1 = clamp(Math.ceil(b.y + b.h), 0, doc.height)
        if (x1 - x0 < 1 || y1 - y0 < 1) { this.ui?.toast('The selection is empty', 'error'); return false }
        const src = this.layerCanvasDocSpace(l.id)
        if (!src) return false
        canvas = createCanvas(x1 - x0, y1 - y0)
        const ctx = ctx2d(canvas)
        ctx.drawImage(src, -x0, -y0)
        ctx.save()
        ctx.globalCompositeOperation = 'destination-in'
        ctx.drawImage(doc.selection.mask, -x0, -y0)
        if (l.kind === 'raster' && l.maskEnabled && l.mask) ctx.drawImage(l.mask, -x0, -y0)
        ctx.restore()
        if (copyComponents) {
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const d = img.data
          for (let i = 0; i < d.length; i += 4) {
            if (!copyComponents.includes(0)) d[i] = 0
            if (!copyComponents.includes(1)) d[i + 1] = 0
            if (!copyComponents.includes(2)) d[i + 2] = 0
          }
          ctx.putImageData(img, 0, 0)
        }
        if (l.kind === 'raster' && l.canvas && l.hdrPixels) {
          const region = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
          const selectionAlpha = this.selectionRegionAlpha(doc.selection.mask, region)
          const layerMaskAlpha = l.maskEnabled && l.mask &&
            l.mask.width === doc.width && l.mask.height === doc.height
            ? this.selectionRegionAlpha(l.mask, region) : undefined
          hdrPixels = splitHdrSelectionPixels(l.hdrPixels, l.canvas.width, l.canvas.height,
            Math.round(l.offsetX ?? 0), Math.round(l.offsetY ?? 0),
            region, selectionAlpha, false, layerMaskAlpha).pixels
          if (copyComponents && hdrPixels) {
            for (let i = 0; i < hdrPixels.length; i += 4) {
              if (!copyComponents.includes(0)) hdrPixels[i] = 0
              if (!copyComponents.includes(1)) hdrPixels[i + 1] = 0
              if (!copyComponents.includes(2)) hdrPixels[i + 2] = 0
            }
          }
        }
        ox = x0; oy = y0
        name = l.name
      } else if (l.kind === 'raster' && l.canvas) {
        canvas = cloneCanvas(l.canvas)
        hdrPixels = l.hdrPixels ? new Float32Array(l.hdrPixels) : null
        ox = l.offsetX ?? 0; oy = l.offsetY ?? 0
        name = l.name
        if (copyComponents) {
          const img = ctx2d(canvas).getImageData(0, 0, canvas.width, canvas.height)
          const d = img.data
          for (let i = 0; i < d.length; i += 4) {
            if (!copyComponents.includes(0)) d[i] = 0
            if (!copyComponents.includes(1)) d[i + 1] = 0
            if (!copyComponents.includes(2)) d[i + 2] = 0
          }
          ctx2d(canvas).putImageData(img, 0, 0)
          if (copyComponents && hdrPixels) {
            for (let i = 0; i < hdrPixels.length; i += 4) {
              if (!copyComponents.includes(0)) hdrPixels[i] = 0
              if (!copyComponents.includes(1)) hdrPixels[i + 1] = 0
              if (!copyComponents.includes(2)) hdrPixels[i + 2] = 0
            }
          }
        }
      } else {
        const p = prepareLayer(doc, l)
        if (!p) return false
        canvas = cloneCanvas(p)
        name = l.name
      }
    }
    this._clip = { canvas, hdrPixels, offsetX: ox, offsetY: oy, name, components: copyComponents }
    void this.writeSystemClipboard(canvas)
    return true
  }

  /** best-effort PNG export to the OS clipboard (needs a secure context +
   *  user gesture; failures are silent — the internal clipboard still works) */
  private async writeSystemClipboard(c: HTMLCanvasElement) {
    try {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return
      const blob = await canvasToBlob(c, 'image/png')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    } catch { /* not permitted — fine */ }
  }

  /** Copy + remove: with a selection the region is cut; without one a raster
   *  layer's pixels are cleared, non-raster layers are removed (content was
   *  copied and can be pasted back as a raster layer). */
  cutLayer(scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const l = this.activeLayer
    if (!doc || !l || l.locked) return false
    if (this.refuseLayerTargetScope('Cut Layer', l.id, scope)) return false
    if (l.kind !== 'raster' && this.refuseLayerStackMutation('Cut Layer', scope)) return false
    if (doc.selection && l.kind !== 'raster') {
      this.ui?.toast('Cutting selected pixels requires an unlocked raster layer', 'error')
      return false
    }
    if (!this.copyLayer(false)) return false
    if (l.kind === 'raster' && l.canvas) {
      const m = this.mutateLayerPixels(l.id, scope)
      if (m?.canvas) {
        if (doc.selection) {
          const region = this.selectedPixelRegion(doc, m)
          if (!region) return false
          if (m.hdrPixels) {
            const selected = this.selectionRegionAlpha(doc.selection.mask, region)
            const split = splitHdrSelectionPixels(m.hdrPixels, m.canvas.width, m.canvas.height,
              Math.round(m.offsetX ?? 0), Math.round(m.offsetY ?? 0), region, selected, true)
            if (split.remaining) {
              m.hdrPixels = split.remaining
              m.canvas = hdrFloat32ToPreviewCanvas(split.remaining, m.canvas.width, m.canvas.height, 'srgb')
              m._hdrPreviewBefore = null
            }
          } else {
            const ctx = ctx2d(m.canvas)
            ctx.save()
            ctx.globalCompositeOperation = 'destination-out'
            ctx.drawImage(doc.selection.mask, -Math.round(m.offsetX ?? 0), -Math.round(m.offsetY ?? 0))
            ctx.restore()
          }
        } else if (m.hdrPixels) {
          m.hdrPixels = new Float32Array(m.hdrPixels.length)
          m.canvas = hdrFloat32ToPreviewCanvas(m.hdrPixels, m.canvas.width, m.canvas.height, 'srgb')
          m._hdrPreviewBefore = null
        } else {
          ctx2d(m.canvas).clearRect(0, 0, m.canvas.width, m.canvas.height)
        }
        invalidateFlat(doc)
        this.pushHistory('Cut')
        this.emit()
      }
    } else {
      this.ui?.toast(`${l.name} cut to clipboard (paste restores it as a raster layer)`, 'info')
      this.deleteLayer(l.id, { scope })
    }
    return true
  }

  /** Paste the internal clipboard as a new raster layer ABOVE the active one,
   *  at its original position (raster clipboards keep off-canvas pixels).
   *  Empty internal clipboard → falls back to reading the system clipboard. */
  /** Paste Into creates a new editable raster layer masked by the current
   * selection, without baking the mask into 8-bit SDR pixels. */
  canPasteIntoSelection(): boolean {
    return !!this.activeDoc?.selection && (
      !!this._clip || (typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function')
    )
  }

  canPasteOutsideSelection(): boolean {
    return this.canPasteIntoSelection()
  }

  /** Paste Outside keeps the contents editable on an independently masked
   * raster layer, with mask alpha = 255 - current selection alpha. */
  pasteOutsideSelection(): boolean | Promise<boolean> {
    if (!this.canPasteOutsideSelection()) return false
    return this._clip ? this.pasteLayer(false, true) : this.pasteFromSystemClipboard(false, true)
  }

  private maskForPaste(selection: SelectionState, outside: boolean): HTMLCanvasElement {
    if (!outside) return cloneCanvas(selection.mask)
    const alpha = getMaskAlpha(selection.mask)
    return maskCanvasFromAlpha(invertMaskAlpha(alpha), selection.mask.width, selection.mask.height)
  }

  /** Use the internal high-bit-depth clipboard when available, or read an
   * image copied from another application when the internal clipboard is empty.
   * Only the external read is asynchronous; the established internal path
   * remains synchronous to avoid breaking existing shortcut consumers. */
  pasteIntoSelection(): boolean | Promise<boolean> {
    if (!this.canPasteIntoSelection()) return false
    return this._clip ? this.pasteLayer(true) : this.pasteFromSystemClipboard(true)
  }

  /** Explicit alternative to position-preserving Paste: center the copied
   * pixels within the active document without modifying clipboard offsets. */
  pasteAtCanvasCenter(): boolean | Promise<boolean> {
    return this._clip ? this.pasteLayer(false, false, true) : this.pasteFromSystemClipboard(false)
  }

  pasteLayer(
    intoSelection = false,
    outsideSelection = false,
    center = false,
    scope: LayerStackScope = 'view',
  ): boolean {
    const doc = this.activeDoc
    if (!doc) { this.ui?.toast('Open or create a document first', 'error'); return false }
    const clip = this._clip
    if ((intoSelection || outsideSelection) && !doc.selection) return false
    if (!clip) {
      if (!intoSelection) void this.pasteFromSystemClipboard()
      return false
    }
    if (doc.activeLayerId && this.refuseLayerTargetScope('Paste Layer', doc.activeLayerId, scope)) return false
    const layer = newLayer('raster', `${clip.name} copy`, doc.width, doc.height)
    this.assignLayerToActiveArtboard(layer, doc)
    layer.canvas = cloneCanvas(clip.canvas)
    layer.offsetX = center ? Math.round((doc.width - layer.canvas.width) / 2) : clip.offsetX
    layer.offsetY = center ? Math.round((doc.height - layer.canvas.height) / 2) : clip.offsetY
    if (doc.workingBitDepth === 32) {
      const expected = layer.canvas.width * layer.canvas.height * 4
      layer.hdrPixels = clip.hdrPixels && clip.hdrPixels.length === expected
        ? new Float32Array(clip.hdrPixels) : hdrPixelsFromCanvas(layer.canvas)
      layer.hdrColorSpace = 'linear-srgb'
      layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, layer.canvas.width, layer.canvas.height, 'srgb')
      layer._hdrPreviewBefore = null
    }
    if (intoSelection || outsideSelection) {
      // Mask is detached from the user's live selection. Paste Outside uses
      // the alpha complement, retaining partially selected feathered edges.
      layer.mask = this.maskForPaste(doc.selection!, outsideSelection)
      layer.maskEnabled = true
      layer._mv++
    }
    const idx = doc.layers.findIndex(x => x.id === doc.activeLayerId)
    doc.layers.splice(idx + 1, 0, layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    invalidateFlat(doc)
    this.pushHistory(outsideSelection ? 'Paste Outside Selection'
      : intoSelection ? 'Paste Into Selection'
      : center ? 'Paste at Canvas Center' : 'Paste', doc)
    this.emit()
    return true
  }

  /** Read an image copied from another app, and optionally paste it through
   *  a separate non-destructive mask from the selection at invocation time.
   *  The destination document is captured before the asynchronous browser read
   *  so a tab switch cannot unexpectedly paste into another document. */
  async pasteFromSystemClipboard(intoSelection = false, outsideSelection = false): Promise<boolean> {
    const doc = this.activeDoc
    if (!doc || ((intoSelection || outsideSelection) && !doc.selection)) return false
    const selection = intoSelection || outsideSelection ? this.cloneHistorySelection(doc.selection) : null
    const originalWidth = doc.width, originalHeight = doc.height
    const sourceArtboardId = doc.activeArtboardId ?? null
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.read) {
        this.ui?.toast('System image clipboard is unavailable', 'info')
        return false
      }
      const items = await navigator.clipboard.read()
      for (const item of items) {
        const type = item.types.find(t => t.startsWith('image/'))
        if (!type) continue
        const blob = await item.getType(type)
        const img = await createImageBitmap(blob)
        try {
          if (this.activeDoc !== doc || !this.docs.includes(doc) ||
              (doc.activeArtboardId ?? null) !== sourceArtboardId ||
              doc.width !== originalWidth || doc.height !== originalHeight) {
            this.ui?.toast('Clipboard paste cancelled because the document or branch changed', 'info')
            return false
          }
          const canvas = createCanvas(img.width, img.height)
          ctx2d(canvas).drawImage(img, 0, 0)
          if (!intoSelection && !outsideSelection) {
            // Keep ordinary external Paste centered, matching the existing
            // behavior, including its independent History entry.
            const pasted = this.addLayerFromCanvas(canvas, 'Pasted Image', { aboveActive: true })
            if (!pasted) return false
          } else {
            if (!selection || selection.mask.width !== doc.width ||
                selection.mask.height !== doc.height) return false
            const layer = newLayer('raster', 'Pasted Image', doc.width, doc.height)
            this.assignLayerToActiveArtboard(layer, doc)
            layer.canvas = canvas
            // Paste Into centers over the selected area. Paste Outside uses
            // the document center because its visible region may be disjoint.
            layer.offsetX = outsideSelection ? Math.round((doc.width - img.width) / 2)
              : Math.round(selection.bounds.x + (selection.bounds.w - img.width) / 2)
            layer.offsetY = outsideSelection ? Math.round((doc.height - img.height) / 2)
              : Math.round(selection.bounds.y + (selection.bounds.h - img.height) / 2)
            layer.mask = this.maskForPaste(selection, outsideSelection)
            layer.maskEnabled = true
            layer._mv++
            if (doc.workingBitDepth === 32) {
              layer.hdrPixels = hdrPixelsFromCanvas(canvas)
              layer.hdrColorSpace = 'linear-srgb'
              layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, img.width, img.height, 'srgb')
              layer._hdrPreviewBefore = null
            }
            const index = doc.layers.findIndex(layer => layer.id === doc.activeLayerId)
            doc.layers.splice(index + 1, 0, layer)
            doc.activeLayerId = layer.id
            doc.selectedLayerIds = [layer.id]
            invalidateFlat(doc)
            this.pushHistory(outsideSelection ? 'Paste Outside Selection' : 'Paste Into Selection', doc)
            this.emit()
          }
          this.ui?.toast(outsideSelection ? 'Pasted image outside selection'
            : intoSelection ? 'Pasted image into selection' : 'Pasted from system clipboard', 'success')
          return true
        } finally {
          img.close()
        }
      }
      this.ui?.toast('The clipboard has no image', 'info')
    } catch {
      this.ui?.toast('Could not read or decode the image clipboard', 'error')
    }
    return false
  }

  // smart filters
  addSmartFilter(id: string, type: FilterType, params: Record<string, any>, scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer || layer.locked || layer.kind === 'adjustment') return
    if (this.refuseLayerTargetScope('Smart Filter', id, scope)) return
    if (this.refusePartialChannelTarget(`${filterLabel(type)} filters`)) return
    // Runtime scripting/action imports can supply names that evade TS enums.
    // Do not persist unknown Smart Filter nodes or append phantom History.
    if (!imageOps.FILTERS[type]) {
      this.ui?.toast(`Unknown filter: ${String(type)}`, 'error')
      return
    }
    if (layer.kind !== 'smart') {
      this.applyFilterToLayer(id, type, params, scope)
      return
    }
    layer.smartFilters.push({ id: uid(), type, params: structuredClone(params), enabled: true })
    layer._v++
    invalidateFlat(doc)
    this.pushHistory(`Smart Filter: ${filterLabel(type)}`, doc)
    this.rememberLastFilter(doc, type, params)
    this.recordStep({ op: 'applyFilter', args: { layerId: id, type, params: structuredClone(params) }, label: filterLabel(type) })
    this.emit()
  }

  updateSmartFilter(layerId: string, filterId: string, params: Record<string, any>,
    expectedDoc?: PsDocument | null, restorePreview = false): boolean {
    const doc = expectedDoc ?? this.activeDoc
    if (!doc || !this.docs.includes(doc)) return false
    const layer = doc.layers.find(item => item.id === layerId)
    // Explicit preview rollback may restore an earlier value even when the
    // user locked the layer while the dialog was open.
    if (!layer || (layer.locked && !restorePreview)) return false
    const sf = layer.smartFilters.find(f => f.id === filterId)
    if (!sf || JSON.stringify(sf.params) === JSON.stringify(params)) return false
    sf.params = structuredClone(params)
    layer._v++
    invalidateFlat(doc)
    this.emit() // preview updates are not independent History entries
    return true
  }

  removeSmartFilter(layerId: string, filterId: string, scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked || !layer.smartFilters.some(f => f.id === filterId)) return
    if (this.refuseLayerTargetScope('Remove Smart Filter', layerId, scope)) return
    layer.smartFilters = layer.smartFilters.filter(f => f.id !== filterId)
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Delete Smart Filter')
    this.emit()
  }

  toggleSmartFilter(layerId: string, filterId: string, scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked) return
    if (this.refuseLayerTargetScope('Toggle Smart Filter', layerId, scope)) return
    const sf = layer.smartFilters.find(f => f.id === filterId)
    if (!sf) return
    sf.enabled = !sf.enabled
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Toggle Smart Filter')
    this.emit()
  }

  // ================================================== paths
  addSavedPaths(paths: Array<Omit<SavedPath, 'id'> & { id?: string }>, label = 'New Paths'): SavedPath[] {
    const doc = this.activeDoc
    if (!doc || !paths.length) return []
    const baseIndex = doc.savedPaths?.length ?? 0
    const made: SavedPath[] = paths.map((path, index) => ({
      id: path.id || uid(),
      name: path.name || `Path ${baseIndex + index + 1}`,
      anchors: path.anchors.map((a: PathAnchor) => ({ ...a })),
      closed: !!path.closed,
      visible: path.visible !== false,
    }))
    doc.savedPaths = [...(doc.savedPaths ?? []), ...made]
    this.pushHistory(label)
    this.emit()
    return made
  }

  addSavedPath(path: Omit<SavedPath, 'id'> & { id?: string }, label = 'New Path'): SavedPath | null {
    return this.addSavedPaths([path], label)[0] ?? null
  }

  updateSavedPath(id: string, patch: Partial<Omit<SavedPath, 'id' | 'anchors'>> & { anchors?: PathAnchor[] }, label = 'Edit Path') {
    const doc = this.activeDoc
    if (!doc) return
    const paths = doc.savedPaths ?? []
    const i = paths.findIndex(p => p.id === id)
    if (i < 0) return
    const next = paths.slice()
    next[i] = {
      ...next[i],
      ...patch,
      anchors: patch.anchors ? patch.anchors.map(a => ({ ...a })) : next[i].anchors.map(a => ({ ...a })),
    }
    doc.savedPaths = next
    this.pushHistory(label)
    this.emit()
  }

  duplicateSavedPath(id: string): SavedPath | null {
    const doc = this.activeDoc
    const src = doc?.savedPaths?.find(p => p.id === id)
    if (!doc || !src) return null
    return this.addSavedPath({
      name: `${src.name} copy`,
      anchors: src.anchors.map(a => ({ ...a })),
      closed: src.closed,
      visible: src.visible,
    }, 'Duplicate Path')
  }

  deleteSavedPath(id: string) {
    const doc = this.activeDoc
    if (!doc?.savedPaths?.some(p => p.id === id)) return
    doc.savedPaths = doc.savedPaths.filter(p => p.id !== id)
    this.pushHistory('Delete Path')
    this.emit()
  }

  savedPathToSelection(id: string, mode: SelectionCombine = 'new') {
    const doc = this.activeDoc
    const path = doc?.savedPaths?.find(p => p.id === id)
    if (!doc || !path || path.anchors.length < 2) return
    const mask = createCanvas(doc.width, doc.height)
    const c = ctx2d(mask)
    const a = path.anchors
    c.fillStyle = '#fff'
    c.beginPath()
    c.moveTo(a[0].x, a[0].y)
    for (let i = 1; i < a.length; i++) {
      const p0 = a[i - 1], p1 = a[i]
      c.bezierCurveTo(
        p0.x + p0.outX, p0.y + p0.outY,
        p1.x + p1.inX, p1.y + p1.inY,
        p1.x, p1.y,
      )
    }
    if (path.closed && a.length >= 2) {
      const p0 = a[a.length - 1], p1 = a[0]
      c.bezierCurveTo(
        p0.x + p0.outX, p0.y + p0.outY,
        p1.x + p1.inX, p1.y + p1.inY,
        p1.x, p1.y,
      )
      c.closePath()
    }
    c.fill()
    this.setSelectionMask(mask, mode, 'Path Selection')
  }

  savedPathToShapeLayer(
    pathId: string,
    style: { fill?: string | null; stroke?: string | null; strokeWidth?: number } = {},
  ): Layer | null {
    const doc = this.activeDoc
    const path = doc?.savedPaths?.find(p => p.id === pathId)
    if (!doc || !path || path.anchors.length < 2) return null
    const pts = path.anchors.flatMap(a => [
      { x: a.x, y: a.y },
      { x: a.x + a.inX, y: a.y + a.inY },
      { x: a.x + a.outX, y: a.y + a.outY },
    ])
    const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x))
    const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y))
    const layer = this.addShapeLayer({
      shape: 'path',
      x: minX, y: minY,
      w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY),
      radius: 0,
      fill: style.fill ?? (path.closed ? '#e8a33d' : null),
      fillOpacity: 100,
      stroke: style.stroke ?? '#ffffff',
      strokeWidth: style.strokeWidth ?? 2,
      strokeOpacity: 100,
      strokeAlign: 'center',
      lineCap: 'round',
      dash: 'solid',
      sides: 5,
      starInset: 45,
      pathAnchors: path.anchors.map(a => ({ ...a })),
      pathClosed: path.closed,
    })
    if (layer) layer.name = path.name
    return layer
  }

  /** Divide selected editable Shape layers into independently editable planar
   *  face layers. The source layers remain untouched; the topmost selected
   *  shape supplies the result appearance. */
  divideShapeLayers(layerIds: string[], faceIndices?: number[], scope: LayerStackScope = 'view'): Layer[] {
    const doc = this.activeDoc
    if (!doc) return []
    const ids = new Set(layerIds)
    const requested = doc.layers.filter(layer => ids.has(layer.id))
    if (!ids.size || requested.length !== ids.size) {
      this.ui?.toast('Divide requires one or more unlocked editable Shape layers', 'error')
      return []
    }
    const sources = this.layersForScopeRequest(doc, layerIds, scope)
    if (sources.length !== ids.size || sources.some(layer =>
      layer.kind !== 'shape' || !layer.shape || layer.locked,
    )) {
      this.ui?.toast('Divide requires one or more unlocked editable Shape layers', 'error')
      return []
    }
    if (new Set(sources.map(layer => layer.artboardId)).size > 1) {
      this.ui?.toast('Divide requires operands with the same artboard ownership', 'error')
      return []
    }
    if (sources.some(layer => layer.vectorMask?.paths && layer.vectorMask.paths.length > 1)) {
      this.ui?.toast('Divide does not yet accept nested compound masks; divide the source paths first', 'error')
      return []
    }
    const contours = sources.map(layer => {
      const masked = layer.vectorMask?.enabled !== false && !!layer.vectorMask
      const anchors = masked
        ? (layer.vectorMask!.paths?.[0]?.anchors ?? layer.vectorMask!.anchors).map(anchor => ({ ...anchor }))
        : shapeSpecToClosedAnchors(layer.shape!)
      const closed = masked
        ? (layer.vectorMask!.paths?.[0]?.closed ?? layer.vectorMask!.closed)
        : layer.shape!.shape === 'line' ? false
          : layer.shape!.shape === 'path' ? !!layer.shape!.pathClosed : true
      return anchors ? { anchors, closed } : null
    })
    if (contours.some(contour => !contour || !contour.closed || contour.anchors.length < 3)) {
      this.ui?.toast('Divide needs closed shapes with at least three anchors', 'error')
      return []
    }
    const result = extractShapeBuilderFaces(contours as Array<{ anchors: PathAnchor[]; closed: boolean }>, { tolerance: 0.75 })
    if (!result || !result.faces.length) {
      this.ui?.toast('Could not safely divide these contours. Try simpler, non-overlapping geometry.', 'error')
      return []
    }
    const style = sources[sources.length - 1]
    const appearance = style.shape!
    const fill = appearance.fill ?? appearance.stroke ?? '#e8a33d'
    const fillOpacity = appearance.fill
      ? (appearance.fillOpacity ?? 100)
      : appearance.stroke ? (appearance.strokeOpacity ?? 100) : 100
    const created: Layer[] = []
    const chosenFaces = faceIndices ? result.faces.filter((_, index) => faceIndices.includes(index)) : result.faces
    if (!chosenFaces.length) return []
    const toAnchors = (points: Array<{ x: number; y: number }>): PathAnchor[] =>
      points.map(point => ({ x: point.x, y: point.y, inX: 0, inY: 0, outX: 0, outY: 0, pair: true }))
    chosenFaces.forEach((face, index) => {
      const xs = face.points.map(point => point.x), ys = face.points.map(point => point.y)
      const minX = Math.min(...xs), minY = Math.min(...ys)
      const maxX = Math.max(...xs), maxY = Math.max(...ys)
      const layer = newLayer('shape', `Divide Face ${index + 1}`, doc.width, doc.height)
      layer.artboardId = style.artboardId
      const outerAnchors = toAnchors(face.points)
      if (face.holes?.length) {
        // A single path shape cannot describe an annulus. Use the same
        // compound vector-mask model as Pathfinder so enclosed regions stay
        // open instead of duplicating the nested face.
        const paths = [
          { anchors: outerAnchors, closed: true, op: 'add' as const },
          ...face.holes.map(hole => ({ anchors: toAnchors(hole), closed: true, op: 'subtract' as const })),
        ]
        layer.shape = {
          shape: 'rect', x: 0, y: 0, w: doc.width, h: doc.height, radius: 0,
          fill, fillOpacity, stroke: null, strokeWidth: 0, strokeOpacity: 100,
          strokeAlign: 'center', lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
        }
        layer.vectorMask = {
          anchors: outerAnchors.map(anchor => ({ ...anchor })),
          closed: true,
          enabled: true,
          paths,
        }
      } else {
        layer.shape = {
          shape: 'path', x: minX, y: minY, w: maxX - minX, h: maxY - minY, radius: 0,
          fill, fillOpacity, stroke: null, strokeWidth: 0, strokeOpacity: 100,
          strokeAlign: 'center', lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
          pathClosed: true,
          pathAnchors: outerAnchors,
        }
      }
      layer.opacity = style.opacity
      layer.blendMode = style.blendMode
      layer.fx = style.fx ? structuredClone(style.fx) : null
      created.push(layer)
    })
    doc.layers.push(...created)
    doc.activeLayerId = created[created.length - 1].id
    doc.selectedLayerIds = created.map(layer => layer.id)
    invalidateFlat(doc)
    this.pushHistory(faceIndices ? `Build ${created.length} Shape Builder Regions` : `Divide Shapes into ${created.length} Faces`)
    this.emit()
    return created
  }


  /** Trim selected shapes into non-overlapping editable pieces. Each atomic
   * face is assigned to the uppermost selected source covering it; source
   * layers are retained and the generated pieces inherit that source's style. */
  trimShapeLayers(layerIds: string[], scope: LayerStackScope = 'view'): Layer[] {
    const doc = this.activeDoc
    if (!doc) return []
    const ids = new Set(layerIds)
    const requested = doc.layers.filter(layer => ids.has(layer.id))
    if (requested.length !== ids.size) {
      this.ui?.toast('Trim requires at least two unlocked editable Shape layers', 'error')
      return []
    }
    const sources = this.layersForScopeRequest(doc, layerIds, scope)
    if (sources.length !== ids.size || sources.length < 2 || sources.some(layer =>
      layer.kind !== 'shape' || !layer.shape || layer.locked,
    )) {
      this.ui?.toast('Trim requires at least two unlocked editable Shape layers', 'error')
      return []
    }
    if (new Set(sources.map(layer => layer.artboardId)).size > 1) {
      this.ui?.toast('Trim requires operands with the same artboard ownership', 'error')
      return []
    }
    if (sources.some(layer => !layer.shape?.fill || (layer.shape.fillOpacity ?? 100) <= 0)) {
      this.ui?.toast('Trim currently requires visible filled shapes; stroke-only or transparent-fill shapes are not supported', 'error')
      return []
    }
    const sourceIndices = sources.map(layer => doc.layers.indexOf(layer))
    if (sourceIndices.some((index, i) => i > 0 && index !== sourceIndices[i - 1] + 1)) {
      this.ui?.toast('Trim currently requires the selected Shape layers to be adjacent in the layer stack', 'error')
      return []
    }
    if (sources.some(layer => layer.vectorMask?.paths && layer.vectorMask.paths.length > 1)) {
      this.ui?.toast('Trim does not yet accept nested compound masks; simplify the source paths first', 'error')
      return []
    }
    const contours = sources.map(layer => {
      const masked = layer.vectorMask?.enabled !== false && !!layer.vectorMask
      const anchors = masked
        ? (layer.vectorMask!.paths?.[0]?.anchors ?? layer.vectorMask!.anchors).map(anchor => ({ ...anchor }))
        : shapeSpecToClosedAnchors(layer.shape!)
      const closed = masked
        ? (layer.vectorMask!.paths?.[0]?.closed ?? layer.vectorMask!.closed)
        : layer.shape!.shape === 'line' ? false
          : layer.shape!.shape === 'path' ? !!layer.shape!.pathClosed : true
      return anchors ? { anchors, closed } : null
    })
    if (contours.some(contour => !contour || !contour.closed || contour.anchors.length < 3)) {
      this.ui?.toast('Trim needs closed shapes with at least three anchors', 'error')
      return []
    }
    const topology = extractShapeBuilderFaces(contours as Array<{ anchors: PathAnchor[]; closed: boolean }>, { tolerance: 0.75 })
    if (!topology || !topology.faces.length) {
      this.ui?.toast('Could not safely trim these contours. Try simpler geometry.', 'error')
      return []
    }
    const toAnchors = (points: Array<{ x: number; y: number }>): PathAnchor[] =>
      points.map(point => ({ x: point.x, y: point.y, inX: 0, inY: 0, outX: 0, outY: 0, pair: true }))
    const created: Layer[] = []
    for (const [index, face] of topology.faces.entries()) {
      // doc.layers is bottom-to-top; the last covering source is visually topmost.
      const ownerIndex = face.sourceIndices[face.sourceIndices.length - 1]
      const owner = sources[ownerIndex]
      if (!owner?.shape) continue
      const appearance = owner.shape
      const fill = appearance.fill ?? appearance.stroke ?? '#e8a33d'
      const fillOpacity = appearance.fill
        ? (appearance.fillOpacity ?? 100)
        : appearance.stroke ? (appearance.strokeOpacity ?? 100) : 100
      const anchors = toAnchors(face.points)
      const xs = face.points.map(point => point.x), ys = face.points.map(point => point.y)
      const layer = newLayer('shape', `Trim — ${owner.name} — ${index + 1}`, doc.width, doc.height)
      layer.artboardId = owner.artboardId
      if (face.holes?.length) {
        layer.shape = {
          shape: 'rect', x: 0, y: 0, w: doc.width, h: doc.height, radius: 0,
          fill, fillOpacity, stroke: appearance.stroke ?? null,
          strokeWidth: appearance.strokeWidth ?? 0,
          strokeOpacity: appearance.strokeOpacity ?? 100,
          strokeAlign: appearance.strokeAlign ?? 'center',
          lineCap: appearance.lineCap ?? 'round', dash: appearance.dash ?? 'solid', sides: 5, starInset: 45,
        }
        layer.vectorMask = {
          anchors: anchors.map(anchor => ({ ...anchor })), closed: true, enabled: true,
          paths: [
            { anchors, closed: true, op: 'add' },
            ...face.holes.map(hole => ({ anchors: toAnchors(hole), closed: true, op: 'subtract' as const })),
          ],
        }
      } else {
        layer.shape = {
          shape: 'path', x: Math.min(...xs), y: Math.min(...ys),
          w: Math.max(1, Math.max(...xs) - Math.min(...xs)),
          h: Math.max(1, Math.max(...ys) - Math.min(...ys)), radius: 0,
          fill, fillOpacity, stroke: appearance.stroke ?? null,
          strokeWidth: appearance.strokeWidth ?? 0,
          strokeOpacity: appearance.strokeOpacity ?? 100,
          strokeAlign: appearance.strokeAlign ?? 'center',
          lineCap: appearance.lineCap ?? 'round', dash: appearance.dash ?? 'solid', sides: 5, starInset: 45,
          pathClosed: true, pathAnchors: anchors,
        }
      }
      layer.opacity = owner.opacity
      layer.blendMode = owner.blendMode
      layer.fx = owner.fx ? structuredClone(owner.fx) : null
      created.push(layer)
    }
    if (!created.length) return []
    // Keep originals available for editing, but hide them so translucent fills,
    // strokes and effects are not composited a second time beneath the trimmed output.
    const insertAt = sourceIndices[0]
    for (const source of sources) source.visible = false
    doc.layers.splice(insertAt, 0, ...created)
    doc.activeLayerId = created[created.length - 1].id
    doc.selectedLayerIds = created.map(layer => layer.id)
    invalidateFlat(doc)
    this.pushHistory(`Trim Shapes into ${created.length} Editable Pieces`)
    this.emit()
    return created
  }


  /** Merge overlapping or adjacent shapes only when their appearance is
   * identical, producing one editable union mask without internal seams. */
  mergeShapeLayers(layerIds: string[], scope: LayerStackScope = 'view'): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const ids = new Set(layerIds)
    const requested = doc.layers.filter(layer => ids.has(layer.id))
    if (requested.length !== ids.size) {
      this.ui?.toast('Merge requires at least two unlocked editable Shape layers', 'error')
      return null
    }
    const sources = this.layersForScopeRequest(doc, layerIds, scope)
    if (sources.length !== ids.size || sources.length < 2 || sources.some(layer =>
      layer.kind !== 'shape' || !layer.shape || layer.locked,
    )) {
      this.ui?.toast('Merge requires at least two unlocked editable Shape layers', 'error')
      return null
    }
    if (new Set(sources.map(layer => layer.artboardId)).size > 1) {
      this.ui?.toast('Merge requires operands with the same artboard ownership', 'error')
      return null
    }
    if (sources.some(layer => !layer.shape?.fill || (layer.shape.fillOpacity ?? 100) <= 0)) {
      this.ui?.toast('Merge currently requires visible filled shapes; stroke-only or transparent-fill shapes are not supported', 'error')
      return null
    }
    const sourceIndices = sources.map(layer => doc.layers.indexOf(layer))
    if (sourceIndices.some((index, i) => i > 0 && index !== sourceIndices[i - 1] + 1)) {
      this.ui?.toast('Merge currently requires the selected Shape layers to be adjacent in the layer stack', 'error')
      return null
    }
    const appearanceKey = (layer: Layer) => JSON.stringify({
      fill: layer.shape?.fill ?? null,
      fillOpacity: layer.shape?.fillOpacity ?? 100,
      stroke: layer.shape?.stroke ?? null,
      strokeWidth: layer.shape?.strokeWidth ?? 0,
      strokeOpacity: layer.shape?.strokeOpacity ?? 100,
      strokeAlign: layer.shape?.strokeAlign ?? 'center',
      lineCap: layer.shape?.lineCap ?? 'round',
      dash: layer.shape?.dash ?? 'solid',
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      fx: layer.fx ?? null,
    })
    if (sources.some(layer => appearanceKey(layer) !== appearanceKey(sources[0]))) {
      this.ui?.toast('Merge combines shapes with matching appearance only. Make their fill, stroke, opacity, blend mode and effects match first.', 'error')
      return null
    }
    if (sources.some(layer => layer.vectorMask?.paths && layer.vectorMask.paths.length > 1)) {
      this.ui?.toast('Merge does not yet accept nested compound masks; simplify the source paths first', 'error')
      return null
    }
    const paths = sources.map(layer => ({
      anchors: layer.vectorMask?.enabled !== false && layer.vectorMask
        ? (layer.vectorMask.paths?.[0]?.anchors ?? layer.vectorMask.anchors).map(anchor => ({ ...anchor }))
        : shapeSpecToClosedAnchors(layer.shape!),
      closed: layer.vectorMask?.enabled !== false && layer.vectorMask
        ? (layer.vectorMask.paths?.[0]?.closed ?? layer.vectorMask.closed)
        : layer.shape?.shape === 'line' ? false : (layer.shape?.shape === 'path' ? !!layer.shape.pathClosed : true),
    }))
    if (paths.some(path => !path.closed || !path.anchors || path.anchors.length < 3)) {
      this.ui?.toast('Merge needs closed shapes with at least three anchors', 'error')
      return null
    }
    const vectorMask = buildCompoundVectorMask(paths as Array<{ anchors: PathAnchor[]; closed: boolean }>, 'union')
    if (!vectorMask) {
      this.ui?.toast('The selected shapes do not contain valid merge geometry', 'error')
      return null
    }
    const top = sources[sources.length - 1]
    const appearance = top.shape!
    const layer = newLayer('shape', `${top.name} — Pathfinder Merge`, doc.width, doc.height)
    layer.artboardId = top.artboardId
    layer.shape = {
      shape: 'rect', x: 0, y: 0, w: doc.width, h: doc.height, radius: 0,
      fill: appearance.fill ?? appearance.stroke ?? '#e8a33d',
      fillOpacity: appearance.fill
        ? (appearance.fillOpacity ?? 100)
        : appearance.stroke ? (appearance.strokeOpacity ?? 100) : 100,
      stroke: appearance.stroke ?? null,
      strokeWidth: appearance.strokeWidth ?? 0,
      strokeOpacity: appearance.strokeOpacity ?? 100,
      strokeAlign: appearance.strokeAlign ?? 'center',
      lineCap: appearance.lineCap ?? 'round',
      dash: appearance.dash ?? 'solid', sides: 5, starInset: 45,
    }
    layer.canvas = null
    layer.vectorMask = vectorMask
    layer.opacity = top.opacity
    layer.blendMode = top.blendMode
    layer.fx = top.fx ? structuredClone(top.fx) : null
    // Retain originals for recovery/editing without drawing them beneath the union.
    const insertAt = sourceIndices[0]
    for (const source of sources) source.visible = false
    doc.layers.splice(insertAt, 0, layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    invalidateFlat(doc)
    this.pushHistory('Pathfinder Merge')
    this.emit()
    return layer
  }

  /** Convert selected closed Shape layers into one editable Live Paint object.
   * Every bounded face retains independent vector fill data; source layers are
   * kept hidden below the result so the original geometry remains recoverable. */
  createVectorLivePaint(layerIds: string[], scope: LayerStackScope = 'view'): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const ids = new Set(layerIds)
    const requested = doc.layers.filter(layer => ids.has(layer.id))
    if (requested.length !== ids.size) {
      this.ui?.toast('Live Paint requires at least two unlocked editable Shape layers', 'error')
      return null
    }
    const sources = this.layersForScopeRequest(doc, layerIds, scope)
    if (sources.length !== ids.size || sources.length < 2 || sources.some(layer =>
      layer.kind !== 'shape' || !layer.shape || layer.locked,
    )) {
      this.ui?.toast('Live Paint requires at least two unlocked editable Shape layers', 'error')
      return null
    }
    if (new Set(sources.map(layer => layer.artboardId)).size > 1) {
      this.ui?.toast('Live Paint requires operands with the same artboard ownership', 'error')
      return null
    }
    if (sources.some(layer => !layer.shape?.fill || (layer.shape.fillOpacity ?? 100) <= 0 ||
      !/^#[0-9a-f]{6}$/i.test(layer.shape.fill))) {
      this.ui?.toast('Live Paint currently requires visible shapes with solid HEX fill colors', 'error')
      return null
    }
    const sourceIndices = sources.map(layer => doc.layers.indexOf(layer))
    if (sourceIndices.some((index, i) => i > 0 && index !== sourceIndices[i - 1] + 1)) {
      this.ui?.toast('Live Paint requires adjacent selected layers to preserve compositing order', 'error')
      return null
    }
    if (sources.some(layer => layer.opacity !== 100 || layer.blendMode !== 'normal' || layer.fx ||
      (layer.shape!.fillOpacity ?? 100) !== 100 || layer.artboardId !== sources[0].artboardId ||
      layer.mask || layer.clipped ||
      (layer.shape!.stroke && layer.shape!.strokeAlign && layer.shape!.strokeAlign !== 'center'))) {
      this.ui?.toast('Live Paint currently requires fully opaque normal-blend fills, no layer effects/masks/clipping, and centered vector strokes', 'error')
      return null
    }
    if (sources.some(layer => layer.vectorMask?.paths && layer.vectorMask.paths.length > 1)) {
      this.ui?.toast('Live Paint does not yet accept nested compound masks; simplify the source paths first', 'error')
      return null
    }
    const contours = sources.map(layer => {
      const masked = layer.vectorMask?.enabled !== false && !!layer.vectorMask
      const anchors = masked
        ? (layer.vectorMask!.paths?.[0]?.anchors ?? layer.vectorMask!.anchors).map(anchor => ({ ...anchor }))
        : shapeSpecToClosedAnchors(layer.shape!)
      const closed = masked
        ? (layer.vectorMask!.paths?.[0]?.closed ?? layer.vectorMask!.closed)
        : layer.shape!.shape === 'line' ? false
          : layer.shape!.shape === 'path' ? !!layer.shape!.pathClosed : true
      return anchors ? { anchors, closed } : null
    })
    if (contours.some(contour => !contour || !contour.closed || contour.anchors.length < 3)) {
      this.ui?.toast('Live Paint needs closed shapes with at least three anchors', 'error')
      return null
    }
    const topology = extractShapeBuilderFaces(contours as Array<{ anchors: PathAnchor[]; closed: boolean }>, { tolerance: 0.75 })
    if (!topology || !topology.faces.length) {
      this.ui?.toast('Could not safely build Live Paint regions from these contours', 'error')
      return null
    }
    const toAnchors = (points: Array<{ x: number; y: number }>): PathAnchor[] =>
      points.map(point => ({ x: point.x, y: point.y, inX: 0, inY: 0, outX: 0, outY: 0, pair: true }))
    const regions = topology.faces.map(face => {
      const ownerIndex = face.sourceIndices[face.sourceIndices.length - 1]
      const owner = sources[ownerIndex]!
      return {
        id: uid(),
        anchors: toAnchors(face.points),
        holes: face.holes?.map(toAnchors),
        fill: owner.shape!.fill!,
        opacity: owner.shape!.fillOpacity ?? 100,
        sourceIndices: [...face.sourceIndices],
      }
    })
    const boundaries = sources.map((source, index) => ({
      anchors: contours[index]!.anchors.map(anchor => ({ ...anchor })),
      closed: true,
      stroke: source.shape!.stroke,
      strokeWidth: source.shape!.strokeWidth,
      strokeOpacity: source.shape!.strokeOpacity ?? 100,
      lineCap: source.shape!.lineCap ?? 'round',
      dash: source.shape!.dash ?? 'solid',
      dashLength: source.shape!.dashLength,
      gapLength: source.shape!.gapLength,
    }))
    const top = sources[sources.length - 1]
    const paintAnchors = [
      ...regions.flatMap(region => [...region.anchors, ...(region.holes ?? []).flat()]),
      ...boundaries.flatMap(boundary => boundary.anchors),
    ]
    const paintPoints = paintAnchors.flatMap(anchor => [
      { x: anchor.x, y: anchor.y },
      { x: anchor.x + anchor.inX, y: anchor.y + anchor.inY },
      { x: anchor.x + anchor.outX, y: anchor.y + anchor.outY },
    ])
    const minX = Math.min(...paintPoints.map(point => point.x)), maxX = Math.max(...paintPoints.map(point => point.x))
    const minY = Math.min(...paintPoints.map(point => point.y)), maxY = Math.max(...paintPoints.map(point => point.y))
    const layer = newLayer('shape', 'Live Paint', doc.width, doc.height)
    layer.shape = {
      shape: 'rect', x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY), radius: 0,
      fill: null, stroke: null, strokeWidth: 0, sides: 5, starInset: 45,
      vectorPaint: { regions, boundaries },
    }
    layer.opacity = top.opacity
    layer.blendMode = top.blendMode
    layer.fx = top.fx ? structuredClone(top.fx) : null
    layer.artboardId = top.artboardId
    const insertAt = sourceIndices[0]
    for (const source of sources) source.visible = false
    doc.layers.splice(insertAt, 0, layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    invalidateFlat(doc)
    this.pushHistory(`Create Live Paint Object (${regions.length} Regions)`)
    this.emit()
    return layer
  }

  /** Attach a regular editable color mesh to a closed vector shape. */
  createGradientMesh(layerId: string, rows = 3, columns = 3, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = doc?.layers.find(item => item.id === layerId)
    if (!doc || !layer || layer.kind !== 'shape' || !layer.shape || layer.locked || layer.shape.vectorPaint || layer.shape.shape === 'line' || (layer.shape.shape === 'path' && !layer.shape.pathClosed)) return false
    if (this.refuseLayerTargetScope('Gradient Mesh', layerId, scope)) return false
    const r = Math.max(2, Math.min(12, Math.round(rows)))
    const c = Math.max(2, Math.min(12, Math.round(columns)))
    const base = /^#[0-9a-f]{6}$/i.test(layer.shape.fill ?? '') ? layer.shape.fill! : '#ffffff'
    layer.shape.gradientMesh = {
      rows: r, columns: c,
      nodes: Array.from({ length: r * c }, (_, index) => ({
        u: (index % c) / (c - 1),
        v: Math.floor(index / c) / (r - 1),
        color: base.toLowerCase(),
        opacity: 100,
      })),
    }
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Create Gradient Mesh')
    this.emit()
    return true
  }

  /** Update one mesh node's color and/or local position as a single undoable edit. */
  setGradientMeshNode(layerId: string, nodeIndex: number, patch: { color?: string; u?: number; v?: number; opacity?: number }, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = doc?.layers.find(item => item.id === layerId)
    const mesh = layer?.shape?.gradientMesh
    if (!doc || !layer || layer.kind !== 'shape' || layer.locked || !mesh || !Number.isInteger(nodeIndex)) return false
    if (this.refuseLayerTargetScope('Gradient Mesh', layerId, scope)) return false
    const node = mesh.nodes[nodeIndex]
    if (!node) return false
    // Validate the complete patch before mutating so a rejected multi-field
    // update can never leave the node partially changed.
    if (patch.color !== undefined && !/^#[0-9a-f]{6}$/i.test(patch.color)) return false
    if (patch.u !== undefined && !Number.isFinite(patch.u)) return false
    if (patch.v !== undefined && !Number.isFinite(patch.v)) return false
    if (patch.opacity !== undefined && !Number.isFinite(patch.opacity)) return false
    const nextColor = patch.color?.toLowerCase() ?? node.color
    const nextU = patch.u === undefined ? node.u : Math.max(-0.5, Math.min(1.5, patch.u))
    const nextV = patch.v === undefined ? node.v : Math.max(-0.5, Math.min(1.5, patch.v))
    const nextOpacity = patch.opacity === undefined ? node.opacity : Math.max(0, Math.min(100, patch.opacity))
    if (nextColor === node.color && nextU === node.u && nextV === node.v && nextOpacity === node.opacity) return false
    node.color = nextColor
    node.u = nextU
    node.v = nextV
    node.opacity = nextOpacity
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Edit Gradient Mesh Node')
    this.emit()
    return true
  }

  /** Insert a mesh row into the selected interval (defaults to the central interval). */
  insertGradientMeshRow(layerId: string, interval?: number, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = doc?.layers.find(item => item.id === layerId)
    const mesh = layer?.shape?.gradientMesh
    if (!doc || !layer || layer.kind !== 'shape' || layer.locked || !mesh) return false
    if (this.refuseLayerTargetScope('Gradient Mesh', layerId, scope)) return false
    const updated = insertGradientMeshRow(mesh, interval)
    if (!updated) return false
    layer.shape!.gradientMesh = updated
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Insert Gradient Mesh Row')
    this.emit()
    return true
  }

  /** Insert a mesh column into the selected interval (defaults to the central interval). */
  insertGradientMeshColumn(layerId: string, interval?: number, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = doc?.layers.find(item => item.id === layerId)
    const mesh = layer?.shape?.gradientMesh
    if (!doc || !layer || layer.kind !== 'shape' || layer.locked || !mesh) return false
    if (this.refuseLayerTargetScope('Gradient Mesh', layerId, scope)) return false
    const updated = insertGradientMeshColumn(mesh, interval)
    if (!updated) return false
    layer.shape!.gradientMesh = updated
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Insert Gradient Mesh Column')
    this.emit()
    return true
  }

  /** Remove the central interior row while retaining at least two rows. */
  removeGradientMeshRow(layerId: string, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = doc?.layers.find(item => item.id === layerId)
    const mesh = layer?.shape?.gradientMesh
    if (!doc || !layer || layer.kind !== 'shape' || layer.locked || !mesh) return false
    if (this.refuseLayerTargetScope('Gradient Mesh', layerId, scope)) return false
    const updated = removeGradientMeshRow(mesh)
    if (!updated) return false
    layer.shape!.gradientMesh = updated
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Remove Gradient Mesh Row')
    this.emit()
    return true
  }

  /** Remove the central interior column while retaining at least two columns. */
  removeGradientMeshColumn(layerId: string, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = doc?.layers.find(item => item.id === layerId)
    const mesh = layer?.shape?.gradientMesh
    if (!doc || !layer || layer.kind !== 'shape' || layer.locked || !mesh) return false
    if (this.refuseLayerTargetScope('Gradient Mesh', layerId, scope)) return false
    const updated = removeGradientMeshColumn(mesh)
    if (!updated) return false
    layer.shape!.gradientMesh = updated
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Remove Gradient Mesh Column')
    this.emit()
    return true
  }

  /** Update a mesh node during a pointer drag without creating a History entry per frame. */
  previewGradientMeshNode(layerId: string, nodeIndex: number, patch: { u: number; v: number }, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = doc?.layers.find(item => item.id === layerId)
    const node = layer?.shape?.gradientMesh?.nodes[nodeIndex]
    if (!doc || !layer || layer.kind !== 'shape' || layer.locked || !node ||
        !Number.isFinite(patch.u) || !Number.isFinite(patch.v)) return false
    if (this.refuseLayerTargetScope('Gradient Mesh', layerId, scope)) return false
    const nextU = Math.max(-0.5, Math.min(1.5, patch.u))
    const nextV = Math.max(-0.5, Math.min(1.5, patch.v))
    if (node.u === nextU && node.v === nextV) return true
    node.u = nextU
    node.v = nextV
    layer._v++
    invalidateFlat(doc)
    this.requestRender()
    return true
  }

  /** Change one Live Paint face fill while preserving its editable vector boundary. */
  setVectorPaintRegionColor(layerId: string, regionId: string, color: string, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = doc?.layers.find(item => item.id === layerId)
    const regions = layer?.shape?.vectorPaint?.regions
    if (!doc || !layer || layer.kind !== 'shape' || layer.locked || !regions) return false
    if (this.refuseLayerTargetScope('Live Paint', layerId, scope)) return false
    if (!/^#[0-9a-f]{6}$/i.test(color)) return false
    const region = regions.find(item => item.id === regionId)
    if (!region || region.fill.toLowerCase() === color.toLowerCase()) return false
    region.fill = color.toLowerCase()
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Recolor Live Paint Region')
    this.emit()
    return true
  }

  createCompoundShapeFromLayers(
    layerIds: string[],
    operation: 'union' | 'subtract' | 'intersect' | 'exclude' = 'union',
    scope: LayerStackScope = 'view',
  ): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const ids = new Set(layerIds)
    const requested = doc.layers.filter(layer => ids.has(layer.id))
    if (requested.length !== ids.size) {
      this.ui?.toast('Select at least two editable shape layers', 'error')
      return null
    }
    const sources = this.layersForScopeRequest(doc, layerIds, scope)
    if (sources.length !== ids.size || sources.length < 2) {
      this.ui?.toast('Select at least two editable shape layers', 'error')
      return null
    }
    if (new Set(sources.map(layer => layer.artboardId)).size > 1) {
      this.ui?.toast('Pathfinder requires operands with the same artboard ownership', 'error')
      return null
    }
    if (sources.some(layer => layer.kind !== 'shape' || !layer.shape || layer.locked)) {
      this.ui?.toast('Pathfinder requires unlocked editable Shape layers', 'error')
      return null
    }
    if (sources.some(layer => layer.vectorMask?.paths && layer.vectorMask.paths.length > 1)) {
      this.ui?.toast('Combine simple shapes first; nested compound masks are not supported yet', 'error')
      return null
    }
    const paths = sources.map(layer => ({
      anchors: layer.vectorMask?.enabled !== false && layer.vectorMask
        ? (layer.vectorMask.paths?.[0]?.anchors ?? layer.vectorMask.anchors).map(anchor => ({ ...anchor }))
        : shapeSpecToClosedAnchors(layer.shape!),
      closed: layer.vectorMask?.enabled !== false && layer.vectorMask
        ? (layer.vectorMask.paths?.[0]?.closed ?? layer.vectorMask.closed)
        : layer.shape?.shape === 'line' ? false : (layer.shape?.shape === 'path' ? !!layer.shape.pathClosed : true),
    }))
    if (paths.some(path => !path.closed || !path.anchors || path.anchors.length < 3)) {
      this.ui?.toast('Pathfinder needs closed shapes with at least three anchors', 'error')
      return null
    }
    const vectorMask = buildCompoundVectorMask(paths as Array<{ anchors: PathAnchor[]; closed: boolean }>, operation)
    if (!vectorMask) {
      this.ui?.toast('The selected shapes do not contain valid closed geometry', 'error')
      return null
    }

    const first = sources[sources.length - 1]
    const layer = newLayer('shape', `${first.name} — Pathfinder ${operation}`, doc.width, doc.height)
    layer.artboardId = first.artboardId
    const appearance = first.shape!
    // The mask can expand beyond any one source object, so its backing shape
    // must cover the document. Reuse the primary object's fill appearance;
    // strokes are omitted because the mask boundary, not the document edge,
    // is the intended new outline.
    layer.shape = {
      shape: 'rect', x: 0, y: 0, w: doc.width, h: doc.height, radius: 0,
      fill: appearance.fill ?? appearance.stroke ?? '#e8a33d',
      fillOpacity: appearance.fill
        ? (appearance.fillOpacity ?? 100)
        : appearance.stroke ? (appearance.strokeOpacity ?? 100) : 100,
      stroke: null, strokeWidth: 0, strokeOpacity: 100, strokeAlign: 'center',
      lineCap: 'round', dash: 'solid', sides: 5, starInset: 45,
    }
    layer.canvas = null
    layer.vectorMask = vectorMask
    layer.opacity = first.opacity
    layer.blendMode = first.blendMode
    layer.fx = first.fx ? structuredClone(first.fx) : null
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    invalidateFlat(doc)
    this.pushHistory(`Pathfinder Layers ${operation[0].toUpperCase()}${operation.slice(1)}`)
    this.emit()
    return layer
  }

  /** Build an editable compound vector shape from closed saved paths. The
   *  component paths remain separately editable in the layer's vector mask. */
  createCompoundShapeFromPaths(
    pathIds: string[],
    operation: 'union' | 'subtract' | 'intersect' | 'exclude' = 'union',
  ): Layer | null {
    const doc = this.activeDoc
    if (!doc) return null
    const uniqueIds = [...new Set(pathIds)]
    const paths = uniqueIds
      .map(id => doc.savedPaths?.find(path => path.id === id))
      .filter((path): path is SavedPath => !!path && path.closed && path.anchors.length >= 3)
    if (paths.length < 2) {
      this.ui?.toast('Select at least two closed paths to build a compound shape', 'error')
      return null
    }

    const first = paths[0]
    const vectorMask = buildCompoundVectorMask(paths, operation)
    if (!vectorMask) {
      this.ui?.toast('The selected paths do not contain enough valid closed geometry', 'error')
      return null
    }
    const layer = newLayer('shape', `${first.name} — ${operation}`, doc.width, doc.height)
    this.assignLayerToActiveArtboard(layer, doc)
    layer.shape = {
      shape: 'rect', x: 0, y: 0, w: doc.width, h: doc.height, radius: 0,
      fill: '#e8a33d', fillOpacity: 100, stroke: null, strokeWidth: 0,
      strokeOpacity: 100, strokeAlign: 'center', lineCap: 'round', dash: 'solid',
      sides: 5, starInset: 45,
    }
    layer.canvas = null
    layer.vectorMask = vectorMask
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    doc.selectedLayerIds = [layer.id]
    invalidateFlat(doc)
    this.pushHistory(`Pathfinder ${operation[0].toUpperCase()}${operation.slice(1)}`)
    this.emit()
    return layer
  }

  /** Refresh a live vector-mask edit; pass a label to commit one undoable edit. */
  touchVectorMask(layerId: string, historyLabel?: string, scope: LayerStackScope = 'view'): void {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer?.vectorMask) return
    if (this.refuseLayerTargetScope('Vector Mask', layerId, scope)) return
    if (layer.vectorMask.paths?.length) {
      const primary = layer.vectorMask.paths[0]
      layer.vectorMask = {
        ...layer.vectorMask,
        anchors: primary.anchors.map(anchor => ({ ...anchor })),
        closed: primary.closed,
      }
    }
    layer._mv++
    invalidateFlat(doc)
    if (historyLabel) {
      this.pushHistory(historyLabel)
      this.emit()
    } else {
      this.requestRender()
    }
  }

  addVectorMaskFromPath(
    layerId: string,
    pathId: string,
    operation: 'replace' | VectorMaskOp = 'replace',
    scope: LayerStackScope = 'view',
  ) {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    const path = doc?.savedPaths?.find(p => p.id === pathId)
    if (!doc || !layer || !path || layer.kind === 'adjustment') return
    if (this.refuseLayerTargetScope('Vector Mask', layerId, scope)) return

    const component = {
      anchors: path.anchors.map(a => ({ ...a })),
      closed: path.closed,
      op: (operation === 'replace' ? 'add' : operation) as VectorMaskOp,
    }

    if (operation === 'replace' || !layer.vectorMask) {
      layer.vectorMask = {
        anchors: component.anchors.map(a => ({ ...a })),
        closed: component.closed,
        enabled: true,
        paths: [component],
      }
    } else {
      const existing = layer.vectorMask.paths?.length
        ? layer.vectorMask.paths.map(p => ({ ...p, anchors: p.anchors.map(a => ({ ...a })) }))
        : [{
            anchors: layer.vectorMask.anchors.map(a => ({ ...a })),
            closed: layer.vectorMask.closed,
            op: 'add' as const,
          }]
      layer.vectorMask = {
        ...layer.vectorMask,
        enabled: true,
        paths: [...existing, component],
      }
    }
    layer._mv++
    invalidateFlat(doc)
    const labels: Record<'replace' | VectorMaskOp, string> = {
      replace: 'Replace Vector Mask',
      add: 'Add to Vector Mask',
      subtract: 'Subtract from Vector Mask',
      intersect: 'Intersect Vector Mask',
      exclude: 'Exclude Vector Mask',
    }
    this.pushHistory(labels[operation])
    this.emit()
  }

  toggleVectorMask(layerId: string, enabled?: boolean, scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer?.vectorMask) return
    if (this.refuseLayerTargetScope('Toggle Vector Mask', layerId, scope)) return
    layer.vectorMask = { ...layer.vectorMask, enabled: enabled ?? !layer.vectorMask.enabled }
    layer._mv++
    invalidateFlat(doc)
    this.pushHistory(layer.vectorMask.enabled ? 'Enable Vector Mask' : 'Disable Vector Mask')
    this.emit()
  }

  deleteVectorMask(layerId: string, scope: LayerStackScope = 'view') {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer?.vectorMask) return
    if (this.refuseLayerTargetScope('Delete Vector Mask', layerId, scope)) return
    layer.vectorMask = null
    layer._mv++
    invalidateFlat(doc)
    this.pushHistory('Delete Vector Mask')
    this.emit()
  }

  // ================================================== selection
  setSelectionMask(mask: HTMLCanvasElement | null, mode: SelectionCombine = 'new', label = 'Selection') {
    const doc = this.activeDoc
    if (!doc) return
    if (!mask) { doc.selection = null; this.emitOverlay(); return }
    const next = combineSelection(doc.selection, mask, mode)
    // Treat a fully erased/empty mask as a real deselection. This matters for
    // Selection Brush subtract strokes and also avoids carrying a 0×0-bounds
    // selection object through other selection commands.
    doc.selection = next && next.bounds.w > 0 && next.bounds.h > 0 ? next : null
    this.pushHistory(label)
    // selection renders on the overlay only (marching ants) — the composite
    // is untouched, so skip the recomposite (huge win on large documents)
    this.emitOverlay()
  }

  setSelectionAlpha(alpha: Uint8ClampedArray, mode: SelectionCombine = 'new', label = 'Selection') {
    const doc = this.activeDoc
    if (!doc) return
    const mask = maskCanvasFromAlpha(alpha, doc.width, doc.height)
    this.setSelectionMask(mask, mode, label)
  }

  selectAll() {
    const doc = this.activeDoc
    if (!doc) return
    const mask = createCanvas(doc.width, doc.height)
    ctx2d(mask).fillRect(0, 0, doc.width, doc.height)
    doc.selection = selectionFromMask(mask)
    this.pushHistory('Select All')
    this.emitOverlay()
  }

  deselect() {
    const doc = this.activeDoc
    if (!doc || !doc.selection) return
    // Keep a detached copy: selection refinements and undo restoration must
    // never change the cached mask that Photoshop's Reselect will restore.
    const saved = this.cloneHistorySelection(doc.selection)
    if (saved) this.lastDeselectedSelections.set(doc, saved)
    doc.selection = null
    this.pushHistory('Deselect')
    this.emitOverlay()
  }

  canReselectSelection(): boolean {
    const doc = this.activeDoc
    if (!doc || doc.selection) return false
    const saved = this.lastDeselectedSelections.get(doc)
    // Never reapply masks with stale dimensions after crop / image resize.
    return !!saved && saved.mask.width === doc.width && saved.mask.height === doc.height
  }

  reselectSelection(): void {
    if (!this.canReselectSelection()) return
    const doc = this.activeDoc!
    const saved = this.lastDeselectedSelections.get(doc)!
    doc.selection = this.cloneHistorySelection(saved)
    this.lastDeselectedSelections.delete(doc)
    this.pushHistory('Reselect')
    this.emitOverlay()
  }

  invertSelection() {
    const doc = this.activeDoc
    if (!doc?.selection) return
    const sel = this.mutateSelection()
    if (!sel) return
    const d = getImageData(sel.mask)
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255 - d.data[i]
    putImageData(sel.mask, d)
    sel._v++
    sel.bounds = computeBounds(sel.mask)
    this.pushHistory('Inverse Selection')
    this.emitOverlay()
  }

  selectionModify(op: 'grow' | 'contract' | 'feather' | 'border' | 'smooth' | 'invert', px: number, opts?: ModifySelectionOptions) {
    const doc = this.activeDoc
    if (!doc?.selection) { this.ui?.toast('No active selection', 'error'); return }
    // Invalid / zero-width selections must not silently round up to one pixel
    // or erase the user's selection and create a spurious History entry.
    if (op !== 'invert' && (!Number.isFinite(px) || px <= 0)) return
    const next = modifySelection(doc.selection, op, px, opts)
    if (next === null && doc.selection.bounds.w <= 0) return
    doc.selection = next
    this.pushHistory(op === 'invert' ? 'Inverse' : `${op[0].toUpperCase()}${op.slice(1)} Selection`)
    this.emitOverlay()
  }

  /** Photoshop-style color-aware Selection Grow (Select > Grow with Color Tolerance).
   *  Expands the selection to include adjacent pixels of similar color. */
  selectionGrowColorAware(tolerance: number, px: number) {
    const doc = this.activeDoc
    if (!doc?.selection) { this.ui?.toast('No active selection', 'error'); return }
    if (!Number.isFinite(px) || px <= 0) return
    const next = modifySelectionColorAware(doc.selection, tolerance, px)
    if (!next) return
    doc.selection = next
    this.pushHistory('Grow Selection (Color Aware)')
    this.emitOverlay()
  }

  selectShape(rect: Rect, kind: 'rect' | 'ellipse', feather: number, mode: SelectionCombine, antiAlias = true) {
    const doc = this.activeDoc
    if (!doc) return
    const mask = createCanvas(doc.width, doc.height)
    const c = ctx2d(mask)
    c.fillStyle = '#ffffff'
    if (kind === 'rect') c.fillRect(rect.x, rect.y, rect.w, rect.h)
    else {
      c.beginPath()
      c.ellipse(rect.x + rect.w / 2, rect.y + rect.h / 2, Math.abs(rect.w / 2), Math.abs(rect.h / 2), 0, 0, Math.PI * 2)
      c.fill()
    }
    if ((!antiAlias && kind === 'ellipse') || feather > 0) {
      processSelectionMaskRegion(mask, rect, feather, !antiAlias && kind === 'ellipse')
    }
    this.setSelectionMask(mask, mode, 'Marquee Selection')
  }

  selectPolygon(points: { x: number; y: number }[], feather: number, mode: SelectionCombine, antiAlias = true) {
    const doc = this.activeDoc
    if (!doc || points.length < 3) return
    const mask = createCanvas(doc.width, doc.height)
    const c = ctx2d(mask)
    c.fillStyle = '#ffffff'
    c.beginPath()
    c.moveTo(points[0].x, points[0].y)
    let minX = points[0].x, minY = points[0].y, maxX = points[0].x, maxY = points[0].y
    for (let i = 1; i < points.length; i++) {
      const p = points[i]
      c.lineTo(p.x, p.y)
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y)
    }
    c.closePath()
    c.fill()
    if (!antiAlias || feather > 0) {
      processSelectionMaskRegion(
        mask,
        { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
        feather,
        !antiAlias,
      )
    }
    this.setSelectionMask(mask, mode, 'Lasso Selection')
  }

  /** Suggest independent colour/luminance thresholds from a small local
   *  sample patch. Reads only the neighbourhood, not a full-document copy. */
  suggestWandTolerances(
    x: number, y: number, sample: 'composite' | 'layer' = 'composite', radius = 2,
  ): ReturnType<typeof suggestPerceptualWandTolerances> | null {
    const doc = this.activeDoc
    if (!doc) return null
    const src = sample === 'layer' && this.activeLayer
      ? this.layerCanvasDocSpace(this.activeLayer.id)
      : getFlatComposite(doc)
    if (!src) return null
    const r = clamp(Math.round(radius), 1, 4)
    const cx = clamp(Math.round(x), 0, doc.width - 1)
    const cy = clamp(Math.round(y), 0, doc.height - 1)
    const left = Math.max(0, cx - r), top = Math.max(0, cy - r)
    const width = Math.min(src.width - left, r * 2 + 1)
    const height = Math.min(src.height - top, r * 2 + 1)
    const context = src.getContext('2d', { willReadFrequently: true })
    if (!context || width <= 0 || height <= 0) return null
    const patch = context.getImageData(left, top, width, height)
    return suggestPerceptualWandTolerances(patch, cx - left, cy - top, r)
  }

  async magicWand(x: number, y: number, opts: {
    tolerance: number
    colorTolerance?: number
    luminanceTolerance?: number
    noiseAware?: boolean
    maxRegionPixels?: number
    contiguous: boolean
    /** Region scope; overrides legacy `contiguous` when present. */
    selectionMode?: 'contiguous' | 'global' | 'background'
    sample: 'composite' | 'layer'
    mode: SelectionCombine
    antiAlias?: boolean
    diagonal?: boolean
    sampleRadius?: number
    sampleMethod?: 'mean' | 'median' | 'weighted'
    samplePoints?: { x: number; y: number }[]
    excludeSamples?: { x: number; y: number }[]
    edgeSnap?: boolean
    preserveThinFeatures?: boolean
    edgeAware?: number
    edgeDetection?: 'none' | 'lasso' | 'detach'
    adaptive?: boolean
    lockReference?: boolean
    matchAlpha?: boolean
    exactPixels?: boolean
    feather?: number
    smooth?: number
    /** Extra sample points for multi-seed tools (Foreground Select). */
    seeds?: { x: number; y: number }[]
    /** Restrict the flood search to a document-space rectangle. */
    bounds?: Rect
  }): Promise<void> {
    const doc = this.activeDoc
    if (!doc) return
    const src = opts.sample === 'layer' && this.activeLayer ? this.layerCanvasDocSpace(this.activeLayer.id) : getFlatComposite(doc)
    if (!src) return
    const img = getImageData(src)
    // Capture the selection AND the last committed history state before
    // yielding to a worker. A subsequent click, Undo or edit takes priority.
    const originalSelection = doc.selection
    const selectionVersion = originalSelection?._v
    const historyAnchor = doc.history.states[doc.history.index]
    const sourceEpoch = doc._epoch
    const strokeVersion = doc._strokeV
    const sourceLayerId = opts.sample === 'layer' ? doc.activeLayerId : null
    const analysisKey = wandAnalysisRevision(doc, opts.sample, opts.sample === 'layer' ? this.activeLayer : null)
    const cx = clamp(Math.round(x), 0, doc.width - 1)
    const cy = clamp(Math.round(y), 0, doc.height - 1)

    let mask: Uint8ClampedArray
    try {
      const masked = await runPixelOpAsync(img, {
        kind: 'wand-mask',
        params: {
          x: cx,
          y: cy,
          tolerance: opts.tolerance,
          colorTolerance: opts.colorTolerance,
          luminanceTolerance: opts.luminanceTolerance,
          noiseAware: opts.noiseAware,
          maxRegionPixels: opts.maxRegionPixels,
          contiguous: opts.contiguous,
          selectionMode: opts.selectionMode,
          antiAlias: opts.antiAlias,
          diagonal: opts.diagonal,
          sampleRadius: opts.sampleRadius,
          sampleMethod: opts.sampleMethod,
          analysisKey,
          samplePoints: opts.samplePoints,
          excludeSamples: opts.excludeSamples,
          edgeSnap: opts.edgeSnap,
          preserveThinFeatures: opts.preserveThinFeatures,
          edgeAware: opts.edgeAware,
          edgeDetection: opts.edgeDetection,
          adaptive: opts.adaptive,
          lockReference: opts.lockReference,
          matchAlpha: opts.matchAlpha,
          exactPixels: opts.exactPixels,
          seeds: opts.seeds,
          bounds: opts.bounds,
        },
      })
      mask = new Uint8ClampedArray(doc.width * doc.height)
      for (let i = 0, j = 3; i < mask.length; i++, j += 4) mask[i] = masked.data[j]
    } catch (err) {
      this.ui?.toast(
        err instanceof Error ? `Magic Wand could not finish: ${err.message}` : 'Magic Wand could not finish',
        'error',
      )
      return
    }

    // A large worker job may finish after the user switched documents.
    if (this.activeDoc !== doc || doc.width * doc.height !== mask.length ||
        doc.selection !== originalSelection || doc.selection?._v !== selectionVersion ||
        doc.history.states[doc.history.index] !== historyAnchor ||
        doc._epoch !== sourceEpoch || doc._strokeV !== strokeVersion ||
        (opts.sample === 'layer' && doc.activeLayerId !== sourceLayerId)) return

    if ((opts.smooth ?? 0) > 0 || (opts.feather ?? 0) > 0) {
      const temp = selectionFromMask(maskCanvasFromAlpha(mask, doc.width, doc.height))
      let refined = temp
      if ((opts.smooth ?? 0) > 0) refined = modifySelection(refined, 'smooth', opts.smooth ?? 0) ?? refined
      if ((opts.feather ?? 0) > 0) refined = modifySelection(refined, 'feather', opts.feather ?? 0) ?? refined
      this.setSelectionMask(refined.mask, opts.mode, 'Magic Wand')
      return
    }
    this.setSelectionAlpha(mask, opts.mode, 'Magic Wand')
  }

  /** Compute a Magic Wand / Select-by-Color mask *without* touching the
   *  current selection. The Magic Wand tool uses this for its live preview
   *  (GIMP 3.0 shows the pending selection while the threshold is being
   *  adjusted). Returns null when the source cannot be read. */
  async computeWandMask(x: number, y: number, opts: {
    tolerance: number
    colorTolerance?: number
    luminanceTolerance?: number
    noiseAware?: boolean
    maxRegionPixels?: number
    contiguous: boolean
    /** Region scope; overrides legacy `contiguous` when present. */
    selectionMode?: 'contiguous' | 'global' | 'background'
    sample: 'composite' | 'layer'
    antiAlias?: boolean
    diagonal?: boolean
    sampleRadius?: number
    sampleMethod?: 'mean' | 'median' | 'weighted'
    samplePoints?: { x: number; y: number }[]
    excludeSamples?: { x: number; y: number }[]
    edgeSnap?: boolean
    preserveThinFeatures?: boolean
    edgeAware?: number
    edgeDetection?: 'none' | 'lasso' | 'detach'
    adaptive?: boolean
    lockReference?: boolean
    matchAlpha?: boolean
    exactPixels?: boolean
    smooth?: number
    feather?: number
    signal?: AbortSignal
    /** Extra sample points for multi-seed tools (Foreground Select). */
    seeds?: { x: number; y: number }[]
    /** Restrict the flood search to a document-space rectangle. */
    bounds?: Rect
  }): Promise<Uint8ClampedArray | null> {
    const doc = this.activeDoc
    if (!doc) return null
    const src = opts.sample === 'layer' && this.activeLayer
      ? this.layerCanvasDocSpace(this.activeLayer.id)
      : getFlatComposite(doc)
    if (!src) return null
    const img = getImageData(src)
    const analysisKey = wandAnalysisRevision(doc, opts.sample, opts.sample === 'layer' ? this.activeLayer : null)
    const cx = clamp(Math.round(x), 0, doc.width - 1)
    const cy = clamp(Math.round(y), 0, doc.height - 1)
    try {
      const masked = await runPixelOpAsync(img, {
        kind: 'wand-mask',
        params: {
          x: cx,
          y: cy,
          tolerance: opts.tolerance,
          colorTolerance: opts.colorTolerance,
          luminanceTolerance: opts.luminanceTolerance,
          noiseAware: opts.noiseAware,
          maxRegionPixels: opts.maxRegionPixels,
          contiguous: opts.contiguous,
          selectionMode: opts.selectionMode,
          antiAlias: opts.antiAlias,
          diagonal: opts.diagonal,
          sampleRadius: opts.sampleRadius,
          sampleMethod: opts.sampleMethod,
          analysisKey,
          samplePoints: opts.samplePoints,
          excludeSamples: opts.excludeSamples,
          edgeSnap: opts.edgeSnap,
          preserveThinFeatures: opts.preserveThinFeatures,
          edgeAware: opts.edgeAware,
          edgeDetection: opts.edgeDetection,
          adaptive: opts.adaptive,
          lockReference: opts.lockReference,
          matchAlpha: opts.matchAlpha,
          exactPixels: opts.exactPixels,
          seeds: opts.seeds,
          bounds: opts.bounds,
        },
      }, { signal: opts.signal })
      const mask = new Uint8ClampedArray(doc.width * doc.height)
      for (let i = 0, j = 3; i < mask.length; i++, j += 4) mask[i] = masked.data[j]
      if ((opts.smooth ?? 0) > 0 || (opts.feather ?? 0) > 0) {
        const initial = selectionFromMask(maskCanvasFromAlpha(mask, doc.width, doc.height))
        let refined = initial
        if ((opts.smooth ?? 0) > 0) refined = modifySelection(refined, 'smooth', opts.smooth ?? 0) ?? refined
        if ((opts.feather ?? 0) > 0) refined = modifySelection(refined, 'feather', opts.feather ?? 0) ?? refined
        const pixels = getImageData(refined.mask).data
        const refinedMask = new Uint8ClampedArray(doc.width * doc.height)
        for (let i = 0, j = 3; i < refinedMask.length; i++, j += 4) refinedMask[i] = pixels[j]
        return refinedMask
      }
      return mask
    } catch {
      return null
    }
  }

  /** Photoshop Select > Grow / Similar using the same perceptual color
   *  space as the Magic Wand. The source selection remains untouched until
   *  the background pixel operation succeeds and is still current. */
  async selectionColorMatch(mode: 'grow' | 'similar', tolerance = 32): Promise<void> {
    const doc = this.activeDoc
    const selection = doc?.selection
    if (!doc || !selection || selection.bounds.w <= 0 || selection.bounds.h <= 0) {
      this.ui?.toast('Select an area first', 'info')
      return
    }
    if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 100) {
      this.ui?.toast('Color tolerance must be between 0 and 100', 'error')
      return
    }
    const selectionVersion = selection._v
    const historyAnchor = doc.history.states[doc.history.index]
    const sourceEpoch = doc._epoch
    const strokeVersion = doc._strokeV
    const selected = getMaskAlpha(selection.mask)
    const img = getImageData(getFlatComposite(doc))
    try {
      const result = await runPixelOpAsync(img, {
        kind: 'selection-color',
        params: { selectionAlpha: selected, mode, tolerance },
      })
      if (this.activeDoc !== doc || doc.selection !== selection ||
          doc.selection._v !== selectionVersion ||
          doc.history.states[doc.history.index] !== historyAnchor ||
          doc._epoch !== sourceEpoch || doc._strokeV !== strokeVersion ||
          doc.width * doc.height !== selected.length) return
      const next = new Uint8ClampedArray(selected.length)
      let changed = false
      for (let i = 0, j = 3; i < next.length; i++, j += 4) {
        next[i] = result.data[j]
        if (next[i] !== selected[i]) changed = true
      }
      if (changed) this.setSelectionAlpha(next, 'new', mode === 'grow' ? 'Grow Selection by Color' : 'Select Similar Colors')
    } catch (err) {
      this.ui?.toast(err instanceof Error ? `Select ${mode} failed: ${err.message}` : `Select ${mode} failed`, 'error')
    }
  }

  /** Photoshop Select > Load Selection from the active layer's opacity.
   * Raster transparency is read from authoritative Float32 HDR alpha where
   * possible; transformed Smart Objects/text/shapes use their rendered alpha.
   * Photoshop's pixel-thumbnail semantics exclude a raster's separate masks.
   */
  /** Load a layer mask's alpha as a normal selection, even if the mask is
   * temporarily disabled. Its mask is detached from subsequent selection edits. */
  loadLayerMaskAsSelection(mode: SelectionCombine = 'new'): void {
    const doc = this.activeDoc
    const mask = this.activeLayer?.mask
    if (!doc || !mask || mask.width !== doc.width || mask.height !== doc.height) return
    this.setSelectionMask(cloneCanvas(mask), mode, 'Load Layer Mask as Selection')
  }

  /** Store the editable layer mask as an alpha Channel for Photoshop-style
   * Save Selection / Load Selection workflows. This leaves the layer intact. */
  saveLayerMaskAsChannel(id: string): string | null {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer?.mask ||
        layer.mask.width !== doc.width || layer.mask.height !== doc.height) return null
    return this.saveAlphaChannel(getMaskAlpha(layer.mask), layer.name + ' Mask', 'Save Layer Mask as Channel')
  }

  loadLayerTransparency(mode: SelectionCombine = 'new'): void {
    const doc = this.activeDoc
    const layer = this.activeLayer
    if (!doc || !layer || layer.kind === 'adjustment') return
    this.syncPendingHdrCanvasEdits(doc)
    let alpha: Uint8ClampedArray
    if (layer.kind === 'raster' && layer.canvas) {
      const pixels = layer.hdrPixels ?? getImageData(layer.canvas).data
      alpha = rasterTransparencyAlpha(pixels, layer.canvas.width, layer.canvas.height,
        doc.width, doc.height, Math.round(layer.offsetX ?? 0), Math.round(layer.offsetY ?? 0))
    } else {
      const rendered = prepareLayer(doc, layer)
      if (!rendered) return
      alpha = rasterTransparencyAlpha(getImageData(rendered).data, rendered.width, rendered.height,
        doc.width, doc.height, 0, 0)
    }
    if (!alpha.some(a => a > 0)) {
      this.ui?.toast('The active layer contains no selectable pixels', 'info')
      return
    }
    this.setSelectionAlpha(alpha, mode, 'Load Layer Transparency')
  }

  loadChannelAsSelection(channel: 'r' | 'g' | 'b' | 'luminosity' | 'rgb' | string) {
    const doc = this.activeDoc
    if (!doc) return
    let mask: HTMLCanvasElement
    if (channel === 'r' || channel === 'g' || channel === 'b' || channel === 'luminosity' || channel === 'rgb') {
      const flat = getFlatComposite(doc)
      mask = channelMaskFromComposite(flat, channel as any)
    } else {
      const saved = doc.savedChannels.find(c => c.id === channel)
      if (!saved) return
      mask = cloneCanvas(saved.mask)
    }
    doc.selection = selectionFromMask(mask)
    this.pushHistory('Load Channel as Selection')
    this.emitOverlay()
  }

  saveSelectionChannel(name?: string) {
    const doc = this.activeDoc
    if (!doc) return
    if (!doc.selection) { this.ui?.toast('No selection to save', 'error'); return }
    this.saveAlphaChannel(getMaskAlpha(doc.selection.mask), name, 'Save Selection as Channel')
  }

  /** Save an arbitrary document-size 0..255 alpha mask without replacing the
   * active selection. Used by Photoshop-style Calculations and channel tools. */
  saveAlphaChannel(alpha: Uint8ClampedArray, name?: string, historyLabel = 'New Channel'): string | null {
    const doc = this.activeDoc
    if (!doc || alpha.length !== doc.width * doc.height) return null
    const chan = {
      id: uid(),
      name: name?.trim() || `Alpha ${doc.savedChannels.length + 1}`,
      mask: maskCanvasFromAlpha(alpha, doc.width, doc.height),
      _v: 1,
    }
    doc.savedChannels.push(chan)
    this.pushHistory(historyLabel)
    this.emit()
    return chan.id
  }

  deleteSavedChannel(id: string) {
    const doc = this.activeDoc
    if (!doc) return
    doc.savedChannels = doc.savedChannels.filter(c => c.id !== id)
    this.pushHistory('Delete Channel')
    this.emit()
  }

  colorRangeSelect(params: Record<string, any>) {
    const doc = this.activeDoc
    if (!doc) return
    const flat = getFlatComposite(doc)
    const img = getImageData(flat)
    const mask = imageOps.colorRange(img, params)
    this.setSelectionAlpha(mask, params.mode ?? 'new', 'Color Range')
  }

  selectSubject() {
    const doc = this.activeDoc
    if (!doc) return
    const flat = getFlatComposite(doc)
    const img = getImageData(flat)
    const mask = imageOps.selectSubject(img)
    this.setSelectionAlpha(mask, 'new', 'Select Subject')
    this.ui?.toast('Subject selected (AI saliency)', 'success')
  }

  /** One-click background removal: select the subject, invert to the
   *  background, then clear those pixels from the active raster layer. */
  removeBackground() {
    const doc = this.activeDoc
    if (!doc) return
    this.selectSubject()
    if (!doc.selection) {
      this.ui?.toast('No subject detected - nothing to remove', 'error')
      return
    }
    this.invertSelection()
    this.deleteSelectionPixels()
    this.ui?.toast('Background removed', 'success')
  }

  objectSelect(rect: Rect) {
    const doc = this.activeDoc
    if (!doc) return
    const flat = getFlatComposite(doc)
    const img = getImageData(flat)
    const mask = imageOps.objectSelect(img, rect.x, rect.y, rect.w, rect.h)
    this.setSelectionAlpha(mask, 'new', 'Object Selection')
  }

  focusAreaSelect(params: Record<string, any>) {
    const doc = this.activeDoc
    if (!doc) return
    const flat = getFlatComposite(doc)
    const img = getImageData(flat)
    const mask = imageOps.focusArea(img, params)
    this.setSelectionAlpha(mask, 'new', 'Focus Area')
  }

  refineSelectionToMask(
    params: Record<string, any>,
    output: 'selection' | 'mask' | 'new-layer',
    sourceAlpha?: Uint8ClampedArray,
  ) {
    const doc = this.activeDoc
    if (!doc) return
    let alpha: Uint8ClampedArray
    if (sourceAlpha) {
      if (sourceAlpha.length !== doc.width * doc.height) {
        this.ui?.toast('Select and Mask preview no longer matches the document size', 'error')
        return
      }
      alpha = new Uint8ClampedArray(sourceAlpha)
    } else {
      if (!doc.selection) return
      const d = getImageData(doc.selection.mask)
      alpha = new Uint8ClampedArray(doc.width * doc.height)
      for (let i = 0, j = 3; i < alpha.length; i++, j += 4) alpha[i] = d.data[j]
    }
    const refinementParams = Number(params.detailPreserve) > 0
      ? { ...params, guide: getImageData(getFlatComposite(doc)) }
      : params
    const refined = imageOps.refineMask(alpha, doc.width, doc.height, refinementParams)
    const mask = maskCanvasFromAlpha(refined, doc.width, doc.height)
    if (output === 'selection') {
      doc.selection = selectionFromMask(mask)
      this.pushHistory('Select and Mask')
    } else if (output === 'mask') {
      const layer = this.activeLayer
      if (layer) {
        layer.mask = mask
        layer._mv++
      }
      this.pushHistory('Select and Mask → Layer Mask')
    } else {
      // new layer with decontaminated colors
      const layer = this.activeLayer
      if (layer) {
        const dup = this.duplicateLayer(layer.id, { scope: 'view' })
        if (dup) {
          const src = this.layerCanvas(dup.id)
          if (src) {
            const l2 = this.mutateLayerPixels(dup.id)
            if (l2?.canvas) {
              const img = getImageData(l2.canvas)
              imageOps.decontaminateColors(img, refined, params.decontaminate ?? 0)
              putImageData(l2.canvas, img)
            }
          }
          dup.mask = mask
          dup._mv++
        }
      }
      this.pushHistory('Select and Mask → New Layer')
    }
    this.emit()
  }

  // ================================================== pixel operations
  /** Non-destructive Photoshop Stroke Selection, one undoable layer creation. */
  async strokeSelectionToLayer(options: {
    width: number; placement: 'inside' | 'center' | 'outside'; color: string; opacity: number
  }): Promise<boolean> {
    const doc = this.activeDoc, selection = doc?.selection
    if (!doc || !selection || selection.bounds.w < 1 || selection.bounds.h < 1) {
      this.ui?.toast('Make a selection before using Stroke', 'info')
      return false
    }
    if (this.refusePartialChannelTarget('Stroke Selection')) return false
    if (!Number.isInteger(options.width) || options.width < 1 || options.width > 200 ||
        !Number.isFinite(options.opacity) || options.opacity < 0 || options.opacity > 100 ||
        !/^#[0-9a-f]{6}$/i.test(options.color) ||
        !['inside', 'center', 'outside'].includes(options.placement)) {
      this.ui?.toast('Invalid stroke width, position, opacity, or color', 'error')
      return false
    }
    const version = selection._v
    const historyAnchor = doc.history.states[doc.history.index]
    const sourceEpoch = doc._epoch
    const strokeVersion = doc._strokeV
    const originalLayerId = doc.activeLayerId
    const src = getImageData(selection.mask)
    try {
      const result = await runPixelOpAsync(src, { kind: 'selection-stroke', params: options })
      if (this.activeDoc !== doc || doc.selection !== selection ||
          selection._v !== version ||
          doc.history.states[doc.history.index] !== historyAnchor ||
          doc._epoch !== sourceEpoch || doc._strokeV !== strokeVersion ||
          doc.activeLayerId !== originalLayerId ||
          doc.width !== result.width || doc.height !== result.height) return false
      if (!result.data.some((v, i) => i % 4 === 3 && v > 0)) {
        this.ui?.toast('The selected stroke is outside the visible canvas', 'info')
        return false
      }
      const canvas = createCanvas(doc.width, doc.height, { bitDepth: 8, colorSpace: 'srgb' })
      putImageData(canvas, result as ImageData)
      return !!this.addLayerFromCanvas(canvas, 'Selection Stroke', {
        center: false, aboveActive: true, historyLabel: 'Stroke Selection',
      })
    } catch (err) {
      this.ui?.toast(err instanceof Error ? err.message : 'Stroke Selection failed', 'error')
      return false
    }
  }

  fillSelection(color: string, argTarget?: string) {
    const doc = this.activeDoc
    const layer = this.activeLayer
    if (!doc || !layer) return
    // Saved channel editing target: fill the channel's mask instead of layer
    // pixels. The mask is doc-space grayscale (alpha carries the value).
    if (doc.channelEditingTarget) {
      const saved = doc.savedChannels.find(c => c.id === doc.channelEditingTarget)
      if (!saved?.mask) { this.ui?.toast('No saved channel to fill', 'error'); return }
      const c = ctx2d(saved.mask)
      c.save()
      if (doc.selection) {
        const region = this.selectedPixelRegion(doc, layer)
        if (region) {
          const tmp = createCanvas(region.w, region.h)
          const tc = ctx2d(tmp)
          tc.fillStyle = color
          tc.fillRect(0, 0, region.w, region.h)
          tc.globalCompositeOperation = 'destination-in'
          tc.drawImage(doc.selection.mask, -region.x, -region.y)
          c.drawImage(tmp, region.x, region.y)
        }
      } else {
        c.fillStyle = color
        c.fillRect(0, 0, c.canvas.width, c.canvas.height)
      }
      c.restore()
      saved._v++
      invalidateFlat(doc)
      this.pushHistory('Fill')
      this.recordStep({ op: 'fill', args: { color, target: doc.channelEditingTarget }, label: 'Fill' })
      this.emit()
      return
    }

    if (layer.locked || layer.kind === 'adjustment') {
      this.ui?.toast('Unlock a pixel-capable layer before filling', 'error')
      return
    }
    // An explicit target (e.g. a recorded action) wins over the panel state;
    // invalid values abort before any mutation.
    let target: ChannelTarget = doc.channelTarget ?? 'composite'
    if (argTarget !== undefined && argTarget !== null) {
      try { target = resolveChannelTarget(doc, argTarget).target }
      catch { this.ui?.toast('Unknown channel editing target', 'error'); return }
    }
    const restrict = target !== 'composite'
    if (doc.workingBitDepth === 32) {
      if (layer.kind !== 'raster' || !layer.canvas) {
        this.ui?.toast('Rasterize the layer before 32-bit HDR Fill', 'error')
        return
      }
      if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) {
        this.ui?.toast('HDR Fill requires a hexadecimal foreground color', 'error')
        return
      }
      const mask = doc.selection ? getMaskAlpha(doc.selection.mask) : null
      const ox = layer.offsetX ?? 0, oy = layer.offsetY ?? 0
      if (!hasHdrFillCoverage(layer.canvas.width, layer.canvas.height,
        ox, oy, doc.width, doc.height, mask)) return
      this.syncPendingHdrCanvasEdits(doc)
      const live = this.mutateLayerPixels(layer.id)
      if (!live?.canvas) return
      const pixels = live.hdrPixels ?? hdrPixelsFromCanvas(live.canvas)
      // Channel target: snapshot the protected planes of the affected
      // region, fill, then restore them byte-exact (alpha included).
      let planes: PlaneSnapshotF32 | null = null
      if (restrict) {
        const layerRect = docRectToLayerRect(
          { x: 0, y: 0, w: doc.width, h: doc.height },
          live.canvas.width, live.canvas.height, ox, oy)
        if (layerRect && pixels.length === live.canvas.width * live.canvas.height * 4) {
          planes = captureHdrPlanes(pixels, live.canvas.width, layerRect, target)
        }
      }
      paintHdrRasterFill(pixels, live.canvas.width, live.canvas.height,
        ox, oy, doc.width, doc.height, mask, color)
      if (planes) restoreHdrPlanes(pixels, planes)
      live.hdrPixels = pixels
      live.hdrColorSpace = 'linear-srgb'
      live.canvas = hdrFloat32ToPreviewCanvas(pixels, live.canvas.width, live.canvas.height, 'srgb')
      live._hdrPreviewBefore = null
      invalidateFlat(doc)
      this.pushHistory('Fill', doc)
      this.recordStep({ op: 'fill', args: restrict ? { color, target } : { color }, label: 'Fill' })
      this.emit()
      return
    }
    // Resolve selection coverage before rasterizing, cloning or writing History.
    const region = doc.selection ? this.selectedPixelRegion(doc, layer) : null
    if (doc.selection) {
      if (!region || !this.selectionRegionAlpha(doc.selection.mask, region).some(a => a > 0)) return
    } else if (layer.kind === 'raster' &&
        (!layer.canvas || !hasHdrFillCoverage(layer.canvas.width, layer.canvas.height,
          layer.offsetX ?? 0, layer.offsetY ?? 0, doc.width, doc.height, null))) return
    const l = this.mutateLayerPixels(layer.id)
    if (!l?.canvas) return
    const c = ctx2d(l.canvas)
    const sx = -(l.offsetX ?? 0), sy = -(l.offsetY ?? 0)
    // Channel target: snapshot the protected planes over the affected region
    // so the fill rewrites only the targeted colour components.
    let planes: CanvasPlaneSnapshot | null = null
    if (restrict) {
      const layerRect = docRectToLayerRect(
        region ?? { x: 0, y: 0, w: doc.width, h: doc.height },
        l.canvas.width, l.canvas.height, l.offsetX ?? 0, l.offsetY ?? 0)
      if (layerRect) planes = captureCanvasPlanes(l.canvas, layerRect, target)
    }
    c.save()
    if (doc.selection && region) {
      // Clip the scratch image to the selection rather than allocating
      // a document-sized canvas on every small/feathered Fill operation.
      const tmp = createCanvas(region.w, region.h, canvasProfile(l.canvas))
      const tc = ctx2d(tmp)
      tc.fillStyle = color
      tc.fillRect(0, 0, region.w, region.h)
      tc.globalCompositeOperation = 'destination-in'
      tc.drawImage(doc.selection.mask, -region.x, -region.y)
      c.drawImage(tmp, region.x + sx, region.y + sy)
    } else {
      c.fillStyle = color
      c.fillRect(sx, sy, doc.width, doc.height)
    }
    c.restore()
    if (planes) restoreCanvasPlanes(l.canvas, planes)
    invalidateFlat(doc)
    this.pushHistory('Fill')
    this.recordStep({ op: 'fill', args: restrict ? { color, target } : { color }, label: 'Fill' })
    this.emit()
  }

  deleteSelectionPixels() {
    const doc = this.activeDoc
    const layer = this.activeLayer
    if (!doc?.selection || !layer) return
    if (this.refusePartialChannelTarget('Edit > Clear')) return
    if (layer.locked || layer.kind !== 'raster' || !layer.canvas) {
      this.ui?.toast('Clear Selected Pixels requires an unlocked raster layer', 'error')
      return
    }
    const region = this.selectedPixelRegion(doc, layer)
    if (!region) return
    this.syncPendingHdrCanvasEdits(doc)
    const selected = this.selectionRegionAlpha(doc.selection.mask, region)
    if (!selected.some(a => a > 0)) return
    // Do not destructively erase Float32 scene-linear pixels by round-tripping
    // them through the display canvas: feathered edges must retain highlights.
    let remaining: Float32Array | null = null
    if (layer.hdrPixels) {
      const split = splitHdrSelectionPixels(layer.hdrPixels, layer.canvas.width, layer.canvas.height,
        Math.round(layer.offsetX ?? 0), Math.round(layer.offsetY ?? 0), region, selected, true)
      if (!split.hasPixels) return
      remaining = split.remaining
    }
    const live = this.mutateLayerPixels(layer.id)
    if (!live?.canvas) return
    if (remaining) {
      live.hdrPixels = remaining
      live.canvas = hdrFloat32ToPreviewCanvas(remaining, live.canvas.width, live.canvas.height, 'srgb')
      live._hdrPreviewBefore = null
    } else {
      const c = ctx2d(live.canvas)
      c.save()
      c.globalCompositeOperation = 'destination-out'
      c.drawImage(doc.selection.mask, -Math.round(live.offsetX ?? 0), -Math.round(live.offsetY ?? 0))
      c.restore()
    }
    invalidateFlat(doc)
    this.pushHistory('Clear')
    this.emit()
  }

  /** Apply selection constraint to an adjusted/filtered image: blend adjusted
   * pixels with original based on selection mask alpha. Pixels outside the
   * selection (alpha=0) keep original values; partially selected pixels are
   * blended proportionally. Called after the pixel op has been applied to
   * `img.data` but before commitComputedPixelOp writes it to the layer. */
  private applySelectionConstraint(
    img: PixelImage,
    originalData: Uint8ClampedArray | Float32Array,
    doc: PsDocument
  ): void {
    if (!doc.selection) return
    const selMask = doc.selection.mask
    const selCtx = ctx2d(selMask)
    const selImg = selCtx.getImageData(0, 0, doc.width, doc.height)
    const selAlpha = selImg.data
    const data = img.data as Uint8ClampedArray | Float32Array
    for (let i = 0; i < data.length; i += 4) {
      const a = selAlpha[i + 3] / 255
      if (a <= 0) {
        // Fully unselected: restore original
        data[i] = originalData[i]
        data[i + 1] = originalData[i + 1]
        data[i + 2] = originalData[i + 2]
        data[i + 3] = originalData[i + 3]
      } else if (a < 1) {
        // Partially selected: blend between original and adjusted
        data[i] = originalData[i] * (1 - a) + data[i] * a
        data[i + 1] = originalData[i + 1] * (1 - a) + data[i + 1] * a
        data[i + 2] = originalData[i + 2] * (1 - a) + data[i + 2] * a
        data[i + 3] = originalData[i + 3] * (1 - a) + data[i + 3] * a
      }
    }
  }

  applyAdjustmentToLayer(layerId: string, type: AdjustmentType, params: Record<string, any>, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked || layer.kind === 'adjustment' || !imageOps.ADJUSTMENTS[type]) return false
    if (this.refuseLayerTargetScope('Adjustment', layerId, scope)) return false
    // Camera Raw and HDR Toning need the composite; everything else honours the channel target.
    if ((type === 'camera-raw' || type === 'hdr-toning') &&
        this.refusePartialChannelTarget(`${typeLabel(type)} adjustments`)) return false
    if (!this.canCommitHdrRasterOp(doc, layer, typeLabel(type))) return false
    if (doc.workingBitDepth === 32 && !imageOps.HDR_SAFE_ADJUSTMENTS.has(type)) {
      this.ui?.toast(`${typeLabel(type)} is not yet supported for 32-bit HDR layers`, 'error')
      return false
    }
    try {
      const img = this.processingCopyForLayer(doc, layer)
      if (!img) return false
      // Capture original for selection constraint (selection limits which
      // pixels are adjusted, channel target limits which components change)
      const originalData = img.data.slice()
      imageOps.applyAdjustment(img, type, params)
      this.applySelectionConstraint(img, originalData, doc)
      if (!this.commitComputedPixelOp(layer, img, params.target, scope)) return false
    } catch (err) {
      this.ui?.toast(err instanceof Error ? `Adjustment failed: ${err.message}` : 'Adjustment failed', 'error')
      return false
    }
    invalidateFlat(doc)
    this.pushHistory(typeLabel(type), doc)
    this.recordStep({ op: 'applyAdjustment', args: { layerId, type, params: { ...params } }, label: typeLabel(type) })
    this.emit()
    return true
  }

  applyFilterToLayer(layerId: string, type: FilterType, params: Record<string, any>, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked || layer.kind === 'adjustment' || !imageOps.FILTERS[type]) return false
    if (this.refuseLayerTargetScope('Filter', layerId, scope)) return false
    if (doc.workingBitDepth === 32 && layer.kind !== 'smart' && !imageOps.HDR_SAFE_FILTERS.has(type)) {
      this.ui?.toast(`${filterLabel(type)} is not yet supported for 32-bit HDR layers`, 'error')
      return false
    }
    if (layer.kind === 'smart') {
      this.addSmartFilter(layerId, type, params, scope)
      return true
    }
    if (!this.canCommitHdrRasterOp(doc, layer, filterLabel(type))) return false
    try {
      const img = this.processingCopyForLayer(doc, layer)
      if (!img) return false
      // Capture original for selection constraint (selection limits which
      // pixels are filtered, channel target limits which components change)
      const originalData = img.data.slice()
      imageOps.applyFilter(img, type, params)
      this.applySelectionConstraint(img, originalData, doc)
      if (!this.commitComputedPixelOp(layer, img, params.target, scope)) return false
    } catch (err) {
      this.ui?.toast(err instanceof Error ? `Filter failed: ${err.message}` : 'Filter failed', 'error')
      return false
    }
    invalidateFlat(doc)
    this.pushHistory(filterLabel(type), doc)
    this.rememberLastFilter(doc, type, params)
    this.recordStep({ op: 'applyFilter', args: { layerId, type, params: structuredClone(params) }, label: filterLabel(type) })
    this.emit()
    return true
  }

  /** Content-Aware Fill using a document-space grayscale mask. The mask is
   * mapped into the active raster layer's own backing-canvas coordinates so
   * offset/off-canvas layers work correctly instead of assuming a doc-sized
   * raster backing store. */
  async contentAwareFillMask(
    docMask: Uint8ClampedArray | Uint8Array,
    onProgress?: (p: number) => void,
    label = 'Content-Aware Fill',
    scope: LayerStackScope = 'view',
  ): Promise<void> {
    const doc = this.activeDoc
    const layer = this.activeLayer
    if (!doc || !layer) return
    if (this.refuseLayerTargetScope('Content-Aware Fill', layer.id, scope)) return
    if (this.refusePartialChannelTarget('Content-Aware Fill')) return
    if (layer.locked || layer.kind === 'adjustment') {
      this.ui?.toast('Unlock a pixel-capable layer before Content-Aware Fill', 'error')
      return
    }
    if (docMask.length !== doc.width * doc.height) {
      this.ui?.toast('Content-Aware Fill mask does not match the document', 'error')
      return
    }
    // Inpainting reads/commits 8-bit Canvas2D ImageData. Both 16-bit float
    // and authoritative 32-bit Float32 layers would be silently quantized.
    // Keep the original document untouched until float-aware inpainting exists.
    if (doc.workingBitDepth !== 8) {
      this.ui?.toast('Content-Aware Fill currently requires an 8-bit document to preserve precision', 'error')
      return
    }

    // Work against detached pixels. The selection can have no eligible
    // opaque source pixels, or the async inpaint can fail; neither case
    // should rasterize editable artwork or increment a live layer version.
    const sourceCanvas = layer.kind === 'raster' ? layer.canvas
      : prepareLayer(doc, layerContentForRasterization(layer))
    if (!sourceCanvas) return
    const layerVersion = layer._v
    const historyAnchor = doc.history.states[doc.history.index]
    const sourceEpoch = doc._epoch
    const branchContext = this.captureBranchContext(doc)
    const img = getImageData(sourceCanvas)
    const ox = layer.kind === 'raster' ? Math.round(layer.offsetX ?? 0) : 0
    const oy = layer.kind === 'raster' ? Math.round(layer.offsetY ?? 0) : 0
    const localMask = new Uint8ClampedArray(img.width * img.height)
    let any = false

    for (let ly = 0; ly < img.height; ly++) {
      const gy = ly + oy
      if (gy < 0 || gy >= doc.height) continue
      for (let lx = 0; lx < img.width; lx++) {
        const gx = lx + ox
        if (gx < 0 || gx >= doc.width) continue
        const li = ly * img.width + lx
        const a = Math.min(docMask[gy * doc.width + gx] ?? 0, img.data[li * 4 + 3])
        localMask[li] = a
        if (a) any = true
      }
    }
    if (!any) {
      this.ui?.toast('Nothing opaque is available to fill in that region', 'info')
      return
    }

    try {
      await imageOps.inpaint(img, localMask, onProgress)
    } catch (err) {
      this.ui?.toast(err instanceof Error ? `Content-Aware Fill failed: ${err.message}` : 'Content-Aware Fill failed', 'error')
      return
    }
    if (this.activeDoc !== doc || !doc.layers.includes(layer) ||
        layer._v !== layerVersion || layer.locked ||
        doc.history.states[doc.history.index] !== historyAnchor ||
        doc._epoch !== sourceEpoch || !this.branchContextMatches(doc, branchContext) ||
        !this.layerEligibleForScope(doc, layer.id, scope)) return
    if (layer.kind !== 'raster') this.rasterizeLayer(layer.id, { history: false, emit: false, scope })
    const live = this.mutateLayerPixels(layer.id)
    if (!live?.canvas || live.canvas.width !== img.width || live.canvas.height !== img.height) return
    putImageData(live.canvas, img)
    invalidateFlat(doc)
    this.pushHistory(label, doc)
    // The existing action opcode means "fill the current selection". A direct
    // Bucket-generated mask is transient, so recording it as that opcode would
    // replay a different region later. Record only the selection workflow until
    // the action format has an explicit serializable region-mask operation.
    if (label === 'Content-Aware Fill') {
      this.recordStep({ op: 'contentAwareFill', args: {}, label })
    }
    this.emit()
  }

  async contentAwareFill(onProgress?: (p: number) => void): Promise<void> {
    const doc = this.activeDoc
    if (!doc) return
    if (!doc.selection) { this.ui?.toast('Make a selection first', 'error'); return }

    const d = getImageData(doc.selection.mask)
    const selAlpha = new Uint8ClampedArray(doc.width * doc.height)
    for (let i = 0, j = 3; i < selAlpha.length; i++, j += 4) selAlpha[i] = d.data[j]
    await this.contentAwareFillMask(selAlpha, onProgress)
  }

  /** generic region CPU op with history (dodge/burn/blur tools etc.) */
  applyRegionOp(layerId: string, op: (img: ImageData) => void, label: string, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked || layer.kind === 'adjustment') return false
    if (this.refuseLayerTargetScope(label, layerId, scope)) return false
    if (this.refusePartialChannelTarget(label)) return false
    if (doc.workingBitDepth !== 8) {
      this.ui?.toast(`${label} requires an 8-bit document to preserve pixel precision`, 'error')
      return false
    }
    try {
      const canvas = layer.kind === 'raster' ? layer.canvas
        : prepareLayer(doc, layerContentForRasterization(layer))
      if (!canvas) return false
      const img = getImageData(canvas)
      op(img)
      if (!this.commitComputedPixelOp(layer, img, undefined, scope)) return false
    } catch (err) {
      this.ui?.toast(err instanceof Error ? `${label} failed: ${err.message}` : `${label} failed`, 'error')
      return false
    }
    invalidateFlat(doc)
    this.pushHistory(label, doc)
    this.emit()
    return true
  }

  // ================================================== auto corrections (PS Image menu)
  autoCorrect(kind: 'tone' | 'contrast' | 'color') {
    const layer = this.activeLayer
    if (this.activeDoc?.workingBitDepth !== 8) {
      this.ui?.toast('Automatic histogram corrections currently require an 8-bit document', 'error')
      return
    }
    if (!layer || layer.locked || layer.kind === 'adjustment') {
      this.ui?.toast('Select an unlocked pixel-capable layer for auto correction', 'error')
      return
    }
    const fn = kind === 'tone' ? autoTone : kind === 'contrast' ? autoContrast : autoColor
    const label = kind === 'tone' ? 'Auto Tone' : kind === 'contrast' ? 'Auto Contrast' : 'Auto Color'
    if (this.applyRegionOp(layer.id, fn, label)) {
      this.recordStep({ op: 'autoCorrect', args: { kind }, label })
      this.ui?.toast(label + ' applied', 'success')
    }
  }

  // ================================================== async pixel-op offload (worker pool — Task 7-b)
  // Async twins of the one-shot commit paths. EXACT same flow/order as the sync
  // versions (mutateLayerPixels → getImageData → op → putImageData → invalidateFlat
  // → pushHistory → recordStep → emit); only the pixel math runs in the pixel-op
  // worker pool (src/editor/workers/pixel-op.worker.ts). The sync methods stay
  // untouched for callers that must remain synchronous (actions playback, scripting
  // api, invert shortcut). Small images (< 0.3 MP) and any worker failure run sync
  // automatically inside the wrapper — identical observable behavior.

  /** Destructive HDR operations must not rasterize editable source layers
   * through the display preview and present it as high-precision image data. */
  private canCommitHdrRasterOp(doc: PsDocument, layer: Layer, label: string): boolean {
    if (doc.workingBitDepth !== 32 || layer.kind === 'raster') return true
    this.ui?.toast(`${label} requires a raster layer in 32-bit HDR; rasterize explicitly first`, 'error')
    return false
  }

  /** Compute synchronously from detached pixels; errors are not live edits. */
  private processingCopyForLayer(doc: PsDocument, layer: Layer): PixelImage | null {
    const canvas = layer.kind === 'raster' ? layer.canvas
      : prepareLayer(doc, layerContentForRasterization(layer))
    if (!canvas) return null
    return (layer.kind === 'raster' ? hdrProcessingImage(layer) : null) ?? getProcessingPixelData(canvas)
  }

  /** Compute from a detached source without rasterizing, cloning or versioning
   * the live layer. A failed or stale worker must not alter Smart Objects,
   * their filters, pixels, or History before we decide to commit. */
  private computePixelOpFromLayer(doc: PsDocument, layer: Layer, spec: PixelOpSpec): Promise<PixelImage> | null {
    const canvas = layer.kind === 'raster' ? layer.canvas
      : prepareLayer(doc, layerContentForRasterization(layer))
    if (!canvas) return null
    const hdrInput = layer.kind === 'raster' ? hdrProcessingImage(layer) : null
    return hdrInput ? runPixelOpAsync(hdrInput, spec) : runPixelOpFromCanvas(canvas, spec)
  }

  /** COW/rasterization happens only after asynchronous computation succeeded,
   * and after the target document and History have been revalidated. */
  private commitComputedPixelOp(layer: Layer, output: PixelImage, argTarget?: unknown, scope: LayerStackScope = 'view'): boolean {
    const doc = this.activeDoc
    if (!doc || !doc.layers.includes(layer) || layer.locked ||
        (doc.workingBitDepth === 32 && layer.kind !== 'raster')) return false
    // Reject invalid output before cloning/rasterizing the live layer.
    if (layer.kind === 'raster') {
      if (!layer.canvas || layer.canvas.width !== output.width || layer.canvas.height !== output.height) return false
    } else if (doc.width !== output.width || doc.height !== output.height) return false

    // Channel editing target: snapshot protected planes before the write so
    // only the targeted colour components change on commit.
    const { target, restrict } = resolveChannelTarget(doc, argTarget)
    let planes: CanvasPlaneSnapshot | null = null
    let hdrPlanes: PlaneSnapshotF32 | null = null
    const fullRect: Rect = { x: 0, y: 0, w: output.width, h: output.height }
    if (restrict) {
      if (layer.kind === 'raster' && layer.canvas) {
        planes = captureCanvasPlanes(layer.canvas, fullRect, target)
      }
      if (layer.hdrPixels && layer.hdrPixels.length === output.width * output.height * 4) {
        hdrPlanes = captureHdrPlanes(layer.hdrPixels, output.width, fullRect, target)
      }
    }

    if (doc.workingBitDepth === 16) {
      // Stage float16 writeback before ANY modification to the original.
      // A browser missing native Float16Array/ImageData support must leave the
      // layer, editable source and History intact (never quantize to 8-bit).
      if (!isFloatPixelImage(output)) return false
      try {
        const staging = createCanvas(output.width, output.height, {
          bitDepth: 16, colorSpace: doc.workingColorSpace ?? 'srgb',
        })
        if (canvasProfile(staging).bitDepth !== 16)
          throw new Error('Native float16 canvas unavailable')
        putProcessingPixelData(staging, output)
        if (planes) restoreCanvasPlanes(staging, planes)
        const wasRaster = layer.kind === 'raster'
        if (!wasRaster) this.rasterizeLayer(layer.id, { history: false, emit: false, scope })
        const live = this.layerById(layer.id)
        if (!live?.canvas || live.locked) return false
        // Snapshot storage is COW: replacing a canvas leaves frozen History
        // buffers untouched without cloning the previous large image.
        live.canvas = staging
        live._hdrPreviewBefore = null
        // rasterizeLayer already advanced the version when converting a
        // Smart Object/text/shape; do not bump it a second time.
        if (wasRaster) live._v++
        invalidateFlat(doc)
        return true
      } catch (err) {
        this.ui?.toast(err instanceof Error ? err.message : '16-bit pixel commit failed', 'error')
        return false
      }
    }

    if (layer.kind !== 'raster') {
      this.rasterizeLayer(layer.id, { history: false, emit: false, scope })
    }
    const live = this.mutateLayerPixels(layer.id)
    if (!live?.canvas) return false
    this.commitProcessingPixelsForLayer(live, output)
    if (planes) restoreCanvasPlanes(live.canvas, planes)
    if (live.hdrPixels && hdrPlanes) restoreHdrPlanes(live.hdrPixels, hdrPlanes)
    return true
  }

  /** Async variant of applyRegionOp for worker-capable op descriptors (PixelOpSpec —
   *  closures cannot cross the worker boundary). Sync applyRegionOp stays for tools. */
  async applyRegionOpAsync(layerId: string, spec: PixelOpSpec, label: string, scope: LayerStackScope = 'view'): Promise<boolean> {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.kind === 'adjustment' || layer.locked) return false
    if (this.refuseLayerTargetScope(label, layerId, scope)) return false
    if (this.refusePartialChannelTarget(label)) return false
    if (!this.canCommitHdrRasterOp(doc, layer, label)) return false
    if (doc.workingBitDepth !== 8 &&
        (spec.kind === 'auto-tone' || spec.kind === 'auto-contrast' || spec.kind === 'auto-color')) {
      this.ui?.toast('Automatic histogram corrections currently require an 8-bit document', 'error')
      return false
    }
    const layerVersion = layer._v
    const historyAnchor = doc.history.states[doc.history.index]
    const sourceEpoch = doc._epoch
    const branchContext = this.captureBranchContext(doc)
    let out: PixelImage
    try {
      const computation = this.computePixelOpFromLayer(doc, layer, spec)
      if (!computation) return false
      out = await computation
    } catch (err) {
      this.ui?.toast(err instanceof Error ? `${label} failed: ${err.message}` : `${label} failed`, 'error')
      return false
    }
    // A worker must never write into a document/layer that was edited, undone,
    // closed, switched away from, or replaced while the operation was running.
    if (this.activeDoc !== doc || !doc.layers.includes(layer) || layer._v !== layerVersion ||
        layer.locked || doc.history.states[doc.history.index] !== historyAnchor ||
        doc._epoch !== sourceEpoch || !this.branchContextMatches(doc, branchContext) ||
        !this.layerEligibleForScope(doc, layer.id, scope)) return false
    if (!this.commitComputedPixelOp(layer, out, undefined, scope)) return false
    invalidateFlat(doc)
    this.pushHistory(label, doc)
    this.emit()
    return true
  }

  /** Async twin of applyAdjustmentToLayer (dialog OK commits) — pixel math in the worker. */
  async applyAdjustmentToLayerAsync(layerId: string, type: AdjustmentType, params: Record<string, any>, scope: LayerStackScope = 'view'): Promise<void> {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked || layer.kind === 'adjustment') return
    if (this.refuseLayerTargetScope('Adjustment', layerId, scope)) return
    if (!this.canCommitHdrRasterOp(doc, layer, typeLabel(type))) return
    // Camera Raw and HDR Toning need the composite; everything else honours the channel target.
    if ((type === 'camera-raw' || type === 'hdr-toning') &&
        this.refusePartialChannelTarget(`${typeLabel(type)} adjustments`)) return
    if (doc.workingBitDepth === 32 && !imageOps.HDR_SAFE_ADJUSTMENTS.has(type)) {
      this.ui?.toast(`${typeLabel(type)} is not yet supported for 32-bit HDR layers`, 'error')
      return
    }
    const layerVersion = layer._v
    const historyAnchor = doc.history.states[doc.history.index]
    const sourceEpoch = doc._epoch
    const branchContext = this.captureBranchContext(doc)
    let out: PixelImage
    try {
      const computation = this.computePixelOpFromLayer(doc, layer, { kind: 'adjustment', type, params })
      if (!computation) return
      out = await computation
    } catch (err) {
      this.ui?.toast(err instanceof Error ? `Adjustment not applied: ${err.message}` : 'Adjustment not applied', 'error')
      return
    }
    if (this.activeDoc !== doc || !doc.layers.includes(layer) || layer._v !== layerVersion ||
        layer.locked || doc.history.states[doc.history.index] !== historyAnchor ||
        doc._epoch !== sourceEpoch || !this.branchContextMatches(doc, branchContext) ||
        !this.layerEligibleForScope(doc, layer.id, scope)) return
    if (!this.commitComputedPixelOp(layer, out, params.target, scope)) return
    invalidateFlat(doc)
    this.pushHistory(typeLabel(type), doc)
    this.recordStep({ op: 'applyAdjustment', args: { layerId, type, params: { ...params } }, label: typeLabel(type) })
    this.emit()
  }

  /** Async twin of applyFilterToLayer (dialog OK commits, menu filter commands) — pixel math in the worker. */
  async applyFilterToLayerAsync(layerId: string, type: FilterType, params: Record<string, any>, scope: LayerStackScope = 'view'): Promise<void> {
    const doc = this.activeDoc
    const layer = this.layerById(layerId)
    if (!doc || !layer || layer.locked || layer.kind === 'adjustment') return
    if (this.refuseLayerTargetScope('Filter', layerId, scope)) return
    if (doc.workingBitDepth === 32 && layer.kind !== 'smart' && !imageOps.HDR_SAFE_FILTERS.has(type)) {
      this.ui?.toast(`${filterLabel(type)} is not yet supported for 32-bit HDR layers`, 'error')
      return
    }
    if (layer.kind === 'smart') {
      this.addSmartFilter(layerId, type, params, scope)
      return
    }
    if (!this.canCommitHdrRasterOp(doc, layer, filterLabel(type))) return
    const layerVersion = layer._v
    const historyAnchor = doc.history.states[doc.history.index]
    const sourceEpoch = doc._epoch
    const branchContext = this.captureBranchContext(doc)
    let out: PixelImage
    try {
      const computation = this.computePixelOpFromLayer(doc, layer, { kind: 'filter', type, params })
      if (!computation) return
      out = await computation
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.ui?.toast(`Filter not applied: ${message}`, 'error')
      console.error('[zphoto] filter worker failed safely', err)
      return
    }
    // A worker can complete after switching tabs, branches, or performing a
    // different edit (without necessarily changing this layer's version).
    // Commit only to the exact document, source layer, branch, and History
    // state we started from.
    if (this.activeDoc !== doc || !doc.layers.includes(layer) || layer._v !== layerVersion ||
        layer.locked || doc.history.states[doc.history.index] !== historyAnchor ||
        doc._epoch !== sourceEpoch || !this.branchContextMatches(doc, branchContext) ||
        !this.layerEligibleForScope(doc, layer.id, scope)) return
    if (!this.commitComputedPixelOp(layer, out, params.target, scope)) return
    invalidateFlat(doc)
    this.pushHistory(filterLabel(type), doc)
    this.rememberLastFilter(doc, type, params)
    this.recordStep({ op: 'applyFilter', args: { layerId, type, params: structuredClone(params) }, label: filterLabel(type) })
    this.emit()
  }

  /** Async auto-correction (Image menu / shortcuts) — autoTone/autoContrast/autoColor in the worker. */
  async autoCorrectAsync(kind: 'tone' | 'contrast' | 'color'): Promise<void> {
    const layer = this.activeLayer
    if (this.refusePartialChannelTarget('Automatic corrections')) return
    if (this.activeDoc?.workingBitDepth !== 8) {
      this.ui?.toast('Automatic histogram corrections currently require an 8-bit document', 'error')
      return
    }
    if (!layer || layer.locked || layer.kind === 'adjustment') {
      this.ui?.toast('Select an unlocked pixel-capable layer for auto correction', 'error')
      return
    }
    const spec: PixelOpSpec = kind === 'tone' ? { kind: 'auto-tone' } : kind === 'contrast' ? { kind: 'auto-contrast' } : { kind: 'auto-color' }
    const label = kind === 'tone' ? 'Auto Tone' : kind === 'contrast' ? 'Auto Contrast' : 'Auto Color'
    if (await this.applyRegionOpAsync(layer.id, spec, label)) {
      this.recordStep({ op: 'autoCorrect', args: { kind }, label })
      this.ui?.toast(label + ' applied', 'success')
    }
  }

  // ================================================== guides & rulers
  addGuide(orientation: 'h' | 'v', pos: number) {
    const doc = this.activeDoc
    if (!doc) return
    if (!doc.guides) doc.guides = []
    doc.guides.push({ id: uid(), orientation, pos: Math.round(clamp(pos, 0, orientation === 'h' ? doc.height : doc.width)) })
    this.requestRender()
  }
  removeGuide(id: string) {
    const doc = this.activeDoc
    if (!doc?.guides) return
    doc.guides = doc.guides.filter(g => g.id !== id)
    this.requestRender()
  }
  moveGuide(id: string, pos: number) {
    const doc = this.activeDoc
    const g = doc?.guides?.find(g => g.id === id)
    if (!doc || !g) return
    g.pos = Math.round(pos)
    this.requestRender()
  }
  clearGuides() {
    const doc = this.activeDoc
    if (!doc?.guides?.length) return
    doc.guides = []
    this.requestRender()
    this.ui?.toast('Guides cleared', 'info')
  }

  // ================================================== color samplers / Info panel
  addColorSampler(x: number, y: number): string | null {
    const doc = this.activeDoc
    if (!doc || !Number.isFinite(x) || !Number.isFinite(y)) return null
    if (!doc.colorSamplers) doc.colorSamplers = []
    if (doc.colorSamplers.length >= 10) {
      this.ui?.toast('Color Sampler supports up to 10 points', 'info')
      return null
    }
    const id = uid()
    doc.colorSamplers.push({
      id,
      x: clamp(x, 0, Math.max(0, doc.width - 1)),
      y: clamp(y, 0, Math.max(0, doc.height - 1)),
    })
    doc.dirty = true
    this.emitOverlay()
    return id
  }

  moveColorSampler(id: string, x: number, y: number) {
    const doc = this.activeDoc
    const p = doc?.colorSamplers?.find(s => s.id === id)
    if (!doc || !p || !Number.isFinite(x) || !Number.isFinite(y)) return
    const nextX = clamp(x, 0, Math.max(0, doc.width - 1))
    const nextY = clamp(y, 0, Math.max(0, doc.height - 1))
    if (nextX === p.x && nextY === p.y) return
    p.x = nextX
    p.y = nextY
    doc.dirty = true
    this.emitOverlay()
  }

  removeColorSampler(id: string) {
    const doc = this.activeDoc
    if (!doc?.colorSamplers?.some(s => s.id === id)) return
    doc.colorSamplers = doc.colorSamplers.filter(s => s.id !== id)
    doc.dirty = true
    this.emitOverlay()
  }

  clearColorSamplers() {
    const doc = this.activeDoc
    if (!doc?.colorSamplers?.length) return
    doc.colorSamplers = []
    doc.dirty = true
    this.emitOverlay()
  }

  addMeasurement(entry: {
    name?: string
    segments: { a: { x: number; y: number }; b: { x: number; y: number } }[]
    unit: 'px' | 'mm' | 'cm' | 'in'
    pixelsPerUnit: number
  }): string | null {
    const doc = this.activeDoc
    if (!doc || !entry.segments.length) return null
    if (!doc.measurements) doc.measurements = []
    const id = uid()
    const segments = entry.segments.map(s => ({ a: { ...s.a }, b: { ...s.b } }))
    const totalLengthPx = segments.reduce((sum, s) => sum + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), 0)
    doc.measurements.push({
      id,
      name: entry.name?.trim() || `Measurement ${doc.measurements.length + 1}`,
      segments,
      unit: entry.unit,
      pixelsPerUnit: Math.max(.001, entry.pixelsPerUnit || 1),
      totalLengthPx,
      createdAt: Date.now(),
    })
    doc.dirty = true
    this.emit()
    return id
  }

  renameMeasurement(id: string, name: string) {
    const doc = this.activeDoc
    const item = doc?.measurements?.find(m => m.id === id)
    if (!doc || !item || !name.trim()) return
    item.name = name.trim()
    doc.dirty = true
    this.emit()
  }

  removeMeasurement(id: string) {
    const doc = this.activeDoc
    if (!doc?.measurements?.some(m => m.id === id)) return
    doc.measurements = doc.measurements.filter(m => m.id !== id)
    doc.dirty = true
    this.emit()
  }

  clearMeasurements() {
    const doc = this.activeDoc
    if (!doc?.measurements?.length) return
    doc.measurements = []
    doc.dirty = true
    this.emit()
  }

  // ================================================== GPU acceleration state
  isGpuEnabled(): boolean { return isGlEnabled() }
  isGpuActive(): boolean { return glAvailable() }
  setGpuAccelerated(on: boolean) {
    setGlEnabled(on)
    this.emit()
    this.ui?.toast(on ? 'GPU acceleration on' : 'GPU acceleration off (CPU compositing)', 'info')
  }
  gpuInfo() { return glInfo() }

  /** debug/test bridge: current flat composite (recomputed, uncached) */
  flatComposite(): HTMLCanvasElement | null {
    const doc = this.activeDoc
    if (!doc) return null
    invalidateFlat(doc)
    return getFlatComposite(doc)
  }

  sampleColor(
    x: number, y: number,
    scope: 'composite' | 'layer' = 'composite',
    radius = 0,
  ): string | null {
    const doc = this.activeDoc
    if (!doc) return null
    const px = clamp(Math.round(x), 0, doc.width - 1)
    const py = clamp(Math.round(y), 0, doc.height - 1)
    const r = clamp(Math.floor(radius), 0, 32)
    const docX0 = clamp(px - r, 0, doc.width - 1)
    const docY0 = clamp(py - r, 0, doc.height - 1)
    const docX1 = clamp(px + r, 0, doc.width - 1)
    const docY1 = clamp(py + r, 0, doc.height - 1)

    let src: HTMLCanvasElement | null
    let srcX0 = docX0, srcY0 = docY0
    let srcX1 = docX1, srcY1 = docY1

    if (scope === 'layer' && this.activeLayer) {
      const layer = this.activeLayer
      src = this.layerCanvas(layer.id)
      if (!src) return null
      // Raster layers can retain pixels outside the document after Move. Sample
      // their backing canvas directly and translate the requested doc rectangle
      // instead of allocating a full document-sized registration copy per dab.
      if (layer.kind === 'raster') {
        const ox = layer.offsetX ?? 0
        const oy = layer.offsetY ?? 0
        srcX0 = Math.max(0, docX0 - ox)
        srcY0 = Math.max(0, docY0 - oy)
        srcX1 = Math.min(src.width - 1, docX1 - ox)
        srcY1 = Math.min(src.height - 1, docY1 - oy)
        if (srcX1 < srcX0 || srcY1 < srcY0) return null
      }
    } else {
      src = getFlatComposite(doc)
      if (!src) return null
    }

    const data = ctx2d(src).getImageData(
      Math.floor(srcX0), Math.floor(srcY0),
      Math.floor(srcX1 - srcX0 + 1), Math.floor(srcY1 - srcY0 + 1),
    ).data
    let rr = 0, gg = 0, bb = 0, weight = 0
    // Alpha-weighted average avoids transparent RGB garbage contaminating
    // large eyedropper / Mixer Brush samples around cut-out subjects.
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] / 255
      if (a <= 0) continue
      rr += data[i] * a; gg += data[i + 1] * a; bb += data[i + 2] * a
      weight += a
    }
    if (weight <= 0) return null
    return rgbToHex(rr / weight, gg / weight, bb / weight)
  }

  // ================================================== stroke engine (brush/eraser/clone/heal)
  beginStroke(layerId: string, opts: { opacity?: number; erase?: boolean; blendMode?: BlendMode | string; bgColor?: string } = {}) {
    const doc = this.activeDoc
    if (!doc) return
    let layer = this.layerById(layerId)
    if (!layer) return
    if (layer.kind === 'adjustment') { this.ui?.toast('Cannot paint on an adjustment layer', 'error'); return }
    if (layer.kind !== 'raster') {
      this.rasterizeLayer(layerId)
      layer = this.layerById(layerId)
      if (!layer) return
    }
    doc._stroke = createCanvas(doc.width, doc.height)
    doc._strokeLayerId = layerId
    doc._strokeErase = !!opts.erase
    doc._strokeOpacity = (opts.opacity ?? 100) / 100
    doc._strokeBlendMode = (opts.blendMode && BLEND_GCO[opts.blendMode as BlendMode] ? opts.blendMode : 'normal') as BlendMode
    doc._strokeBgColor = opts.bgColor ?? null
    doc._strokeBbox = null
    doc._strokeV = (doc._strokeV || 0) + 1
    this.requestRender()
  }

  dab(x: number, y: number, draw: (ctx: CanvasRenderingContext2D, x: number, y: number) => void, flow = 1, radius = 64, deferRender = false) {
    const doc = this.activeDoc
    if (!doc?._stroke) return
    const ctx = ctx2d(doc._stroke)
    ctx.save()
    ctx.globalAlpha = flow
    draw(ctx, x, y)
    ctx.restore()
    const r = Math.max(4, radius)
    const b = doc._strokeBbox
    const box = { x: x - r, y: y - r, w: r * 2, h: r * 2 }
    if (!b) doc._strokeBbox = box
    else {
      const x0 = Math.min(b.x, box.x), y0 = Math.min(b.y, box.y)
      const x1 = Math.max(b.x + b.w, box.x + box.w), y1 = Math.max(b.y + b.h, box.y + box.h)
      doc._strokeBbox = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    }
    // bump the stroke version so prepareLayer/flat cache keys pick up new dabs
    doc._strokeV = (doc._strokeV || 0) + 1
    // Brush tools can emit many dabs for one pointer event. Let them batch
    // invalidation and schedule one render after the complete event instead
    // of queuing a renderer request for every individual dab.
    if (!deferRender) this.requestRender()
  }

  endStroke(label = 'Brush Stroke') {
    const doc = this.activeDoc
    if (!doc?._stroke || !doc._strokeLayerId) { this._clearStroke(); return }
    const layerId = doc._strokeLayerId
    // Saved channel editing target: paint into the channel's mask instead of
    // layer pixels. The mask is doc-space grayscale (alpha carries the value),
    // so the stroke buffer draws directly into it with selection + eraser
    // semantics identical to layer painting.
    if (doc.channelEditingTarget) {
      const saved = doc.savedChannels.find(c => c.id === doc.channelEditingTarget)
      if (saved?.mask) {
        const c = ctx2d(saved.mask)
        const sx = 0, sy = 0 // mask is doc-space, no layer offset
        let stroke = doc._stroke
        if (doc.selection) {
          const tmp = cloneCanvas(doc._stroke)
          const tc = ctx2d(tmp)
          tc.globalCompositeOperation = 'destination-in'
          tc.drawImage(doc.selection.mask, 0, 0)
          stroke = tmp
        }
        c.save()
        c.globalAlpha = doc._strokeOpacity
        if (doc._strokeErase) {
          // Erasing paints the background colour into the mask
          stroke = translateEraseStrokeToColor(stroke, doc._strokeBgColor || '#ffffff')
          c.globalCompositeOperation = 'source-over'
        } else {
          try { c.globalCompositeOperation = BLEND_GCO[doc._strokeBlendMode] || 'source-over' } catch { /* noop */ }
        }
        c.drawImage(stroke, sx, sy)
        c.restore()
        saved._v++
        invalidateFlat(doc)
      }
      this._clearStroke()
      this.pushHistory(label)
      this.emit()
      return
    }

    const l = this.mutateLayerPixels(layerId)
    if (l?.canvas) {
      const c = ctx2d(l.canvas)
      // the stroke buffer is DOC-space; the layer canvas may be offset
      const sx = -(l.offsetX ?? 0), sy = -(l.offsetY ?? 0)
      let stroke = doc._stroke
      if (doc.selection) {
        const tmp = cloneCanvas(doc._stroke)
        const tc = ctx2d(tmp)
        tc.globalCompositeOperation = 'destination-in'
        tc.drawImage(doc.selection.mask, 0, 0)
        stroke = tmp
      }
      // Channel editing target: run the composite normally, then restore the
      // protected planes so only the targeted colour components change. An
      // eraser paints the background colour into the targeted components
      // instead of subtracting alpha, preserving the layer's transparency.
      const target = doc.channelTarget ?? 'composite'
      const restrict = target !== 'composite'
      let planes: CanvasPlaneSnapshot | null = null
      let hdrPlanes: PlaneSnapshotF32 | null = null
      let translatedErase = false
      if (restrict && doc._strokeBbox) {
        const bb = doc._strokeBbox
        const docRect: Rect = {
          x: Math.max(0, bb.x), y: Math.max(0, bb.y),
          w: Math.min(doc.width, bb.x + bb.w) - Math.max(0, bb.x),
          h: Math.min(doc.height, bb.y + bb.h) - Math.max(0, bb.y),
        }
        const layerRect = docRect.w > 0 && docRect.h > 0
          ? docRectToLayerRect(docRect, l.canvas.width, l.canvas.height, l.offsetX ?? 0, l.offsetY ?? 0)
          : null
        if (layerRect) {
          planes = captureCanvasPlanes(l.canvas, layerRect, target)
          if (l.hdrPixels && l.hdrPixels.length === l.canvas.width * l.canvas.height * 4) {
            hdrPlanes = captureHdrPlanes(l.hdrPixels, l.canvas.width, layerRect, target)
          }
        }
        if (doc._strokeErase) {
          stroke = translateEraseStrokeToColor(stroke, doc._strokeBgColor || '#ffffff')
          translatedErase = true
        }
      }
      c.save()
      c.globalAlpha = doc._strokeOpacity
      if (doc._strokeErase && !translatedErase) c.globalCompositeOperation = 'destination-out'
      else {
        try { c.globalCompositeOperation = BLEND_GCO[doc._strokeBlendMode] || 'source-over' } catch { /* noop */ }
      }
      c.drawImage(stroke, sx, sy)
      c.restore()
      if (planes) restoreCanvasPlanes(l.canvas, planes)
      if (l.hdrPixels && hdrPlanes) {
        // Absorb the stroke into the authoritative Float32 pixels now (the
        // canvas diff merge), then put the protected planes back byte-exact.
        this.mergeHdrCanvasEdits(l)
        restoreHdrPlanes(l.hdrPixels, hdrPlanes)
      }
    }
    this._clearStroke()
    this.pushHistory(label)
    this.emit()
  }

  private _clearStroke() {
    const doc = this.activeDoc
    if (!doc) return
    doc._stroke = null; doc._strokeLayerId = null; doc._strokeBbox = null
    doc._strokeV = (doc._strokeV || 0) + 1
    this.requestRender()
  }

  /** painting convenience: soft round dab with current tool settings */
  paintDab(x: number, y: number, brush: BrushSettings, color: string) {
    this.dab(x, y, (ctx, dx, dy) => {
      drawSoftDab(ctx, dx, dy, brush.size / 2, brush.hardness, color, 1)
    }, brush.flow / 100)
  }

  // ================================================== transforms
  /** Scale all document-space editable geometry and pixel assets together.
   *  Used by Image Size and Crop target-size output so paths, guides, masks,
   *  vector masks, samplers and layer registrations stay aligned. */
  private rescaleDocumentData(doc: PsDocument, w: number, h: number) {
    this.syncPendingHdrCanvasEdits(doc)
    w = Math.max(1, Math.round(w))
    h = Math.max(1, Math.round(h))
    const sx = w / Math.max(1, doc.width)
    const sy = h / Math.max(1, doc.height)
    const smin = Math.min(sx, sy)

    for (const l of doc.layers) {
      if (l.canvas) {
        const newW = Math.max(1, Math.round(l.canvas.width * sx))
        const newH = Math.max(1, Math.round(l.canvas.height * sy))
        if (l.kind === 'raster' && l.hdrPixels) {
          l.hdrPixels = resampleHdrPixels(l.hdrPixels, l.canvas.width, l.canvas.height, newW, newH)
          l.canvas = hdrFloat32ToPreviewCanvas(l.hdrPixels, newW, newH, 'srgb')
          l._hdrPreviewBefore = null
        } else {
          l.canvas = resampleCanvas(l.canvas, newW, newH)
        }
      }
      if (l.kind === 'raster') {
        l.offsetX = (l.offsetX ?? 0) * sx
        l.offsetY = (l.offsetY ?? 0) * sy
      }
      if (l.mask) l.mask = resampleCanvas(l.mask, w, h)
      if (l.source) l.source = resampleCanvas(l.source, Math.max(1, Math.round(l.source.width * sx)), Math.max(1, Math.round(l.source.height * sy)))
      if (l.transform) {
        l.transform = {
          ...l.transform,
          x: l.transform.x * sx,
          y: l.transform.y * sy,
          // The Smart Object SOURCE was resized above. Its display scale is
          // relative to that source; multiplying it again would enlarge twice.
          scale: l.transform.scale,
          quad: l.transform.quad?.map(p => ({ x: p.x * sx, y: p.y * sy })) as typeof l.transform.quad,
        }
      }
      if (l.text) {
        l.text.x *= sx
        l.text.y *= sy
        l.text.fontSize *= sy
        if (l.text.boxWidth) l.text.boxWidth *= sx
        if (l.text.boxHeight) l.text.boxHeight *= sy
      }
      if (l.shape) {
        l.shape.x *= sx
        l.shape.y *= sy
        l.shape.w *= sx
        l.shape.h *= sy
        if (l.shape.shape === 'path' && l.shape.pathAnchors?.length) {
          l.shape.pathAnchors = l.shape.pathAnchors.map(a => ({
            ...a, x: a.x * sx, y: a.y * sy,
            inX: a.inX * sx, inY: a.inY * sy,
            outX: a.outX * sx, outY: a.outY * sy,
          }))
        }
        if (l.shape.vectorPaint) l.shape.vectorPaint = mapVectorPaintGeometry(l.shape.vectorPaint, a => ({
          ...a, x: a.x * sx, y: a.y * sy,
          inX: a.inX * sx, inY: a.inY * sy,
          outX: a.outX * sx, outY: a.outY * sy,
        }), smin)
        l.shape.radius *= smin
        l.shape.strokeWidth *= smin
        if (l.shape.dashLength) l.shape.dashLength *= smin
        if (l.shape.gapLength) l.shape.gapLength *= smin
      }
      if (l.vectorMask) {
        l.vectorMask = mapVectorMask(l.vectorMask, a => ({
          ...a,
          x: a.x * sx,
          y: a.y * sy,
          inX: a.inX * sx,
          inY: a.inY * sy,
          outX: a.outX * sx,
          outY: a.outY * sy,
        }))
      }
      l._v++; l._mv++
    }

    if (doc.selection) {
      const mask = resampleCanvas(doc.selection.mask, w, h)
      doc.selection = { ...doc.selection, mask, _v: doc.selection._v + 1, _paths: null, _pathsV: 0 }
    }
    for (const ch of doc.savedChannels) {
      ch.mask = resampleCanvas(ch.mask, w, h)
      ch._v++
    }
    if (doc.colorSamplers?.length) {
      doc.colorSamplers = doc.colorSamplers.map(s => ({ ...s, x: s.x * sx, y: s.y * sy }))
    }
    if (doc.savedPaths?.length) {
      doc.savedPaths = doc.savedPaths.map(path => ({
        ...path,
        anchors: path.anchors.map(a => ({
          ...a,
          x: a.x * sx,
          y: a.y * sy,
          inX: a.inX * sx,
          inY: a.inY * sy,
          outX: a.outX * sx,
          outY: a.outY * sy,
        })),
      }))
    }
    if (doc.guides?.length) {
      doc.guides = doc.guides.map(g => ({ ...g, pos: g.pos * (g.orientation === 'v' ? sx : sy) }))
    }
    if (doc.measurements?.length) {
      doc.measurements = doc.measurements.map(m => {
        const segments = m.segments.map(seg => ({
          a: { x: seg.a.x * sx, y: seg.a.y * sy },
          b: { x: seg.b.x * sx, y: seg.b.y * sy },
        }))
        return { ...m, segments, totalLengthPx: segments.reduce(
          (sum, seg) => sum + Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y), 0) }
      })
    }
    if (doc.frames?.length) {
      doc.frames = doc.frames.map(frame => ({
        ...frame, layers: Object.fromEntries(Object.entries(frame.layers).map(([id, entry]) => [
          id, { ...entry, x: entry.x === undefined ? undefined : entry.x * sx,
            y: entry.y === undefined ? undefined : entry.y * sy },
        ])),
      }))
    }

    if (doc.artboards?.length) {
      doc.artboards = scaleArtboards(doc.artboards, doc.width, doc.height, w, h)
      if (!doc.artboards.some(a => a.id === doc.activeArtboardId)) doc.activeArtboardId = doc.artboards[0]?.id ?? null
    }
    doc.width = w
    doc.height = h
    doc._epoch++
    invalidateFlat(doc)
  }

  /** Perspective Crop — map an arbitrary source quadrilateral into a
   * rectangular document while preserving layer separation. Pixel/vector/smart
   * layers are projectively resampled; adjustment layers remain live and have
   * their masks warped. Arbitrary projective geometry cannot remain editable as
   * text/shape/smart transforms, so those layer types rasterize individually
   * rather than flattening the whole document. */
  perspectiveCropTo(quad: Point2[], opts: { targetW?: number; targetH?: number; resolutionPpi?: number } = {}) {
    const doc = this.activeDoc
    if (!doc || quad.length !== 4) return
    if (doc.layers.some(l => l.kind === 'raster' && l.hdrPixels)) {
      this.ui?.toast('Perspective Crop is disabled for 32-bit HDR until scene-linear projective sampling is supported', 'info')
      return
    }
    const auto = quadOutputSize(quad)
    const outW = Math.max(1, Math.round(opts.targetW || auto.w))
    const outH = Math.max(1, Math.round(opts.targetH || auto.h))
    const dstQuad: Point2[] = [
      { x: 0, y: 0 }, { x: outW - 1, y: 0 },
      { x: outW - 1, y: outH - 1 }, { x: 0, y: outH - 1 },
    ]
    const forward = homography(quad, dstQuad)
    if (!forward) {
      this.ui?.toast('Perspective crop corners are degenerate', 'error')
      return
    }

    const mapAnchor = (a: any) => {
      const p = projectPoint(forward, { x: a.x, y: a.y })
      // Path handles are stored as offsets from the anchor, not absolute doc
      // coordinates. Transform their absolute endpoints, then convert back.
      const pin = projectPoint(forward, { x: a.x + a.inX, y: a.y + a.inY })
      const pout = projectPoint(forward, { x: a.x + a.outX, y: a.y + a.outY })
      return {
        ...a,
        x: p.x, y: p.y,
        inX: pin.x - p.x, inY: pin.y - p.y,
        outX: pout.x - p.x, outY: pout.y - p.y,
      }
    }

    for (const l of doc.layers) {
      if (l.kind === 'adjustment') {
        if (l.mask) l.mask = warpCanvasPerspective(l.mask, quad, outW, outH, true)
        if (l.vectorMask) l.vectorMask = mapVectorMask(l.vectorMask, mapAnchor)
        l._v++; l._mv++
        continue
      }

      let src: HTMLCanvasElement
      let baked = false
      if (l.kind === 'raster' && l.canvas) {
        src = createCanvas(doc.width, doc.height)
        ctx2d(src).drawImage(l.canvas, l.offsetX ?? 0, l.offsetY ?? 0)
      } else {
        const prepared = prepareLayer(doc, l)
        src = prepared ? cloneCanvas(prepared) : createCanvas(doc.width, doc.height)
        baked = true
      }

      l.canvas = warpCanvasPerspective(src, quad, outW, outH)
      l.kind = 'raster'
      l.offsetX = 0; l.offsetY = 0
      l.source = null; l.transform = null; l.smartFilters = []
      l.text = null; l.shape = null
      if (baked) {
        // prepareLayer already includes mask/fx/filter visual output.
        l.mask = null
        l.maskEnabled = false
        l.vectorMask = null
        l.fx = null
        l.blendIf = null
      } else {
        if (l.mask) l.mask = warpCanvasPerspective(l.mask, quad, outW, outH, true)
        if (l.vectorMask) l.vectorMask = mapVectorMask(l.vectorMask, mapAnchor)
      }
      l._v++; l._mv++
    }

    if (doc.selection) {
      const mask = warpCanvasPerspective(doc.selection.mask, quad, outW, outH, true)
      doc.selection = selectionFromMask(mask)
    }
    for (const ch of doc.savedChannels) {
      ch.mask = warpCanvasPerspective(ch.mask, quad, outW, outH, true)
      ch._v++
    }
    if (doc.savedPaths?.length) {
      doc.savedPaths = doc.savedPaths.map(path => ({
        ...path,
        anchors: path.anchors.map(mapAnchor),
      }))
    }
    if (doc.colorSamplers?.length) {
      doc.colorSamplers = doc.colorSamplers
        .map(s => ({ ...s, ...projectPoint(forward, s) }))
        .filter(s => s.x >= 0 && s.y >= 0 && s.x < outW && s.y < outH)
    }
    // Projective transforms do not in general preserve horizontal/vertical
    // guides, so retaining their old scalar positions would be misleading.
    doc.guides = []

    doc.width = outW
    doc.height = outH
    if (Number.isFinite(opts.resolutionPpi) && Number(opts.resolutionPpi) > 0) {
      doc.resolutionPpi = clamp(Number(opts.resolutionPpi), 1, 12000)
    }
    doc._epoch++
    invalidateFlat(doc)
    this.pushHistory('Perspective Crop')
    this.emit()
  }

  cropTo(rect: Rect, opts: { deletePixels?: boolean; targetW?: number; targetH?: number; resolutionPpi?: number; historyLabel?: string } = {}) {
    const doc = this.activeDoc
    if (!doc) return
    this.syncPendingHdrCanvasEdits(doc)
    // Photoshop-style crop can extend beyond the current canvas. Negative
    // origins / oversized crops add transparent canvas instead of being
    // silently clamped back into the old document.
    const x = Math.round(rect.x)
    const y = Math.round(rect.y)
    const w = Math.max(1, Math.round(rect.w))
    const h = Math.max(1, Math.round(rect.h))
    const deletePixels = opts.deletePixels !== false

    for (const l of doc.layers) {
      if (l.canvas && l.kind === 'raster') {
        if (deletePixels) {
          // destructive crop: discard raster pixels outside the new frame
          if (l.hdrPixels) {
            const pixels = cropHdrPixels(l.hdrPixels, l.canvas.width, l.canvas.height,
              w, h, x - (l.offsetX ?? 0), y - (l.offsetY ?? 0))
            l.hdrPixels = pixels
            l.canvas = hdrFloat32ToPreviewCanvas(pixels, w, h, 'srgb')
            l._hdrPreviewBefore = null
          } else {
            const next = createCanvas(w, h, canvasProfile(l.canvas))
            ctx2d(next).drawImage(l.canvas, (l.offsetX ?? 0) - x, (l.offsetY ?? 0) - y)
            l.canvas = next
          }
          l.offsetX = 0
          l.offsetY = 0
        } else {
          // non-destructive crop: preserve the full raster backing store and
          // only change its registration relative to the new document frame.
          l.offsetX = (l.offsetX ?? 0) - x
          l.offsetY = (l.offsetY ?? 0) - y
        }
      } else if (l.canvas) {
        // derived/cache canvases are rebuilt in the new document space.
        const next = createCanvas(w, h)
        ctx2d(next).drawImage(l.canvas, -x, -y)
        l.canvas = next
      }
      if (l.mask) {
        const next = createCanvas(w, h)
        ctx2d(next).drawImage(l.mask, -x, -y)
        l.mask = next
      }
      if (l.transform) {
        l.transform = {
          ...l.transform,
          x: l.transform.x - x,
          y: l.transform.y - y,
          quad: l.transform.quad?.map(p => ({ x: p.x - x, y: p.y - y })) as typeof l.transform.quad,
        }
      }
      if (l.text) { l.text.x -= x; l.text.y -= y }
      if (l.shape) {
        l.shape.x -= x; l.shape.y -= y
        if (l.shape.shape === 'path' && l.shape.pathAnchors?.length) {
          l.shape.pathAnchors = l.shape.pathAnchors.map(a => ({ ...a, x: a.x - x, y: a.y - y }))
        }
        if (l.shape.vectorPaint) l.shape.vectorPaint = mapVectorPaintGeometry(l.shape.vectorPaint, a => ({ ...a, x: a.x - x, y: a.y - y }))
      }
      if (l.vectorMask) {
        l.vectorMask = mapVectorMask(l.vectorMask, a => ({ ...a, x: a.x - x, y: a.y - y }))
      }
      l._v++; l._mv++
    }
    if (doc.selection) {
      const next = createCanvas(w, h)
      ctx2d(next).drawImage(doc.selection.mask, -x, -y)
      doc.selection = selectionFromMask(next, doc.selection._v + 1)
    }
    for (const ch of doc.savedChannels) {
      const next = createCanvas(w, h)
      ctx2d(next).drawImage(ch.mask, -x, -y)
      ch.mask = next; ch._v++
    }
    if (doc.colorSamplers?.length) {
      doc.colorSamplers = doc.colorSamplers
        .map(s => ({ ...s, x: s.x - x, y: s.y - y }))
        .filter(s => s.x >= 0 && s.y >= 0 && s.x < w && s.y < h)
    }
    if (doc.savedPaths?.length) {
      doc.savedPaths = doc.savedPaths.map(path => ({
        ...path,
        anchors: path.anchors.map(a => ({ ...a, x: a.x - x, y: a.y - y })),
      }))
    }
    if (doc.guides?.length) {
      doc.guides = doc.guides
        .map(g => ({ ...g, pos: g.pos - (g.orientation === 'v' ? x : y) }))
        .filter(g => g.pos >= 0 && g.pos <= (g.orientation === 'v' ? w : h))
    }
    if (doc.measurements?.length) {
      doc.measurements = doc.measurements.map(measurement => ({
        ...measurement,
        segments: measurement.segments.map(seg => ({
          a: { x: seg.a.x - x, y: seg.a.y - y },
          b: { x: seg.b.x - x, y: seg.b.y - y },
        })),
      }))
    }
    if (doc.frames?.length) {
      doc.frames = doc.frames.map(frame => ({
        ...frame, layers: Object.fromEntries(Object.entries(frame.layers).map(([id, entry]) => [
          id, { ...entry, x: entry.x === undefined ? undefined : entry.x - x,
            y: entry.y === undefined ? undefined : entry.y - y },
        ])),
      }))
    }

    if (doc.artboards?.length) {
      doc.artboards = translateArtboards(doc.artboards, doc.width, doc.height, -x, -y, w, h)
      if (!doc.artboards.some(a => a.id === doc.activeArtboardId)) doc.activeArtboardId = doc.artboards[0]?.id ?? null
    }
    doc.width = w
    doc.height = h
    doc._epoch++
    invalidateFlat(doc)

    const targetW = opts.targetW && opts.targetW > 0 ? Math.round(opts.targetW) : w
    const targetH = opts.targetH && opts.targetH > 0 ? Math.round(opts.targetH) : h
    if (targetW !== w || targetH !== h) this.rescaleDocumentData(doc, targetW, targetH)

    const resized = targetW !== w || targetH !== h
    if (Number.isFinite(opts.resolutionPpi) && Number(opts.resolutionPpi) > 0) {
      doc.resolutionPpi = clamp(Number(opts.resolutionPpi), 1, 12000)
    }
    const cropLabel = resized
      ? (deletePixels ? 'Crop & Resize' : 'Crop & Resize (Preserve Pixels)')
      : (deletePixels ? 'Crop' : 'Crop (Preserve Pixels)')
    this.pushHistory(opts.historyLabel ?? cropLabel)
    this.recordStep({
      op: 'crop',
      args: { x, y, w, h, deletePixels, targetW: resized ? targetW : undefined, targetH: resized ? targetH : undefined, resolutionPpi: doc.resolutionPpi ?? 72 },
      label: opts.historyLabel ?? cropLabel,
    })
    this.emit()
  }

  /** Image > Reveal All: expand the frame to include visible off-canvas
   * content without destructively trimming any raster backing stores. */
  revealAll(): boolean {
    const doc = this.activeDoc
    if (!doc) return false
    this.syncPendingHdrCanvasEdits(doc)
    let left = 0, top = 0, right = doc.width, bottom = doc.height
    let found = false
    for (const layer of doc.layers) {
      if (!layer.visible || layer.kind === 'adjustment') continue
      let bounds: Rect | null = null
      if (layer.kind === 'raster' && layer.canvas) {
        const cw = layer.canvas.width, ch = layer.canvas.height
        const hdr = layer.hdrPixels
        const pixels = hdr ? null : getImageData(layer.canvas).data
        let minX = cw, minY = ch, maxX = -1, maxY = -1
        for (let y = 0; y < ch; y++) {
          for (let x = 0; x < cw; x++) {
            const a = hdr ? hdr[(y * cw + x) * 4 + 3] : pixels![(y * cw + x) * 4 + 3]
            if (a <= 0) continue
            minX = Math.min(minX, x); minY = Math.min(minY, y)
            maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
          }
        }
        if (maxX >= minX && maxY >= minY) {
          bounds = { x: (layer.offsetX ?? 0) + minX, y: (layer.offsetY ?? 0) + minY,
            w: maxX - minX + 1, h: maxY - minY + 1 }
        }
      } else {
        bounds = this.layerContentRect(layer.id)
      }
      if (!bounds) continue
      found = true
      left = Math.min(left, Math.floor(bounds.x))
      top = Math.min(top, Math.floor(bounds.y))
      right = Math.max(right, Math.ceil(bounds.x + bounds.w))
      bottom = Math.max(bottom, Math.ceil(bounds.y + bounds.h))
    }
    if (!found || (left === 0 && top === 0 && right === doc.width && bottom === doc.height)) return false
    const width = right - left, height = bottom - top
    if (width > 32768 || height > 32768 || width * height > 80_000_000) {
      this.ui?.toast('Reveal All would create an excessively large canvas', 'error')
      return false
    }
    this.cropTo({ x: left, y: top, w: width, h: height },
      { deletePixels: false, historyLabel: 'Reveal All' })
    return true
  }

  resizeCanvas(opts: { w: number; h: number; anchor: 'center' | 'top-left' | 'top' | 'top-right' | 'left' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right' }) {
    const doc = this.activeDoc
    if (!doc) return
    const w = Math.max(1, Math.round(opts.w)), h = Math.max(1, Math.round(opts.h))
    if (w === doc.width && h === doc.height) return
    let dx = 0, dy = 0
    const dw = w - doc.width, dh = h - doc.height
    // Canvas Size keeps every registration shift integral. For odd deltas the
    // start (left/top) side receives Math.floor(delta / 2) and the far side
    // receives the remainder, so dx/dy — and every offsetX/offsetY, transform
    // x/y, text/shape position, mask, guide, sampler, frame and artboard
    // translation derived from them — stay whole pixels for all 9 anchors in
    // both grow and shrink directions. The per-side amounts always sum to delta.
    if (opts.anchor.includes('left')) dx = 0
    else if (opts.anchor.includes('right')) dx = dw
    else dx = Math.floor(dw / 2)      // center: start side floor(delta/2), far side the remainder
    if (opts.anchor.includes('top')) dy = 0
    else if (opts.anchor.includes('bottom')) dy = dh
    else dy = Math.floor(dh / 2)      // center: start side floor(delta/2), far side the remainder
    for (const l of doc.layers) {
      if (l.canvas && l.kind === 'raster') {
        // shift the registration — the pixels themselves don't need to move
        l.offsetX = (l.offsetX ?? 0) + dx
        l.offsetY = (l.offsetY ?? 0) + dy
      } else if (l.canvas) {
        const c = createCanvas(w, h)
        ctx2d(c).drawImage(l.canvas, dx, dy)
        l.canvas = c
      }
      if (l.mask) {
        const c = createCanvas(w, h)
        ctx2d(c).drawImage(l.mask, dx, dy)
        l.mask = c
      }
      if (l.transform) {
        l.transform = {
          ...l.transform,
          x: l.transform.x + dx,
          y: l.transform.y + dy,
          quad: l.transform.quad?.map(p => ({ x: p.x + dx, y: p.y + dy })) as typeof l.transform.quad,
        }
      }
      if (l.text) { l.text.x += dx; l.text.y += dy }
      if (l.shape) {
        l.shape.x += dx; l.shape.y += dy
        if (l.shape.shape === 'path' && l.shape.pathAnchors?.length) {
          l.shape.pathAnchors = l.shape.pathAnchors.map(a => ({ ...a, x: a.x + dx, y: a.y + dy }))
        }
        if (l.shape.vectorPaint) l.shape.vectorPaint = mapVectorPaintGeometry(l.shape.vectorPaint, a => ({ ...a, x: a.x + dx, y: a.y + dy }))
      }
      if (l.vectorMask) {
        l.vectorMask = mapVectorMask(l.vectorMask, a => ({ ...a, x: a.x + dx, y: a.y + dy }))
      }
      l._v++; l._mv++
    }
    // Canvas Size must translate all document-space masks and geometry, not
    // merely the visible layer canvases. Leaving old-size selection/channel
    // masks causes invalid bounds and misregistered subsequent edits.
    if (doc.selection) {
      const mask = createCanvas(w, h)
      ctx2d(mask).drawImage(doc.selection.mask, dx, dy)
      doc.selection = selectionFromMask(mask, doc.selection._v + 1)
    }
    for (const channel of doc.savedChannels) {
      const mask = createCanvas(w, h)
      ctx2d(mask).drawImage(channel.mask, dx, dy)
      channel.mask = mask
      channel._v++
    }
    if (doc.savedPaths?.length) {
      doc.savedPaths = doc.savedPaths.map(path => ({
        ...path, anchors: path.anchors.map(a => ({ ...a, x: a.x + dx, y: a.y + dy })),
      }))
    }
    if (doc.guides?.length) {
      doc.guides = doc.guides
        .map(g => ({ ...g, pos: g.pos + (g.orientation === 'v' ? dx : dy) }))
        .filter(g => g.pos >= 0 && g.pos <= (g.orientation === 'v' ? w : h))
    }
    if (doc.measurements?.length) {
      doc.measurements = doc.measurements.map(measurement => ({
        ...measurement,
        segments: measurement.segments.map(segment => ({
          a: { x: segment.a.x + dx, y: segment.a.y + dy },
          b: { x: segment.b.x + dx, y: segment.b.y + dy },
        })),
      }))
    }
    if (doc.frames?.length) {
      doc.frames = doc.frames.map(frame => ({
        ...frame,
        layers: Object.fromEntries(Object.entries(frame.layers).map(([id, entry]) => [
          id, {
            ...entry,
            x: entry.x === undefined ? undefined : entry.x + dx,
            y: entry.y === undefined ? undefined : entry.y + dy,
          },
        ])),
      }))
    }
    if (doc.colorSamplers?.length) {
      doc.colorSamplers = doc.colorSamplers
        .map(s => ({ ...s, x: s.x + dx, y: s.y + dy }))
        .filter(s => s.x >= 0 && s.y >= 0 && s.x < w && s.y < h)
    }
    if (doc.artboards?.length) {
      doc.artboards = translateArtboards(doc.artboards, doc.width, doc.height, dx, dy, w, h)
      if (!doc.artboards.some(a => a.id === doc.activeArtboardId)) doc.activeArtboardId = doc.artboards[0]?.id ?? null
    }
    doc.width = w; doc.height = h
    doc._epoch++
    invalidateFlat(doc)
    this.pushHistory('Canvas Size')
    this.emit()
  }

  resizeImage(opts: { w: number; h: number; resolutionPpi?: number; resample?: boolean }) {
    const doc = this.activeDoc
    if (!doc) return
    const w = Math.max(1, Math.round(opts.w))
    const h = Math.max(1, Math.round(opts.h))
    const ppi = clamp(Number(opts.resolutionPpi) || doc.resolutionPpi || 72, 1, 12000)
    const resample = opts.resample !== false
    const pixelsChanged = resample && (w !== doc.width || h !== doc.height)
    const resolutionChanged = Math.abs(ppi - (doc.resolutionPpi ?? 72)) > 1e-6
    if (!pixelsChanged && !resolutionChanged) return
    if (pixelsChanged) this.rescaleDocumentData(doc, w, h)
    doc.resolutionPpi = ppi
    this.pushHistory('Image Size')
    this.recordStep({
      op: 'resizeImage',
      args: { w: doc.width, h: doc.height, resolutionPpi: ppi, resample },
      label: 'Image Size',
    })
    this.emit()
  }

  // ================================================== AI upscaler
  /**
   * AI Upscale — Lanczos-3 resampling with edge-adaptive detail enhancement
   * and a pre-pass denoise. Scales the whole document in place, preserving
   * layer structure: raster canvases get the full smart pipeline, masks and
   * smart-object sources get clean Lanczos, text/shape layers re-render
   * crisply from their (scaled) specs. History + action-recorded.
   */
  async aiUpscale(opts: {
    scale?: number; detail?: number; denoise?: number
    onProgress?: (p: number) => void
  }): Promise<boolean> {
    const doc = this.activeDoc
    if (!doc) { this.ui?.toast('No active document', 'error'); return false }
    if (doc.layers.some(l => l.kind === 'raster' && l.hdrPixels)) {
      this.ui?.toast('AI Upscale is disabled for 32-bit HDR until the Float32 upscaler is available', 'info')
      return false
    }
    const scale = clamp(opts.scale ?? 2, 0.25, 4)
    const w = Math.max(1, Math.round(doc.width * scale))
    const h = Math.max(1, Math.round(doc.height * scale))
    if (w * h > 40_000_000) {
      this.ui?.toast('Result would exceed 40 MP — pick a smaller scale', 'error')
      return false
    }
    const sx = w / doc.width, sy = h / doc.height
    const detail = opts.detail ?? 55
    const denoise = opts.denoise ?? 20
    const onProgress = opts.onProgress
    const layers = doc.layers
    const per = 1 / Math.max(1, layers.length)
    let done = 0

    for (const l of layers) {
      if (l.kind === 'raster' && l.canvas) {
        // full smart pipeline on pixel layers
        const src = cloneCanvas(l.canvas)
        l.canvas = await imageOps.upscaleSmart(src, {
          scale, detail, denoise,
          onProgress: p => onProgress?.(clamp(done * per + p * per, 0, 1)),
        })
        l.offsetX = (l.offsetX ?? 0) * sx
        l.offsetY = (l.offsetY ?? 0) * sy
      } else if (l.canvas) {
        // text/shape cache canvases — plain Lanczos (spec re-render stays crisp)
        l.canvas = await imageOps.lanczosResample(l.canvas, Math.round(l.canvas.width * sx), Math.round(l.canvas.height * sy))
      }
      if (l.mask) l.mask = await imageOps.lanczosResample(l.mask, Math.round(l.mask.width * sx), Math.round(l.mask.height * sy))
      if (l.source) {
        // smart-object source: clean Lanczos only (filters re-apply after).
        // NOTE: transform.scale is applied to the source at render time
        // (prepareLayer: ctx.scale(t.scale) over the source bitmap), and the
        // source is already resized by sx/sy here — so transform.scale must
        // stay UNCHANGED or the layer would render at sx² (double-scale).
        l.source = await imageOps.lanczosResample(l.source, Math.round(l.source.width * sx), Math.round(l.source.height * sy))
        if (l.transform) {
          l.transform = {
            ...l.transform,
            x: l.transform.x * sx,
            y: l.transform.y * sy,
            quad: l.transform.quad?.map(p => ({ x: p.x * sx, y: p.y * sy })) as typeof l.transform.quad,
          }
        }
      }
      if (l.text) { l.text.x *= sx; l.text.y *= sy; l.text.fontSize *= sy }
      if (l.shape) {
        l.shape.x *= sx; l.shape.y *= sy; l.shape.w *= sx; l.shape.h *= sy
        l.shape.radius *= Math.min(sx, sy); l.shape.strokeWidth *= Math.min(sx, sy)
      }
      l._v++; l._mv++
      done++
      onProgress?.(done * per)
    }
    if (doc.selection) {
      const c = await imageOps.lanczosResample(doc.selection.mask, w, h)
      doc.selection = { ...doc.selection, mask: c, _v: doc.selection._v + 1, _paths: null, _pathsV: 0 }
    }
    for (const ch of doc.savedChannels) {
      ch.mask = await imageOps.lanczosResample(ch.mask, w, h)
      ch._v++
    }
    if (doc.colorSamplers?.length) {
      doc.colorSamplers = doc.colorSamplers.map(s => ({ ...s, x: s.x * sx, y: s.y * sy }))
    }
    if (doc.artboards?.length) {
      doc.artboards = scaleArtboards(doc.artboards, doc.width, doc.height, w, h)
      if (!doc.artboards.some(a => a.id === doc.activeArtboardId)) doc.activeArtboardId = doc.artboards[0]?.id ?? null
    }
    doc.width = w; doc.height = h
    doc._epoch++
    invalidateFlat(doc)
    // keep the CURRENT zoom (Photoshop behavior): the bigger document now
    // shows more pixels on screen at the same zoom — the extra resolution is
    // immediately visible instead of being re-fit to the same screen size.
    this.pushHistory(`AI Upscale ×${scale.toFixed(2).replace(/\.?0+$/, '')}`)
    this.recordStep({ op: 'aiUpscale', args: { scale, detail, denoise }, label: 'AI Upscale' })
    this.emit()
    onProgress?.(1)
    this.ui?.toast(`AI Upscale ×${scale.toFixed(2).replace(/\.?0+$/, '')} — ${w} × ${h} px. Zoom in (Ctrl+) to inspect the detail; Ctrl+0 re-fits.`, 'success')
    return true
  }

  rotateCanvas(deg: number) {
    const doc = this.activeDoc
    if (!doc) return
    if (!Number.isFinite(deg)) return
    this.syncPendingHdrCanvasEdits(doc)
    const rad = (deg * Math.PI) / 180
    const rc = Math.cos(rad), rs = Math.sin(rad)
    const cos = Math.abs(rc), sin = Math.abs(rs)
    const w = Math.max(1, Math.round(doc.width * cos + doc.height * sin))
    const h = Math.max(1, Math.round(doc.width * sin + doc.height * cos))
    const exactTurn = Math.abs(deg / 90 - Math.round(deg / 90)) < 1e-8
    const hdrRotated = new Map<string, Float32Array>()
    for (const layer of doc.layers) {
      if (layer.kind !== 'raster' || !layer.canvas || !layer.hdrPixels) continue
      const source = cropHdrPixels(layer.hdrPixels, layer.canvas.width, layer.canvas.height,
        doc.width, doc.height, -(layer.offsetX ?? 0), -(layer.offsetY ?? 0))
      hdrRotated.set(layer.id, exactTurn
        ? rotateHdrPixels(source, doc.width, doc.height, Math.round(deg / 90) * 90)
        : affineHdrPixels(source, doc.width, doc.height, w, h, {
            sourceCenterX: doc.width / 2, sourceCenterY: doc.height / 2,
            rotationRadians: rad, scale: 1,
          }))
    }
    const rotateCanvasPixels = (src: HTMLCanvasElement): HTMLCanvasElement => {
      const c = createCanvas(w, h)
      const ctx = ctx2d(c)
      ctx.translate(w / 2, h / 2)
      ctx.rotate(rad)
      ctx.drawImage(src, -doc.width / 2, -doc.height / 2)
      return c
    }
    // offset raster layers: bake to doc-space first (the rotation math above
    // assumes layer canvases are doc-registered)
    for (const l of doc.layers) {
      if (l.kind === 'raster' && l.canvas && (l.offsetX || l.offsetY)) {
        const baked = createCanvas(doc.width, doc.height)
        ctx2d(baked).drawImage(l.canvas, l.offsetX ?? 0, l.offsetY ?? 0)
        l.canvas = baked
        l.offsetX = 0
        l.offsetY = 0
      }
    }
    for (const l of doc.layers) {
      if (l.canvas) l.canvas = rotateCanvasPixels(l.canvas)
      if (hdrRotated.has(l.id)) {
        l.hdrPixels = hdrRotated.get(l.id)!
        l.canvas = hdrFloat32ToPreviewCanvas(l.hdrPixels, w, h, 'srgb')
        l._hdrPreviewBefore = null
      }
      if (l.mask) l.mask = rotateCanvasPixels(l.mask)
      if (l.transform) {
        const t = l.transform
        const mapPoint = (p: Point2): Point2 => {
          const ox = p.x - doc.width / 2, oy = p.y - doc.height / 2
          return { x: w / 2 + ox * rc - oy * rs, y: h / 2 + ox * rs + oy * rc }
        }
        if (l.kind === 'smart' && l.source) {
          const quad = this.layerTransformQuad(l.id)
          const nextQuad = quad?.map(mapPoint) as typeof t.quad
          const center = mapPoint({ x: t.x, y: t.y })
          l.transform = { ...t, x: center.x, y: center.y, rotation: t.rotation + rad, quad: nextQuad }
          // Smart Object source pixels remain untouched; placement rotates.
        } else {
          const center = mapPoint({ x: t.x, y: t.y })
          l.transform = { ...t, x: center.x, y: center.y, rotation: t.rotation + rad }
        }
      }
      if (l.text) {
        const ox = l.text.x - doc.width / 2, oy = l.text.y - doc.height / 2
        l.text.x = w / 2 + ox * rc - oy * rs
        l.text.y = h / 2 + ox * rs + oy * rc
      }
      if (l.shape) {
        const ox = l.shape.x - doc.width / 2, oy = l.shape.y - doc.height / 2
        l.shape.x = w / 2 + ox * rc - oy * rs
        l.shape.y = h / 2 + ox * rs + oy * rc
      }
      l._v++; l._mv++
    }
    if (doc.selection) {
      doc.selection = { ...doc.selection, mask: rotateCanvasPixels(doc.selection.mask), _v: doc.selection._v + 1 }
    }
    if (doc.colorSamplers?.length) {
      doc.colorSamplers = doc.colorSamplers.map(s => {
        const ox = s.x - doc.width / 2, oy = s.y - doc.height / 2
        return { ...s, x: w / 2 + ox * rc - oy * rs, y: h / 2 + ox * rs + oy * rc }
      })
    }
    doc.width = w; doc.height = h
    doc._epoch++
    invalidateFlat(doc)
    this.pushHistory(`Rotate Canvas ${deg}°`)
    this.emit()
  }

  flipCanvas(dir: 'horizontal' | 'vertical') {
    const doc = this.activeDoc
    if (!doc) return
    this.syncPendingHdrCanvasEdits(doc)
    const flip = (src: HTMLCanvasElement): HTMLCanvasElement => {
      const c = createCanvas(src.width, src.height)
      const ctx = ctx2d(c)
      ctx.translate(dir === 'horizontal' ? src.width : 0, dir === 'vertical' ? src.height : 0)
      ctx.scale(dir === 'horizontal' ? -1 : 1, dir === 'vertical' ? -1 : 1)
      ctx.drawImage(src, 0, 0)
      return c
    }
    for (const l of doc.layers) {
      if (l.canvas) l.canvas = flip(l.canvas)
      if (l.kind === 'raster' && l.canvas && l.hdrPixels) {
        l.hdrPixels = flipHdrPixels(l.hdrPixels, l.canvas.width, l.canvas.height, dir)
        l.canvas = hdrFloat32ToPreviewCanvas(l.hdrPixels, l.canvas.width, l.canvas.height, 'srgb')
        l._hdrPreviewBefore = null
      }
      if (l.mask) l.mask = flip(l.mask)
      if (l.source && l.kind !== 'smart') l.source = flip(l.source)
      if (l.kind === 'raster' && l.canvas) {
        // mirror the registration so the flipped pixels land at the mirrored doc rect
        if (dir === 'horizontal') l.offsetX = doc.width - (l.offsetX ?? 0) - l.canvas.width
        else l.offsetY = doc.height - (l.offsetY ?? 0) - l.canvas.height
      }
      if (l.transform) {
        const t = l.transform
        if (l.kind === 'smart' && l.source) {
          const quad = this.layerTransformQuad(l.id)
          const nextQuad = quad?.map(p => ({
            x: dir === 'horizontal' ? doc.width - p.x : p.x,
            y: dir === 'vertical' ? doc.height - p.y : p.y,
          })) as typeof t.quad
          l.transform = {
            ...t,
            x: dir === 'horizontal' ? doc.width - t.x : t.x,
            y: dir === 'vertical' ? doc.height - t.y : t.y,
            rotation: -t.rotation,
            quad: nextQuad,
          }
        } else {
          l.transform = {
            ...t,
            x: dir === 'horizontal' ? doc.width - t.x : t.x,
            y: dir === 'vertical' ? doc.height - t.y : t.y,
            rotation: -t.rotation,
          }
        }
      }
      l._v++; l._mv++
    }
    if (doc.selection) doc.selection = { ...doc.selection, mask: flip(doc.selection.mask), _v: doc.selection._v + 1 }
    if (doc.colorSamplers?.length) {
      doc.colorSamplers = doc.colorSamplers.map(s => ({
        ...s,
        x: dir === 'horizontal' ? doc.width - 1 - s.x : s.x,
        y: dir === 'vertical' ? doc.height - 1 - s.y : s.y,
      }))
    }
    doc._epoch++
    invalidateFlat(doc)
    this.pushHistory(`Flip Canvas ${dir}`)
    this.emit()
  }

  /** Free Transform — scale/rotate around the layer's CONTENT center, then
   *  translate by (x,y) doc px.
   *  · opts.x / opts.y are TRANSLATIONS in document pixels (matching the
   *    Transform dialog's "Offset X/Y (px)" fields) — NOT absolute
   *    positions. (The old code treated them as absolute for smart layers,
   *    so the dialog's default 0/0 teleported the layer's center to the
   *    doc's top-left corner → "layer turned invisible".)
   *  · opts.scale is an absolute scale factor (1 = unchanged) applied about
   *    the content center; opts.rotation absolute degrees.
   *  · Smart layers: pure transform fields (non-destructive, re-editable).
   *  · Raster layers: ONE high-quality resample into a rotation-AABB-sized
   *    canvas, re-registered so the content center stays fixed in doc space
   *    (off-canvas pixels hang off like any moved layer — Photoshop parity).
   *    The old code cropped to the FIRST opaque row (broken early-exit
   *    bounds scan), collapsing the layer to a sliver → invisible.
   *  · Text/shape layers: spec fields scaled about the content center. */
  freeTransformLayer(
    id: string,
    opts: { x?: number; y?: number; scale?: number; rotation?: number },
    scope: LayerStackScope = 'view',
  ) {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer) return
    if (this.refuseLayerTargetScope('Free Transform', id, scope)) return
    if (layer.kind === 'adjustment') { this.ui?.toast('Adjustment layers have no pixels to transform', 'error'); return }
    if (layer.locked) { this.ui?.toast('Layer is locked', 'error'); return }
    // Merge pending Canvas2D painting edits before reading the authoritative
    // scene-linear Float32 pixels for a direct high-precision transform.
    if (layer.kind === 'raster' && layer.hdrPixels) this.syncPendingHdrCanvasEdits(doc)
    const s = Math.max(0.01, opts.scale ?? 1)
    const rot = ((opts.rotation ?? 0) * Math.PI) / 180
    const tx = opts.x ?? 0, ty = opts.y ?? 0

    if (layer.kind === 'smart') {
      if (!layer.transform) layer.transform = { x: doc.width / 2, y: doc.height / 2, scale: 1, rotation: 0 }
      const t = layer.transform
      layer.transform = {
        x: t.x + tx, y: t.y + ty,
        scale: s, rotation: rot,
      }
      layer._v++
      invalidateFlat(doc)
      this.pushHistory('Free Transform')
      this.emit()
      return
    }

    const r = this.layerContentRect(id)
    if (!r || r.w < 1 || r.h < 1) { this.ui?.toast('This layer has no content to transform', 'error'); return }
    // content center in doc space (pre-transform) + translation
    const cxDoc = r.x + r.w / 2 + tx
    const cyDoc = r.y + r.h / 2 + ty

    if (layer.kind === 'text' && layer.text) {
      const t = layer.text
      layer.text = {
        ...t,
        fontSize: Math.max(1, t.fontSize * s),
        x: Math.round(cxDoc - (r.w * s) / 2),
        y: Math.round(cyDoc - (r.h * s) / 2),
      }
      layer._v++
      invalidateFlat(doc)
      this.pushHistory('Free Transform')
      this.emit()
      return
    }
    if (layer.kind === 'shape' && layer.shape) {
      const sp = layer.shape
      layer.shape = {
        ...sp,
        w: sp.w * s, h: sp.h * s,
        x: Math.round(cxDoc - (r.w * s) / 2),
        y: Math.round(cyDoc - (r.h * s) / 2),
      }
      layer._v++
      invalidateFlat(doc)
      this.pushHistory('Free Transform')
      this.emit()
      return
    }

    // raster: bake once around the content center
    if (!layer.canvas) return
    const src = layer.canvas
    // FULL content-bounds scan (the old early-exit scan found only the first
    // opaque row — everything below was discarded)
    const hd = layer.kind === 'raster' ? layer.hdrPixels : null
    const d = hd ? null : getImageData(src).data
    let minX = src.width, minY = src.height, maxX = -1, maxY = -1
    for (let y = 0; y < src.height; y++) {
      const row = y * src.width
      for (let x = 0; x < src.width; x++) {
        if ((hd ? hd[(row + x) * 4 + 3] : d![(row + x) * 4 + 3]) > 0) {
          if (x < minX) minX = x; if (x > maxX) maxX = x
          if (y < minY) minY = y; if (y > maxY) maxY = y
        }
      }
    }
    if (maxX < minX || maxY < minY) { this.ui?.toast('This layer has no content to transform', 'error'); return }
    const bw = maxX - minX + 1, bh = maxY - minY + 1
    // transformed content AABB (rotation-aware), 2px margin for AA edges
    const cos = Math.abs(Math.cos(rot)), sin = Math.abs(Math.sin(rot))
    const nw = Math.max(1, Math.ceil(bw * s * cos + bh * s * sin) + 2)
    const nh = Math.max(1, Math.ceil(bw * s * sin + bh * s * cos) + 2)
    if (hd) {
      // Rotate+scale the true HDR buffer, preserving scene-linear values > 1.
      layer.hdrPixels = affineHdrPixels(hd, src.width, src.height, nw, nh, {
        sourceCenterX: minX + bw / 2,
        sourceCenterY: minY + bh / 2,
        rotationRadians: rot,
        scale: s,
      })
      layer.canvas = hdrFloat32ToPreviewCanvas(layer.hdrPixels, nw, nh, 'srgb')
      layer._hdrPreviewBefore = null
    } else {
      const out = createCanvas(nw, nh, canvasProfile(src))
      const c = ctx2d(out)
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = 'high'
      c.translate(nw / 2, nh / 2)
      c.rotate(rot)
      c.scale(s, s)
      // Draw source around the content center; transparent margins are harmless.
      c.drawImage(src, -(minX + bw / 2), -(minY + bh / 2))
      layer.canvas = out
    }
    // re-register: content center fixed at (cxDoc, cyDoc)
    layer.offsetX = Math.round(cxDoc - nw / 2)
    layer.offsetY = Math.round(cyDoc - nh / 2)
    layer._v++
    invalidateFlat(doc)
    this.pushHistory('Free Transform')
    this.emit()
  }


  /** Current transform quad in document coordinates (TL, TR, BR, BL). */
  layerTransformQuad(id: string): [Point2, Point2, Point2, Point2] | null {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer) return null
    if (layer.kind === 'smart' && layer.source) {
      const t = layer.transform ?? { x: doc.width / 2, y: doc.height / 2, scale: 1, rotation: 0 }
      if (t.quad?.length === 4) return t.quad.map(p => ({ ...p })) as [Point2, Point2, Point2, Point2]
      const hw = layer.source.width * t.scale / 2
      const hh = layer.source.height * t.scale / 2
      const cos = Math.cos(t.rotation), sin = Math.sin(t.rotation)
      const map = (x: number, y: number): Point2 => ({
        x: t.x + x * cos - y * sin,
        y: t.y + x * sin + y * cos,
      })
      return [map(-hw, -hh), map(hw, -hh), map(hw, hh), map(-hw, hh)]
    }
    const r = this.layerContentRect(id)
    if (!r) return null
    return [
      { x: r.x, y: r.y },
      { x: r.x + r.w, y: r.y },
      { x: r.x + r.w, y: r.y + r.h },
      { x: r.x, y: r.y + r.h },
    ]
  }

  layerWarpMesh(id: string, cols = 3, rows = 3): TransformWarpSpec {
    const layer = this.layerById(id)
    const existing = layer?.kind === 'smart' ? validateWarpMesh(layer.transform?.warp) : null
    return existing ? cloneWarpMesh(existing) : regularWarpMesh(cols, rows)
  }

  private transformReferencePoint(quad: Point2[], ref: TransformReference): Point2 {
    const xs = quad.map(p => p.x), ys = quad.map(p => p.y)
    const x0 = Math.min(...xs), x1 = Math.max(...xs)
    const y0 = Math.min(...ys), y1 = Math.max(...ys)
    const xf = ref.endsWith('l') ? 0 : ref.endsWith('r') ? 1 : .5
    const yf = ref.startsWith('t') ? 0 : ref.startsWith('b') ? 1 : .5
    return { x: x0 + (x1 - x0) * xf, y: y0 + (y1 - y0) * yf }
  }

  private transformedQuad(base: [Point2, Point2, Point2, Point2], cmd: LayerTransformCommand): [Point2, Point2, Point2, Point2] {
    const tx = Number(cmd.x) || 0, ty = Number(cmd.y) || 0
    if (cmd.mode === 'distort') {
      const o = cmd.cornerOffsets ?? [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]
      return base.map((p, i) => ({ x: p.x + (o[i]?.x || 0) + tx, y: p.y + (o[i]?.y || 0) + ty })) as [Point2, Point2, Point2, Point2]
    }
    if (cmd.mode === 'perspective') {
      const xs = base.map(p => p.x), ys = base.map(p => p.y)
      const w = Math.max(1, Math.max(...xs) - Math.min(...xs))
      const h = Math.max(1, Math.max(...ys) - Math.min(...ys))
      const px = clamp(Number(cmd.perspectiveX) || 0, -100, 100) / 200 * w
      const py = clamp(Number(cmd.perspectiveY) || 0, -100, 100) / 200 * h
      const out: [Point2, Point2, Point2, Point2] = base.map(p => ({ ...p })) as any
      // Horizontal: positive narrows the top / widens the bottom.
      out[0].x += px; out[1].x -= px; out[2].x += px; out[3].x -= px
      // Vertical: positive narrows the left / widens the right.
      out[0].y += py; out[3].y -= py; out[1].y -= py; out[2].y += py
      for (const p of out) { p.x += tx; p.y += ty }
      return out
    }

    const referenceQuad: [Point2, Point2, Point2, Point2] = cmd.referenceBounds
      ? [
          { x: cmd.referenceBounds.x, y: cmd.referenceBounds.y },
          { x: cmd.referenceBounds.x + cmd.referenceBounds.w, y: cmd.referenceBounds.y },
          { x: cmd.referenceBounds.x + cmd.referenceBounds.w, y: cmd.referenceBounds.y + cmd.referenceBounds.h },
          { x: cmd.referenceBounds.x, y: cmd.referenceBounds.y + cmd.referenceBounds.h },
        ]
      : base
    const ref = this.transformReferencePoint(referenceQuad, cmd.reference ?? 'mc')
    const sx = cmd.mode === 'rotate' || cmd.mode === 'skew' ? 1 : Math.max(.01, Number(cmd.scaleX) || 1)
    const sy = cmd.mode === 'rotate' || cmd.mode === 'skew' ? 1 : Math.max(.01, Number(cmd.scaleY) || 1)
    const skewX = cmd.mode === 'skew' ? Math.tan(clamp(Number(cmd.skewX) || 0, -80, 80) * Math.PI / 180) : 0
    const skewY = cmd.mode === 'skew' ? Math.tan(clamp(Number(cmd.skewY) || 0, -80, 80) * Math.PI / 180) : 0
    const rot = (cmd.mode === 'scale' || cmd.mode === 'skew' ? 0 : Number(cmd.rotation) || 0) * Math.PI / 180
    const cos = Math.cos(rot), sin = Math.sin(rot)
    return base.map(p => {
      const ox = p.x - ref.x, oy = p.y - ref.y
      const ax = ox * sx + oy * skewX
      const ay = oy * sy + ox * skewY
      return {
        x: ref.x + ax * cos - ay * sin + tx,
        y: ref.y + ax * sin + ay * cos + ty,
      }
    }) as [Point2, Point2, Point2, Point2]
  }

  private mapDocPointThroughWarp(
    point: Point2,
    sourceRect: Rect,
    mesh: TransformWarpSpec,
    quad: [Point2, Point2, Point2, Point2],
  ): Point2 {
    const normalized = {
      x: (point.x - sourceRect.x) / Math.max(1e-9, sourceRect.w),
      y: (point.y - sourceRect.y) / Math.max(1e-9, sourceRect.h),
    }
    const warped = mapNormalizedPointThroughWarp(normalized, mesh)
    return mapRectPointToQuad(warped, { x: 0, y: 0, w: 1, h: 1 }, quad)
  }

  private quadArea(q: Point2[]): number {
    let area = 0
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length]
      area += a.x * b.y - b.x * a.y
    }
    return Math.abs(area) / 2
  }

  /** Apply one shared affine transform to selected layers using their union bounds. */
  transformSelectedLayers(
    ids: string[],
    cmd: LayerTransformCommand,
    scope: LayerStackScope = 'view',
  ): boolean {
    const doc = this.activeDoc
    if (!doc) return false
    if (!['free', 'scale', 'rotate', 'skew'].includes(cmd.mode)) {
      this.ui?.toast('Distort, Perspective and Warp remain single-layer operations', 'info')
      return false
    }
    const requested = [...new Set(ids)]
    const eligible = scope === 'global'
      ? new Set(requested)
      : new Set(layersForActiveArtboard(
          doc.layers, doc.artboards ?? [], doc.activeArtboardId,
        ).map(layer => layer.id))
    // A Pages selection may span branches. A view-scoped transform acts only
    // on the layers visible in the active artboard; it never rejects or
    // mutates the rest of the cross-branch selection.
    const layers = requested
      .filter(id => eligible.has(id))
      .map(id => this.layerById(id))
      .filter((l): l is Layer => !!l)
    if (layers.length < 2) return false
    if (layers.some(l => l.locked || l.kind === 'adjustment')) {
      this.ui?.toast('Unlock all selected pixel layers before transforming the group', 'error')
      return false
    }
    if (layers.some(l => l.kind === 'raster' && l.hdrPixels)) {
      this.ui?.toast('Group transforms are not yet supported for 32-bit HDR raster layers', 'info')
      return false
    }
    const rects = layers.map(l => this.layerContentRect(l.id)).filter((r): r is Rect => !!r && r.w > 0 && r.h > 0)
    if (rects.length !== layers.length) {
      this.ui?.toast('Every selected layer must contain transformable content', 'error')
      return false
    }
    const x0 = Math.min(...rects.map(r => r.x)), y0 = Math.min(...rects.map(r => r.y))
    const x1 = Math.max(...rects.map(r => r.x + r.w)), y1 = Math.max(...rects.map(r => r.y + r.h))
    const sharedCommand = { ...structuredClone(cmd), referenceBounds: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } }
    // Validate the complete group before mutating any member. A single layer
    // collapsing or lacking a transform quad must not leave a partial group
    // transform or create an empty undo entry.
    for (const layer of layers) {
      const base = this.layerTransformQuad(layer.id)
      if (!base || this.quadArea(this.transformedQuad(base, sharedCommand)) < 1) {
        this.ui?.toast(`Group transform would collapse or skip "${layer.name}"`, 'error')
        return false
      }
    }
    for (const layer of layers) this.transformLayer(layer.id, sharedCommand, false, false, scope)
    this.lastTransformCommand = structuredClone(cmd)
    this.pushHistory(`Transform ${layers.length} Layers`)
    this.emit()
    return true
  }
  /** Apply Photoshop-style Scale/Rotate/Skew/Distort/Perspective.
   * Smart Objects retain a projective quad; raster content is resampled once.
   * Text/shape layers remain editable for ordinary uniform Free Transform, but
   * advanced projective transforms rasterize them (with undo available). */
  transformLayer(
    id: string,
    cmd: LayerTransformCommand,
    remember = true,
    recordHistory = true,
    scope: LayerStackScope = 'view',
  ): boolean {
    const doc = this.activeDoc
    const layer = this.layerById(id)
    if (!doc || !layer) return false
    if (this.refuseLayerTargetScope('Transform Layer', id, scope)) return false
    if (layer.locked) { this.ui?.toast('Layer is locked', 'error'); return false }
    if (layer.kind === 'adjustment') { this.ui?.toast('Adjustment layers have no pixels to transform', 'error'); return false }
    if (layer.kind === 'raster' && layer.hdrPixels) {
      if (cmd.referenceBounds) {
        this.ui?.toast('Group transforms are not yet supported for 32-bit HDR raster layers', 'info')
        return false
      }
      // Free/Scale/Rotate with uniform scaling can be computed exactly in
      // Float32. Perspective, shears and mesh warps still require dedicated
      // scene-linear inverse mapping; never round-trip them via the preview.
      const uniform = Math.abs((cmd.scaleX ?? 1) - (cmd.scaleY ?? 1)) < 1e-6
      if ((cmd.mode === 'free' || cmd.mode === 'scale' || cmd.mode === 'rotate') && uniform) {
        this.freeTransformLayer(id, {
          x: cmd.x ?? 0, y: cmd.y ?? 0,
          scale: cmd.mode === 'rotate' ? 1 : (cmd.scaleX ?? 1),
          rotation: cmd.mode === 'scale' ? 0 : (cmd.rotation ?? 0),
        }, scope)
        if (remember) this.lastTransformCommand = structuredClone(cmd)
        return true
      }
      this.ui?.toast('HDR raster warp, skew and nonuniform scaling require a dedicated Float32 transform', 'info')
      return false
    }

    const base = this.layerTransformQuad(id)
    if (!base) { this.ui?.toast('This layer has no transformable content', 'error'); return false }

    if (cmd.mode === 'warp') {
      if (layer.kind === 'raster' && layer.hdrPixels) {
        this.ui?.toast('Warp is disabled for raster layers with 32-bit HDR pixels until mesh rasterization can preserve scene-linear Float32 data', 'info')
        return false
      }
      const mesh = validateWarpMesh(cmd.warp)
      if (!mesh) { this.ui?.toast('Warp mesh is invalid', 'error'); return false }

      if (layer.kind === 'smart' && layer.source) {
        const t = layer.transform ?? { x: doc.width / 2, y: doc.height / 2, scale: 1, rotation: 0 }
        layer.transform = { ...t, warp: cloneWarpMesh(mesh) }
        layer._v++
        invalidateFlat(doc)
        if (remember) this.lastTransformCommand = structuredClone(cmd)
        if (recordHistory) this.pushHistory('Transform Warp')
        this.emit()
        return true
      }

      const r = this.layerContentRect(id)
      if (!r || r.w < 1 || r.h < 1) return false
      let source: HTMLCanvasElement
      if (layer.kind === 'raster' && layer.canvas) {
        source = layer.canvas
      } else {
        const full = layer.kind === 'text' && layer.text
          ? renderTextCanvas(doc, layer.text)
          : layer.kind === 'shape' && layer.shape
            ? renderShapeCanvas(doc, layer.shape)
            : null
        if (!full) return false
        source = createCanvas(Math.max(1, Math.ceil(r.w)), Math.max(1, Math.ceil(r.h)))
        ctx2d(source).drawImage(full, -r.x, -r.y)
      }

      const destination = warpMeshDestinationPoints(mesh, base)
      const warped = warpCanvasToMesh(source, mesh, destination)
      layer.kind = 'raster'
      layer.canvas = warped.canvas
      layer.offsetX = warped.offsetX
      layer.offsetY = warped.offsetY
      layer.source = null
      layer.transform = null
      layer.text = null
      layer.shape = null
      layer.smartFilters = []

      if (layer.mask) {
        const maskTile = createCanvas(source.width, source.height)
        ctx2d(maskTile).drawImage(layer.mask, -r.x, -r.y)
        const wm = warpCanvasToMesh(maskTile, mesh, destination)
        const docMask = createCanvas(doc.width, doc.height)
        ctx2d(docMask).drawImage(wm.canvas, wm.offsetX, wm.offsetY)
        layer.mask = docMask
        layer._mv++
      }
      if (layer.vectorMask) {
        const mapAnchor = (a: PathAnchor): PathAnchor => {
          const p = this.mapDocPointThroughWarp({ x: a.x, y: a.y }, r, mesh, base)
          const pin = this.mapDocPointThroughWarp({ x: a.x + a.inX, y: a.y + a.inY }, r, mesh, base)
          const pout = this.mapDocPointThroughWarp({ x: a.x + a.outX, y: a.y + a.outY }, r, mesh, base)
          return {
            ...a, x: p.x, y: p.y,
            inX: pin.x - p.x, inY: pin.y - p.y,
            outX: pout.x - p.x, outY: pout.y - p.y,
          }
        }
        layer.vectorMask = mapVectorMask(layer.vectorMask, mapAnchor)
      }

      layer._v++
      invalidateFlat(doc)
      if (remember) this.lastTransformCommand = structuredClone(cmd)
      if (recordHistory) this.pushHistory('Transform Warp')
      this.emit()
      return true
    }

    const target = this.transformedQuad(base, cmd)
    if (this.quadArea(target) < 1) { this.ui?.toast('Transform would collapse the layer', 'error'); return false }

    if (layer.kind === 'smart' && layer.source) {
      const t = layer.transform ?? { x: doc.width / 2, y: doc.height / 2, scale: 1, rotation: 0 }
      const cx = target.reduce((s, p) => s + p.x, 0) / 4
      const cy = target.reduce((s, p) => s + p.y, 0) / 4
      layer.transform = { ...t, x: cx, y: cy, quad: target }
      layer._v++
      invalidateFlat(doc)
      if (remember) this.lastTransformCommand = structuredClone(cmd)
      if (recordHistory) this.pushHistory(`Transform ${cmd.mode[0].toUpperCase() + cmd.mode.slice(1)}`)
      this.emit()
      return true
    }

    // Preserve native editable text/shape for transformations representable by
    // the existing uniform scale/rotate model.
    if (
      !cmd.referenceBounds &&
      (layer.kind === 'text' || layer.kind === 'shape') &&
      (cmd.mode === 'free' || cmd.mode === 'scale' || cmd.mode === 'rotate') &&
      Math.abs((cmd.scaleX ?? 1) - (cmd.scaleY ?? 1)) < 1e-6
    ) {
      this.freeTransformLayer(id, {
        x: cmd.x ?? 0,
        y: cmd.y ?? 0,
        scale: cmd.mode === 'rotate' ? 1 : (cmd.scaleX ?? 1),
        rotation: cmd.mode === 'scale' ? 0 : (cmd.rotation ?? 0),
      }, scope)
      if (remember) this.lastTransformCommand = structuredClone(cmd)
      return true
    }

    const r = this.layerContentRect(id)
    if (!r || r.w < 1 || r.h < 1) return false
    let source: HTMLCanvasElement
    if (layer.kind === 'raster' && layer.canvas) {
      source = layer.canvas
    } else {
      const full = layer.kind === 'text' && layer.text
        ? renderTextCanvas(doc, layer.text)
        : layer.kind === 'shape' && layer.shape
          ? renderShapeCanvas(doc, layer.shape)
          : null
      if (!full) return false
      source = createCanvas(Math.max(1, Math.ceil(r.w)), Math.max(1, Math.ceil(r.h)))
      ctx2d(source).drawImage(full, -r.x, -r.y)
    }

    const warped = warpCanvasToQuad(source, target)
    // Advanced transforms rasterize text/shapes but preserve masks, vector
    // masks and Layer Styles as independent layer metadata.
    layer.kind = 'raster'
    layer.canvas = warped.canvas
    layer.offsetX = warped.offsetX
    layer.offsetY = warped.offsetY
    layer.source = null
    layer.transform = null
    layer.text = null
    layer.shape = null
    layer.smartFilters = []

    if (layer.mask) {
      const maskTile = createCanvas(source.width, source.height)
      ctx2d(maskTile).drawImage(layer.mask, -r.x, -r.y)
      const wm = warpCanvasToQuad(maskTile, target)
      const docMask = createCanvas(doc.width, doc.height)
      ctx2d(docMask).drawImage(wm.canvas, wm.offsetX, wm.offsetY)
      layer.mask = docMask
      layer._mv++
    }
    if (layer.vectorMask) {
      const mapAnchor = (a: PathAnchor): PathAnchor => {
        const p = mapRectPointToQuad({ x: a.x, y: a.y }, r, target)
        const pin = mapRectPointToQuad({ x: a.x + a.inX, y: a.y + a.inY }, r, target)
        const pout = mapRectPointToQuad({ x: a.x + a.outX, y: a.y + a.outY }, r, target)
        return {
          ...a, x: p.x, y: p.y,
          inX: pin.x - p.x, inY: pin.y - p.y,
          outX: pout.x - p.x, outY: pout.y - p.y,
        }
      }
      layer.vectorMask = mapVectorMask(layer.vectorMask, mapAnchor)
    }

    layer._v++
    invalidateFlat(doc)
    if (remember) this.lastTransformCommand = structuredClone(cmd)
    if (recordHistory) this.pushHistory(`Transform ${cmd.mode[0].toUpperCase() + cmd.mode.slice(1)}`)
    this.emit()
    return true
  }

  /** Dedicated targets for Transform Again: explicit layer(s), or the live
   *  transform selection (primary layer first). Locked/adjustment layers are
   *  filtered by selectedLayers(), explicit ids are validated in canRepeat. */
  private repeatTransformTargetIds(targets?: string | string[]): string[] {
    if (targets === undefined) return this.selectedLayers('view').map(layer => layer.id)
    return [...new Set(typeof targets === 'string' ? [targets] : targets)]
  }

  /** True when Edit > Transform > Again can replay the last recorded
   *  transform onto the active selection or an explicitly named target.
   *  Mirrors transformLayer/transformSelectedLayers guards so a driven
   *  command (menu, palette, automation) never half-applies. */
  canRepeatTransform(targets?: string | string[]): boolean {
    const cmd = this.lastTransformCommand
    const doc = this.activeDoc
    if (!cmd || !doc) return false
    const ids = this.repeatTransformTargetIds(targets)
    if (!ids.length) return false
    const eligible = new Set(layersForActiveArtboard(
      doc.layers, doc.artboards ?? [], doc.activeArtboardId,
    ).map(layer => layer.id))
    const layers = ids.map(id => this.layerById(id)).filter((l): l is Layer => !!l)
    if (layers.length !== ids.length) return false
    if (ids.some(id => !eligible.has(id))) return false
    if (layers.some(l => l.locked || l.kind === 'adjustment')) return false
    if (layers.length > 1) {
      if (!['free', 'scale', 'rotate', 'skew'].includes(cmd.mode)) return false
      if (layers.some(l => l.kind === 'raster' && l.hdrPixels)) return false
      return layers.every(l => !!this.layerContentRect(l.id))
    }
    const layer = layers[0]
    if (!this.layerTransformQuad(layer.id)) return false
    if (layer.kind === 'raster' && layer.hdrPixels) {
      const uniform = Math.abs((cmd.scaleX ?? 1) - (cmd.scaleY ?? 1)) < 1e-6
      return (cmd.mode === 'free' || cmd.mode === 'scale' || cmd.mode === 'rotate') && uniform
    }
    return true
  }

  /** Photoshop Edit > Transform > Again. Replays the remembered command on
   *  the active/multi selection or `targets`, relative to each target's
   *  current quad. Group transforms recompute their union reference bounds;
   *  a stale referenceBounds from the original group must never leak into a
   *  new target set. The replay is intentionally not remembered again. */
  repeatLastTransform(targets?: string | string[]): boolean {
    const cmd = this.lastTransformCommand
    if (!cmd) return false
    const ids = this.repeatTransformTargetIds(targets)
    if (!this.canRepeatTransform(ids)) return false
    const replay = structuredClone(cmd)
    delete replay.referenceBounds
    if (ids.length === 1) return this.transformLayer(ids[0], replay, false)
    return this.transformSelectedLayers(ids, replay)
  }

  /** Photoshop Edit > Transform > Again with Duplicate (Ctrl+Alt+Shift+T).
   *  Duplicates the target layer(s), then replays the last transform on the
   *  duplicate(s). This enables step-and-repeat workflows. */
  repeatLastTransformWithDuplicate(targets?: string | string[]): boolean {
    const cmd = this.lastTransformCommand
    if (!cmd) return false
    const ids = this.repeatTransformTargetIds(targets)
    if (!ids.length) return false
    // Duplicate each target layer
    const newIds: string[] = []
    for (const id of ids) {
      const layer = this.layerById(id)
      if (!layer) return false
      const dup = this.duplicateLayer(id)
      if (!dup) return false
      newIds.push(dup.id)
    }
    // Replay the transform on the duplicates
    const replay = structuredClone(cmd)
    delete replay.referenceBounds
    if (newIds.length === 1) return this.transformLayer(newIds[0], replay, false)
    return this.transformSelectedLayers(newIds, replay)
  }

  // ================================================== view
  setChannelView(v: ChannelView) {
    const doc = this.activeDoc
    if (!doc) return
    doc.channelView = v
    invalidateFlat(doc)
    this.emit()
  }

  /** Photoshop-style editing target from the Channels panel. A subset makes
   *  pixel writes constrain to those colour components; 'composite' clears
   *  the restriction. Targeting a channel shows exactly that set on canvas. */
  setChannelTarget(t: ChannelTarget) {
    const doc = this.activeDoc
    if (!doc) return
    if (doc.channelTarget === t) return
    doc.channelTarget = t
    invalidateFlat(doc)
    this.emit()
  }

  /** Set the saved channel being edited as a grayscale target. When set,
   *  painting/fill writes into that channel's mask instead of layer pixels.
   *  Passing null returns to layer-pixel editing. */
  setChannelEditingTarget(channelId: string | null) {
    const doc = this.activeDoc
    if (!doc) return
    if (doc.channelEditingTarget === channelId) return
    doc.channelEditingTarget = channelId
    invalidateFlat(doc)
    this.emit()
  }

  /** Phase guard: commands that cannot honour a partial colour target yet are
   *  refused transactionally — before any pixel, history or clipboard change.
   *  Returns true when the caller must abort. */
  refusePartialChannelTarget(label: string): boolean {
    const doc = this.activeDoc
    if (!doc || doc.channelTarget === 'composite') return false
    this.ui?.toast(`${label} requires the Composite channel editing target`, 'info')
    return true
  }

  setZoom(z: number) {
    const doc = this.activeDoc
    if (!doc) return
    doc.view.zoom = clamp(z, 0.02, 32)
    doc.view.autoFit = false // user-specified zoom → view is now sticky per-doc
    this.emitView()
  }

  zoomBy(factor: number) {
    const doc = this.activeDoc
    if (!doc) return
    this.setZoom(doc.view.zoom * factor)
  }

  fitToScreen(viewW: number, viewH: number) {
    const doc = this.activeDoc
    if (!doc) return
    const angle = (Number(doc.view.rotation) || 0) * Math.PI / 180
    const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle))
    const boundsW = doc.width * cos + doc.height * sin
    const boundsH = doc.width * sin + doc.height * cos
    const z = Math.min((viewW - 80) / Math.max(1, boundsW), (viewH - 80) / Math.max(1, boundsH), 8)
    doc.view.zoom = clamp(z, 0.02, 32)
    // The renderer rotates around the viewport center, so center the unrotated
    // document rectangle there; its rotated bounds then fit symmetrically.
    doc.view.panX = (viewW - doc.width * doc.view.zoom) / 2
    doc.view.panY = (viewH - doc.height * doc.view.zoom) / 2
    doc.view.autoFit = false // concrete view assigned → sticky from now on
    this.emit()
  }

  /** union of every VISIBLE layer's opaque-content bounds in doc space
   *  (transparent margins ignored). A bottom layer that covers the whole
   *  document (an opaque Background/backdrop) is EXCLUDED when other layers
   *  contribute content, so "fit content" zooms to the subject, not the
   *  blank background around it. Returns null when the doc is empty. */
  contentBounds(): Rect | null {
    const doc = this.activeDoc
    if (!doc) return null
    type Found = { layerName: string; r: Rect; area: number }
    const found: Found[] = []
    const absorb = (list: Found[]): Rect | null => {
      if (!list.length) return null
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (const f of list) {
        x0 = Math.min(x0, f.r.x); y0 = Math.min(y0, f.r.y)
        x1 = Math.max(x1, f.r.x + f.r.w); y1 = Math.max(y1, f.r.y + f.r.h)
      }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    }
    for (const l of doc.layers) {
      if (!l.visible || l.kind === 'adjustment') continue
      const prepared = prepareLayer(doc, l)
      if (!prepared) continue
      const d = getImageData(prepared).data
      const W = prepared.width, H = prepared.height
      // stride scan (every 4th row/col) for speed; ±2px precision is plenty
      // for a view-fit target
      const stride = 4
      let minX = W, minY = H, maxX = -1, maxY = -1
      for (let y = 0; y < H; y += stride) {
        const row = y * W
        for (let x = 0; x < W; x += stride) {
          if (d[(row + x) * 4 + 3] > 8) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
        }
      }
      if (maxX >= minX) {
        found.push({ layerName: l.name, r: { x: minX, y: minY, w: maxX - minX + stride, h: maxY - minY + stride }, area: (maxX - minX + stride) * (maxY - minY + stride) })
      }
    }
    if (!found.length) return null
    // backdrop exclusion: the BOTTOM layer when its bounds cover ~the whole doc
    const docArea = doc.width * doc.height
    const bottom = found[0]
    const isBackdrop = bottom.area >= docArea * 0.95
    const subject = isBackdrop && found.length > 1 ? found.slice(1) : found
    const b = (absorb(subject) ?? absorb(found)) as Rect | null
    return b && b.w > 0 && b.h > 0 ? b : null
  }

  /** "Fit blank space": zoom so the layer CONTENT (not the transparent /
   *  background margins around it) fills the view. Falls back to a page fit
   *  for empty documents. */
  fitToContent(viewW: number, viewH: number) {
    const doc = this.activeDoc
    if (!doc) return
    const b = this.contentBounds()
    if (!b) { this.fitToScreen(viewW, viewH); return null }
    const margin = 48
    const z = clamp(Math.min((viewW - margin) / b.w, (viewH - margin) / b.h, 16), 0.02, 32)
    doc.view.zoom = z
    doc.view.panX = (viewW - b.w * z) / 2 - b.x * z
    doc.view.panY = (viewH - b.h * z) / 2 - b.y * z
    doc.view.autoFit = false
    this.emit()
    return b
  }

  // ================================================== previews (dialogs)
  setPreviewFilter(layerId: string, type: FilterType, params: Record<string, any>,
    owner?: symbol, expectedDoc?: PsDocument | null) {
    const doc = expectedDoc ?? this.activeDoc
    if (!doc || !this.docs.includes(doc) ||
        (expectedDoc && this.activeDoc !== expectedDoc) ||
        !doc.layers.some(layer => layer.id === layerId)) return
    if (owner) this.filterPreviewOwners.set(doc, owner)
    else this.filterPreviewOwners.delete(doc)
    doc.previewFilter = { layerId, type, params: { ...params } }
    invalidateFlat(doc)
    if (this.activeDoc === doc) this.requestRender()
    for (const l of this.listeners) l()
  }

  clearPreviewFilter(owner?: symbol, expectedDoc?: PsDocument | null) {
    const doc = expectedDoc ?? this.activeDoc
    if (!doc || (owner && this.filterPreviewOwners.get(doc) !== owner)) return
    this.filterPreviewOwners.delete(doc)
    if (!doc.previewFilter) return
    doc.previewFilter = null
    invalidateFlat(doc)
    if (this.activeDoc === doc) this.requestRender()
    for (const l of this.listeners) l()
  }

  setPreviewAdjustment(type: AdjustmentType, params: Record<string, any>,
    owner?: symbol, expectedDoc?: PsDocument | null) {
    const doc = expectedDoc ?? this.activeDoc
    if (!doc || !this.docs.includes(doc) || (expectedDoc && this.activeDoc !== expectedDoc)) return
    if (owner) this.adjustmentPreviewOwners.set(doc, owner)
    else this.adjustmentPreviewOwners.delete(doc)
    doc.previewAdjustment = { type, params: { ...params } }
    invalidateFlat(doc)
    if (this.activeDoc === doc) this.requestRender()
    for (const l of this.listeners) l()
  }

  clearPreviewAdjustment(owner?: symbol, expectedDoc?: PsDocument | null) {
    const doc = expectedDoc ?? this.activeDoc
    if (!doc || (owner && this.adjustmentPreviewOwners.get(doc) !== owner)) return
    this.adjustmentPreviewOwners.delete(doc)
    if (!doc.previewAdjustment) return
    doc.previewAdjustment = null
    invalidateFlat(doc)
    if (this.activeDoc === doc) this.requestRender()
    for (const l of this.listeners) l()
  }

  // ================================================== actions recorder
  startRecording() {
    this.recordingAction = { id: uid(), name: `Action ${this.actions.length + 1}`, steps: [], created: Date.now() }
    this.emit()
  }

  stopRecording(): PsAction | null {
    const a = this.recordingAction
    this.recordingAction = null
    if (a && a.steps.length) {
      this.actions.push(a)
      this.persistActions()
    }
    this.emit()
    return a
  }

  get isRecording(): boolean { return !!this.recordingAction }

  private recordStep(step: ActionStep) {
    if (this.recordingAction) this.recordingAction.steps.push(step)
  }

  playAction(action: PsAction, doc: PsDocument | null = this.activeDoc): void {
    if (!doc) return
    for (const step of action.steps) {
      try { this.playStep(step) } catch { /* continue */ }
    }
    this.emit()
  }

  private playStep(step: ActionStep) {
    const a = step.args
    const layerId = a.layerId && this.layerById(a.layerId) ? a.layerId : this.activeLayer?.id
    switch (step.op) {
      case 'applyFilter': if (layerId) this.applyFilterToLayer(layerId, a.type, a.params); break
      case 'applyAdjustment': if (layerId) this.applyAdjustmentToLayer(layerId, a.type, a.params); break
      case 'fill': this.fillSelection(a.color, a.target); break
      case 'filter.lastFilter': {
        const doc = this.activeDoc
        if (!doc) break
        const last = this.lastAppliedFilters.get(doc)
        if (last && layerId) this.applyFilterToLayer(layerId, last.type, last.params)
        break
      }
      case 'crop': this.cropTo(
        { x: a.x, y: a.y, w: a.w, h: a.h },
        {
          deletePixels: a.deletePixels,
          targetW: a.targetW,
          targetH: a.targetH,
          resolutionPpi: a.resolutionPpi,
        },
      ); break
      case 'resizeImage': this.resizeImage({
        w: a.w,
        h: a.h,
        resolutionPpi: a.resolutionPpi,
        resample: a.resample,
      }); break
      case 'aiUpscale': void this.aiUpscale({ scale: a.scale, detail: a.detail, denoise: a.denoise }); break
      case 'addAdjustmentLayer': this.addAdjustmentLayer(a.type, a.params); break
      case 'setAdjustmentParams': if (this.layerById(a.id)) this.setLayerAdjustment(a.id, a.type, a.params); break
      case 'contentAwareFill': this.contentAwareFill(); break
      case 'addLayer': this.addRasterLayer(a.name); break
      case 'flatten': this.flatten({ scope: 'global' }); break
      case 'rotate': this.rotateCanvas(a.deg); break
      case 'flipCanvas': this.flipCanvas(a.dir); break
      case 'invertAdjust': if (layerId) this.applyAdjustmentToLayer(layerId, 'invert', {}); break
      // A Photoshop step imported from an .atn file that this studio has no
      // operation for. It is preserved verbatim so a re-export writes it back
      // unchanged; playing the action skips it.
      case 'photoshop': break
      case 'applyFilterComposite': {
        const doc = this.activeDoc
        if (doc) {
          const flat = compositeDocument(doc)
          const img = getImageData(flat)
          imageOps.applyFilter(img, a.type, a.params)
          putImageData(flat, img)
          const layer = newLayer('raster', 'Filtered', doc.width, doc.height)
          ctx2d(layer.canvas!).drawImage(flat, 0, 0)
          doc.layers.push(layer)
          doc.activeLayerId = layer.id
          doc.selectedLayerIds = [layer.id]
          this.pushHistory('Batch Filter')
        }
        break
      }
    }
  }

  deleteAction(id: string) {
    this.actions = this.actions.filter(a => a.id !== id)
    this.persistActions()
    this.emit()
  }

  private persistActions() {
    try { localStorage.setItem('zphoto-actions', JSON.stringify(this.actions)) } catch { /* ignore */ }
  }

  loadPersistedActions() {
    try {
      const raw = localStorage.getItem('zphoto-actions')
      if (raw) this.actions = JSON.parse(raw)
    } catch { /* ignore */ }
  }

  // ================================================== export / io
  async exportActive(opts: ExportOptions, doc: PsDocument = this.activeDoc!): Promise<void> {
    if (!doc) return
    if (opts.format === 'pdf' && opts.vectorShapes) {
      const { documentToVectorPdf, pdfMetadataForDocument } = await import('../formats/pdf-export')
      const result = await documentToVectorPdf(doc, {
        ppi: doc.resolutionPpi ?? 72,
        scale: opts.scale,
        quality: opts.quality / 100,
        metadata: opts.includeMetadata === false
          ? undefined
          : pdfMetadataForDocument(opts.fileName || doc.name, doc.metadata, {
            keepSourceCreationDate: !!doc.pdfSource,
          }),
        prepareLayer: layer => prepareLayer(doc, layer),
        flatten: () => compositeDocument(doc),
        flattenPage: (layers, width, height) => compositeDocument(doc, undefined, {
          layers, size: { width, height },
        }),
      })
      downloadBlob(result.blob, `${opts.fileName || doc.name}.pdf`)
      return
    }
    const flat = compositeDocument(doc)
    let out = flat
    if (opts.scale !== 1) {
      const w = Math.round(doc.width * opts.scale), h = Math.round(doc.height * opts.scale)
      out = createCanvas(w, h)
      const c = ctx2d(out)
      c.imageSmoothingQuality = 'high'
      c.drawImage(flat, 0, 0, w, h)
    }
    if (opts.format === 'pdf') {
      const { canvasToPdf, pdfMetadataForDocument } = await import('../formats/pdf-export')
      const blob = await canvasToPdf(out, doc.resolutionPpi ?? 72, opts.quality / 100, {
        metadata: opts.includeMetadata === false
          ? undefined
          : pdfMetadataForDocument(opts.fileName || doc.name, doc.metadata, {
            keepSourceCreationDate: !!doc.pdfSource,
          }),
      })
      downloadBlob(blob, `${opts.fileName || doc.name}.pdf`)
      return
    }
    const type = opts.format === 'jpeg' ? 'image/jpeg' : opts.format === 'webp' ? 'image/webp' : 'image/png'
    const encoded = await canvasToBlob(out, type, opts.format === 'png' ? undefined : opts.quality / 100)
    const blob = await embedRasterMetadata(
      encoded,
      opts.format,
      opts.includeMetadata === false ? undefined : doc.metadata,
      {
        resolutionPpi: doc.resolutionPpi ?? 72,
        width: out.width,
        height: out.height,
      },
    )
    downloadBlob(blob, `${opts.fileName || doc.name}.${opts.format}`)
  }

  get scriptApi() { return getScriptApi(this) }

  // helpers
  nextLayerName(): string {
    const doc = this.activeDoc
    if (!doc) return 'Layer'
    let n = doc.layers.length + 1
    while (doc.layers.find(l => l.name === `Layer ${n}`)) n++
    return `Layer ${n}`
  }

  // ================================================== Frame Animation (Task 9-c)
  // Frame records store per-layer overrides (visible/opacity/x/y). While
  // timelineActive, every setLayerProps call mirrors visible/opacity/position
  // into the ACTIVE frame record (see the hook above), and the timeline panel
  // additionally syncs on store ticks — so live edits land in the frame.

  /** true while the timeline owns the document (frames exist) */
  timelineActive = false
  /** index of the frame currently applied to the real layers */
  activeFrameIndex = 0

  get frames(): AnimFrame[] {
    return this.activeDoc?.frames ?? []
  }

  /** frame-layer record for the layer's CURRENT state (position maps to
   *  offsetX/offsetY for raster, transform/text/shape for the others) */
  private snapshotLayerRec(l: Layer): AnimFrame['layers'][string] {
    const rec: AnimFrame['layers'][string] = { visible: l.visible, opacity: l.opacity }
    if (l.kind === 'raster') { rec.x = l.offsetX ?? 0; rec.y = l.offsetY ?? 0 }
    else if (l.kind === 'smart' && l.transform) { rec.x = l.transform.x; rec.y = l.transform.y }
    else if (l.kind === 'text' && l.text) { rec.x = l.text.x; rec.y = l.text.y }
    else if (l.kind === 'shape' && l.shape) { rec.x = l.shape.x; rec.y = l.shape.y }
    return rec
  }

  /** setLayerProps patch that moves layer `l` to the frame-record position */
  private framePosPatch(l: Layer, rec: AnimFrame['layers'][string]): Partial<Layer> | null {
    if (rec.x === undefined && rec.y === undefined) return null
    const { x, y } = rec
    if (l.kind === 'raster') {
      return { offsetX: x ?? l.offsetX ?? 0, offsetY: y ?? l.offsetY ?? 0 }
    }
    if (l.kind === 'smart' && l.transform) {
      return { transform: { ...l.transform, x: x ?? l.transform.x, y: y ?? l.transform.y } }
    }
    if (l.kind === 'text' && l.text) {
      return { text: { ...l.text, x: x ?? l.text.x, y: y ?? l.text.y } }
    }
    if (l.kind === 'shape' && l.shape) {
      return { shape: { ...l.shape, x: x ?? l.shape.x, y: y ?? l.shape.y } }
    }
    return null
  }

  /** create the frame animation if missing — frame 0 snapshots the current
   *  layer state; commits history 'Create Frame Animation' */
  ensureFrames(): AnimFrame[] {
    const doc = this.activeDoc
    if (!doc) return []
    if (doc.frames?.length) {
      this.timelineActive = true
      if (this.activeFrameIndex >= doc.frames.length) this.activeFrameIndex = doc.frames.length - 1
      this.emit()
      return doc.frames
    }
    const f: AnimFrame = { id: uid(), name: 'Frame 1', delayMs: 100, layers: {} }
    doc.frames = [f]
    this.timelineActive = true
    this.activeFrameIndex = 0
    this.syncFrameFromLayers(0)
    this.pushHistory('Create Frame Animation')
    this.emit()
    return doc.frames
  }

  /** append a frame after the active one; 'duplicate' snapshots the CURRENT
   *  layer state, 'empty' hides all layers. Applies the new frame, commits
   *  history 'Add Frame', returns the new frame index. */
  addFrame(mode: 'empty' | 'duplicate' = 'duplicate'): number {
    const doc = this.activeDoc
    const frames = doc?.frames
    if (!doc || !frames?.length) return -1
    const cur = frames[this.activeFrameIndex] ?? frames[frames.length - 1]
    const layers: AnimFrame['layers'] = {}
    for (const l of doc.layers) {
      if (mode === 'duplicate') layers[l.id] = this.snapshotLayerRec(l)
      else layers[l.id] = { ...this.snapshotLayerRec(l), visible: false }
    }
    const f: AnimFrame = { id: uid(), name: `Frame ${frames.length + 1}`, delayMs: cur?.delayMs ?? 100, layers }
    const at = clamp(this.activeFrameIndex + 1, 0, frames.length)
    frames.splice(at, 0, f)
    this.applyFrameToLayers(at, { silent: true })
    this.pushHistory('Add Frame')
    this.emit()
    return at
  }

  /** delete frame i — the only remaining frame is blocked with a toast */
  deleteFrame(i: number): void {
    const doc = this.activeDoc
    const frames = doc?.frames
    if (!doc || !frames?.length) return
    if (frames.length <= 1) {
      this.ui?.toast('Cannot delete the only frame — the animation needs at least one', 'error')
      return
    }
    const idx = clamp(i, 0, frames.length - 1)
    frames.splice(idx, 1)
    let next = this.activeFrameIndex
    if (idx < next) next--
    next = clamp(next, 0, frames.length - 1)
    this.activeFrameIndex = next
    this.applyFrameToLayers(next, { silent: true })
    this.pushHistory('Delete Frame')
    this.emit()
  }

  duplicateFrame(i: number): number {
    const doc = this.activeDoc
    const frames = doc?.frames
    if (!doc || !frames?.length) return -1
    const idx = clamp(i, 0, frames.length - 1)
    const src = frames[idx]
    const copy: AnimFrame = {
      id: uid(),
      name: `${src.name} copy`,
      delayMs: src.delayMs,
      layers: Object.fromEntries(Object.entries(src.layers).map(([k, v]) => [k, { ...v }])),
    }
    frames.splice(idx + 1, 0, copy)
    this.applyFrameToLayers(idx + 1, { silent: true })
    this.pushHistory('Duplicate Frame')
    this.emit()
    return idx + 1
  }

  moveFrame(from: number, to: number): void {
    const doc = this.activeDoc
    const frames = doc?.frames
    if (!doc || !frames || frames.length < 2) return
    const f = clamp(from, 0, frames.length - 1)
    const t = clamp(to, 0, frames.length - 1)
    if (t === f) return
    const activeFr = frames[this.activeFrameIndex] ?? null
    const [fr] = frames.splice(f, 1)
    frames.splice(t, 0, fr)
    this.activeFrameIndex = activeFr ? Math.max(0, frames.indexOf(activeFr)) : clamp(this.activeFrameIndex, 0, frames.length - 1)
    this.pushHistory('Move Frame')
    this.emit()
  }

  setFrameDelay(i: number, delayMs: number): void {
    const doc = this.activeDoc
    const frames = doc?.frames
    if (!doc || !frames?.length) return
    const idx = clamp(i, 0, frames.length - 1)
    const v = Math.round(clamp(delayMs, 10, 60000))
    if (frames[idx].delayMs === v) return
    frames[idx].delayMs = v
    this.pushHistory('Frame Delay')
    this.emit()
  }

  setFrameName(i: number, name: string): void {
    const doc = this.activeDoc
    const frames = doc?.frames
    if (!doc || !frames?.length) return
    const idx = clamp(i, 0, frames.length - 1)
    const trimmed = name.trim() || `Frame ${idx + 1}`
    if (frames[idx].name === trimmed) return
    frames[idx].name = trimmed
    this.emit() // silent — no history for a rename
  }

  /** SILENT batch: write frame i's layer overrides into the real layers via
   *  setLayerProps (history:false, silent) — then emit (unless opts.silent).
   *  Diff-checked so re-applying the active frame is a true no-op. */
  applyFrameToLayers(i: number, opts?: { history?: boolean; silent?: boolean }): void {
    const doc = this.activeDoc
    const frames = doc?.frames
    if (!doc || !frames?.length) return
    const idx = clamp(i, 0, frames.length - 1)
    this.activeFrameIndex = idx
    const fr = frames[idx]
    for (const l of doc.layers) {
      const rec = fr.layers[l.id]
      if (!rec) continue
      const patch: Partial<Layer> = {}
      if (rec.visible !== undefined && rec.visible !== l.visible) patch.visible = rec.visible
      if (rec.opacity !== undefined && rec.opacity !== l.opacity) patch.opacity = rec.opacity
      const pos = this.framePosPatch(l, rec)
      if (pos) Object.assign(patch, pos)
      if (Object.keys(patch).length) this.setLayerProps(l.id, patch, { history: false, silent: true })
    }
    if (opts?.history) this.pushHistory(`Apply Frame ${idx + 1}`)
    if (!opts?.silent) this.emit()
  }

  /** write the CURRENT layer state back into frame i's record (and backfill
   *  records for layers missing from other frames — new layers appear in all
   *  frames, like Photoshop's default). Fully silent. */
  syncFrameFromLayers(i: number): void {
    const doc = this.activeDoc
    const frames = doc?.frames
    if (!doc || !frames?.length) return
    const idx = clamp(i, 0, frames.length - 1)
    const fr = frames[idx]
    for (const l of doc.layers) fr.layers[l.id] = this.snapshotLayerRec(l)
    if (frames.length > 1) {
      const liveIds = new Set(doc.layers.map(l => l.id))
      for (const other of frames) {
        if (other === fr) continue
        for (const l of doc.layers) {
          if (!other.layers[l.id]) other.layers[l.id] = this.snapshotLayerRec(l)
        }
        // prune records of deleted layers
        for (const id of Object.keys(other.layers)) {
          if (!liveIds.has(id)) delete other.layers[id]
        }
      }
      for (const id of Object.keys(fr.layers)) {
        if (!liveIds.has(id)) delete fr.layers[id]
      }
    }
  }

  /** composite of frame i WITHOUT disturbing the live document: layer
   *  overrides are applied directly (bumped _v so the prepareLayer cache
   *  stays honest), the frame is composited fresh, then the exact previous
   *  state — including the original _v counters — is restored. Used for
   *  timeline thumbnails and animation export. */
  getFrameComposite(i: number): HTMLCanvasElement | null {
    const doc = this.activeDoc
    const frames = doc?.frames
    if (!doc || !frames?.length) return null
    // capture any pending live edits into the active frame record first
    this.syncFrameFromLayers(this.activeFrameIndex)
    const idx = clamp(i, 0, frames.length - 1)
    const fr = frames[idx]
    interface Saved {
      l: Layer; visible: boolean; opacity: number; v: number
      offsetX?: number; offsetY?: number
      transform: Layer['transform']; text: Layer['text']; shape: Layer['shape']
    }
    const touched: Saved[] = []
    for (const l of doc.layers) {
      const rec = fr.layers[l.id]
      if (!rec) continue
      touched.push({
        l, visible: l.visible, opacity: l.opacity, v: l._v,
        offsetX: l.offsetX, offsetY: l.offsetY,
        transform: l.transform, text: l.text, shape: l.shape,
      })
      if (rec.visible !== undefined) l.visible = rec.visible
      if (rec.opacity !== undefined) l.opacity = rec.opacity
      if (rec.x !== undefined || rec.y !== undefined) {
        const { x, y } = rec
        if (l.kind === 'raster') {
          l.offsetX = x ?? l.offsetX ?? 0
          l.offsetY = y ?? l.offsetY ?? 0
          l._v++
        } else if (l.kind === 'smart' && l.transform) {
          l.transform = { ...l.transform, x: x ?? l.transform.x, y: y ?? l.transform.y }
          l._v++
        } else if (l.kind === 'text' && l.text) {
          l.text = { ...l.text, x: x ?? l.text.x, y: y ?? l.text.y }
          l._v++
        } else if (l.kind === 'shape' && l.shape) {
          l.shape = { ...l.shape, x: x ?? l.shape.x, y: y ?? l.shape.y }
          l._v++
        }
      }
    }
    const flat = compositeDocument(doc)
    for (const s of touched) {
      s.l.visible = s.visible
      s.l.opacity = s.opacity
      s.l._v = s.v
      s.l.offsetX = s.offsetX
      s.l.offsetY = s.offsetY
      s.l.transform = s.transform
      s.l.text = s.text
      s.l.shape = s.shape
    }
    return flat
  }
}

function typeLabel(type: AdjustmentType): string {
  return imageOps.ADJUSTMENTS[type]?.label ?? type
}
function filterLabel(type: FilterType): string {
  return imageOps.FILTERS[type]?.label ?? type
}
export const engine = new Engine()
