import type { PdfHandledSourceObjectKind } from '../types'
import {
  isCanonicalPdfAnnotationId,
  normalizePdfAnnotationId,
} from './pdf-annotation-identity'

/** The identity strength of one recovered PDF object. */
export type PdfSourceIdentityState = 'exact' | 'legacy-geometry' | 'missing' | 'malformed'

/**
 * Normalize the identity of the PDF container that owns a source object.
 *
 * Container identities are compared across layers, durable ownership records
 * and tombstones. They therefore need one bounded, control-free spelling;
 * surrounding whitespace is removed while an empty or malformed value never
 * becomes a usable identity.
 */
export function normalizePdfSourceId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!text || text.length > 200 || /[\u0000-\u001f\u007f]/.test(text)) return undefined
  return text
}

/** The part of a recovered PDF layer needed to identify its source object. */
export interface PdfSourceObjectLayerLike {
  pdfSource?: Record<string, unknown>
  kind?: string
  text?: {
    x?: number
    y?: number
    fontSize?: number
    lineHeight?: number
    content?: string
  } | null
  shape?: {
    x?: number
    y?: number
    w?: number
    h?: number
  } | null
  transform?: {
    quad?: Array<{ x?: number; y?: number }>
  } | null
}

function sourceRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key)
}

function canonicalPositiveInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return null
  return value
}

function canonicalIndex(value: string): number | null {
  if (!/^(0|[1-9]\d*)$/.test(value)) return null
  const number = Number(value)
  return Number.isSafeInteger(number) && number >= 0 ? number : null
}

function validSourceRect(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== 4 ||
      !value.every(entry => typeof entry === 'number' && Number.isFinite(entry))) return null
  const [x0, y0, x1, y1] = value as number[]
  return x1 > x0 && y1 > y0 ? value.slice() as number[] : null
}

/** A finite rendered-page rectangle with positive dimensions. */
export function pdfPositiveCanvasRect(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== 4 ||
      !value.every(entry => typeof entry === 'number' && Number.isFinite(entry))) return null
  const [x, y, width, height] = value as number[]
  return width > 0 && height > 0 ? [x, y, width, height] : null
}

export interface PdfSourceObjectKeyIdentity {
  /** Canonical stable key. */
  key: string
  /** One-based source page named by the key. */
  pageNumber: number
  /** Recovered-content kind named by the key. */
  kind: 'text' | 'vector' | 'image'
}

/**
 * True when a value is shaped like recovered page-content provenance.
 *
 * This deliberately recognizes malformed content-shaped keys as well as exact
 * ones. Such a key must not be downgraded into an ordinary annotation merely
 * because its suffix is invalid.
 */
export function pdfLooksLikePdfContentSourceObjectKey(value: unknown): boolean {
  if (typeof value !== 'string') return false
  return /^pdf:p[1-9]\d*:(?:text|path|vector|image)(?::|$)/.test(value.trim())
}

/**
 * Parse the stable key of one recovered page-content object.
 *
 * The spelling is deliberately exact: text and vector objects carry one
 * canonical index, while an image carries its operator index and its repeat
 * index. Surrounding whitespace, aliases, leading zeroes and extra suffixes
 * are malformed provenance and must never be repaired into a nearby object.
 */
export function pdfCanonicalSourceObjectKey(value: unknown): PdfSourceObjectKeyIdentity | null {
  if (typeof value !== 'string') return null
  const text = value
  if (!text || text.length > 500 || text !== text.trim() ||
      /[\u0000-\u001f\u007f]/.test(text)) return null
  const match = /^pdf:p([1-9]\d*):(text|vector|image):(.+)$/.exec(text)
  if (!match) return null
  const pageNumber = canonicalPositiveInteger(Number(match[1]))
  if (pageNumber === null || Number(match[1]) !== pageNumber) return null
  const kind = match[2] as 'text' | 'vector' | 'image'
  const suffix = match[3]
  if (kind === 'text' || kind === 'vector') {
    if (canonicalIndex(suffix) === null) return null
  } else {
    const parts = suffix.split(':')
    if (parts.length !== 2 || parts.some(part => canonicalIndex(part) === null)) return null
  }
  return { key: text, pageNumber, kind }
}

/** The canonical page state of a PDF provenance record. */
export function pdfSourcePageState(source: unknown): 'exact' | 'missing' | 'malformed' {
  const record = sourceRecord(source)
  if (!record || record.sourceFormat !== 'pdf') return 'missing'

  let derived: 'exact' | 'missing' | 'malformed'
  if (hasOwn(record, 'pageNumber')) {
    derived = canonicalPositiveInteger(record.pageNumber) === null ? 'malformed' : 'exact'
  } else {
    // A legacy recovered-content record can prove its page through its stable
    // object key. Other PDF records without a page remain explicitly untagged.
    const parsed = pdfCanonicalSourceObjectKey(record.sourceObjectKey)
    const kind = parsed ? pdfRecoveredSourceObjectKind(record) : null
    derived = parsed && kind ? 'exact' : 'missing'
  }

  const declared = record.sourcePageState
  if (declared !== undefined &&
      declared !== 'exact' && declared !== 'missing' && declared !== 'malformed') {
    return 'malformed'
  }
  if (declared === 'malformed') return 'malformed'
  if (declared && declared !== derived) return 'malformed'
  return derived
}

/**
 * Resolve a source page, including a legacy recovered-content record whose
 * exact canonical object key proves which page it came from.
 */
export function pdfRecoveredSourcePageNumber(source: unknown): number | null {
  const record = sourceRecord(source)
  if (!record || record.sourceFormat !== 'pdf') return null
  const direct = canonicalPositiveInteger(record.pageNumber)
  if (hasOwn(record, 'pageNumber')) return direct
  // A legacy recovered-content record can prove its page through its exact
  // stable key. Explicit malformed page metadata is never repaired from that
  // key, because the disagreement itself is export-critical evidence.
  const key = pdfSourceObjectKey(source)
  return key ? pdfCanonicalSourceObjectKey(key)?.pageNumber ?? null : null
}

/** The canonical container identity state of a PDF provenance record. */
export function pdfSourceContainerState(source: unknown): 'exact' | 'missing' | 'malformed' {
  const record = sourceRecord(source)
  if (!record || record.sourceFormat !== 'pdf') return 'missing'
  const hasSourcePdfId = hasOwn(record, 'sourcePdfId')
  const sourcePdfId = normalizePdfSourceId(record.sourcePdfId)
  const derived: 'exact' | 'missing' | 'malformed' = hasSourcePdfId
    ? sourcePdfId ? 'exact' : 'malformed'
    : 'missing'
  const declared = record.sourcePdfIdState
  if (declared !== undefined &&
      declared !== 'exact' && declared !== 'missing' && declared !== 'malformed') {
    return 'malformed'
  }
  if (declared === 'malformed') return 'malformed'
  if (declared && declared !== derived) return 'malformed'
  return derived
}

/** The canonical annotation identity state of a PDF provenance record. */
export function pdfSourceAnnotationIdentityState(source: unknown): PdfSourceIdentityState {
  const record = sourceRecord(source)
  if (!record || record.sourceFormat !== 'pdf') return 'missing'

  // Recovered page content has its own strict object-key identity. It is not
  // an annotation, so the absence of annotation identity is expected rather
  // than malformed evidence. A contradictory explicit marker still fails
  // closed because it says that the record was expected to carry an
  // annotation identity.
  const contentKind = pdfRecoveredSourceObjectKind(record)
  const declared = record.sourceAnnotationIdentityState
  if (declared !== undefined &&
      declared !== 'exact' && declared !== 'legacy-geometry' &&
      declared !== 'missing' && declared !== 'malformed') return 'malformed'
  if (declared === 'malformed') return 'malformed'
  if (contentKind) {
    if (declared && declared !== 'missing') return 'malformed'
    return contentKind === 'malformed' ? 'malformed' : 'missing'
  }

  const annotationLike = record.sourceObjectClass === 'annotation' ||
    record.sourceObjectClass === 'form' ||
    record.editableObject === 'link' ||
    record.editableObject === 'annotationMarkup' ||
    record.editableObject === 'annotationNote' ||
    record.editableObject === 'annotationStamp' ||
    record.editableObject === 'annotationFileAttachment' ||
    record.editableObject === 'annotationFreeText' ||
    record.editableObject === 'annotationInk' ||
    record.editableObject === 'annotationShape' ||
    record.editableObject === 'formText' ||
    record.editableObject === 'formChoice' ||
    record.editableObject === 'formSignature' ||
    record.editableObject === 'formCheckbox' ||
    record.editableObject === 'formRadio' ||
    record.editableObject === 'formPushButton'
  if (!annotationLike) return declared ?? 'missing'

  const hasSourceId = hasOwn(record, 'sourceAnnotationId')
  const normalizedSourceId = normalizePdfAnnotationId(record.sourceAnnotationId)
  const malformedSourceId = hasSourceId &&
    (!normalizedSourceId || !isCanonicalPdfAnnotationId(normalizedSourceId))
  const hasOrdinal = hasOwn(record, 'sourceAnnotationOrdinal')
  const validOrdinal = Number.isSafeInteger(record.sourceAnnotationOrdinal) &&
    (record.sourceAnnotationOrdinal as number) >= 0
  const malformedOrdinal = hasOrdinal && !validOrdinal
  const hasSourceRect = hasOwn(record, 'sourcePdfRect')
  const malformedSourceRect = hasSourceRect && !validSourceRect(record.sourcePdfRect)
  if (malformedSourceId || malformedOrdinal || malformedSourceRect) return 'malformed'

  const derived: PdfSourceIdentityState =
    isCanonicalPdfAnnotationId(normalizedSourceId) || validOrdinal
      ? 'exact'
      : validSourceRect(record.sourcePdfRect) ? 'legacy-geometry' : 'missing'
  if (declared && declared !== derived) return 'malformed'
  return derived
}

/** The kind of recovered page content represented by a PDF source record. */
export function pdfRecoveredSourceObjectKind(
  source: unknown,
): PdfHandledSourceObjectKind | null {
  const record = sourceRecord(source)
  if (!record || record.sourceFormat !== 'pdf') return null

  // New imports retain the content discriminator independently of the editor
  // representation. A malformed or later-mutated `editableObject` therefore
  // cannot erase the fact that the layer came from recovered page content.
  if (hasOwn(record, 'sourceObjectKind')) {
    const explicit = record.sourceObjectKind
    if (explicit !== 'text' && explicit !== 'vector' && explicit !== 'image' &&
        explicit !== 'malformed') return 'malformed'
    const editableObject = record.editableObject
    if (explicit !== 'malformed' && editableObject !== undefined &&
        editableObject !== explicit) return 'malformed'
    if (explicit !== 'malformed' && hasOwn(record, 'sourceObjectKey') &&
        !pdfSourceObjectKey(record)) return 'malformed'
    return explicit
  }

  const editableObject = record.editableObject
  if (editableObject === 'text' || editableObject === 'vector' || editableObject === 'image') {
    if (hasOwn(record, 'sourceObjectKey') && !pdfSourceObjectKey(record)) return 'malformed'
    return editableObject
  }

  // Legacy projects did not persist the explicit discriminator. Their stable
  // source keys still prove the kind of content they represented, but a
  // contradictory editable-object value is malformed provenance and must not
  // be silently repaired.
  const parsed = pdfCanonicalSourceObjectKey(record.sourceObjectKey)
  if (parsed) {
    return editableObject === undefined || editableObject === '' || editableObject === parsed.kind
      ? parsed.kind
      : 'malformed'
  }
  if (pdfLooksLikePdfContentSourceObjectKey(record.sourceObjectKey)) {
    return 'malformed'
  }
  return null
}

/** The stable source identity of a recovered page-content object, when known. */
export function pdfSourceObjectKey(source: unknown): string | undefined {
  const record = sourceRecord(source)
  if (!record || record.sourceFormat !== 'pdf') return undefined
  const parsed = pdfCanonicalSourceObjectKey(record.sourceObjectKey)
  if (!parsed) return undefined
  const directPageNumber = canonicalPositiveInteger(record.pageNumber)
  if (hasOwn(record, 'pageNumber') &&
      (directPageNumber === null || directPageNumber !== parsed.pageNumber)) return undefined
  // A legacy record without an explicit page can still prove its page through
  // the canonical recovered-content key.
  const pageNumber = directPageNumber ?? parsed.pageNumber
  if (pageNumber !== parsed.pageNumber) return undefined
  // The key and the explicit discriminator must describe the same kind of
  // recovered content. A text tombstone that names a vector key is malformed
  // evidence, not an exact identity.
  const explicitKind = record.sourceObjectKind
  if (explicitKind !== undefined && explicitKind !== 'malformed' && explicitKind !== parsed.kind) {
    return undefined
  }
  const editableObject = record.editableObject
  if (editableObject !== undefined && editableObject !== '' && editableObject !== parsed.kind) {
    return undefined
  }
  return parsed.key
}

/**
 * The rendered-page bounds of a recovered PDF object.
 *
 * Recovered text, vectors and images must use the bounds captured at import
 * time. Their current editor geometry can move, scale or otherwise change,
 * while the baked mark remains at its original location in the page raster.
 * Using the moved geometry would therefore redact the wrong area and let the
 * original content return.
 *
 * Older projects can still use the widget/annotation rectangles captured at
 * import time. A missing source rectangle is deliberately not replaced with
 * current layer geometry: the caller must fail closed instead of exporting an
 * object whose original visual mark cannot be removed safely.
 */
export function pdfLayerCanvasRect(layer: PdfSourceObjectLayerLike): number[] | null {
  const source = sourceRecord(layer.pdfSource)
  if (!source || source.sourceFormat !== 'pdf') return null

  if (pdfRecoveredSourceObjectKind(source)) {
    return pdfPositiveCanvasRect(source.sourceCanvasRect)
  }

  for (const key of ['sourceWidgetRect', 'sourceAnnotationRect', 'sourceCanvasRect']) {
    const rect = pdfPositiveCanvasRect(source[key])
    if (rect) return rect
  }
  return null
}
