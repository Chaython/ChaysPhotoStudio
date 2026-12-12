/** Read-only grouping of editor layers by their original PDF source page. */
import {
  isCanonicalPdfAnnotationId,
  normalizePdfAnnotationId,
} from './pdf-annotation-identity'
import {
  normalizePdfSourceId,
  pdfRecoveredSourcePageNumber,
  pdfSourceAnnotationIdentityState,
  pdfSourceContainerState,
  pdfSourcePageState,
} from './pdf-source-object'

export interface PdfSourcePageLayerGroup<T> {
  /** One-based page number in the imported source PDF. */
  pageNumber: number
  layers: T[]
}

export interface PdfSourceLayerPartition<T> {
  /** Source-page groups in ascending page-number order. */
  sourcePages: PdfSourcePageLayerGroup<T>[]
  /**
   * Layers without a valid source page.
   *
   * This includes ordinary editor layers. The PDF exporter uses that complete
   * set to attach user artwork to an imported page.
   */
  untaggedLayers: T[]
  /**
   * PDF-provenance layers whose source page is missing or malformed.
   *
   * Ordinary editor layers are deliberately excluded: they are not untagged
   * PDF objects and must not be presented as an "Untagged PDF" branch.
   */
  untaggedPdfLayers: T[]
}

export interface PdfSourcePageLayerLike {
  pdfSource?: Record<string, unknown>
  /** Sanitized page number exposed by the UI store. */
  pdfSourcePageNumber?: number
  /** True when the UI mirror retains PDF provenance without a valid page. */
  hasPdfSource?: boolean
}

/** Return a valid one-based PDF page number, or null for invalid provenance. */
export function pdfSourcePageNumber(source: unknown): number | null {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null
  const record = source as Record<string, unknown>
  if (record.sourceFormat !== 'pdf') return null
  if (pdfSourcePageState(record) === 'malformed') return null
  return pdfRecoveredSourcePageNumber(record)
}

/** Return a canonical positive PDF page number, or null for every other value. */
export function canonicalPdfPageNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : null
}

/**
 * Resolve a source page for PDF export.
 *
 * A PDF page is addressed by a canonical positive integer. Fractional,
 * unsafe, string and other coercible values cannot address a page and are
 * rejected instead of being rounded or silently attached to another page.
 */
export function pdfSourcePageNumberForExport(source: unknown): number | null {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null
  const record = source as Record<string, unknown>
  if (record.sourceFormat !== 'pdf') return null
  if (pdfSourcePageState(record) === 'malformed') return null
  return canonicalPdfPageNumber(pdfRecoveredSourcePageNumber(record))
}

/** Compact the option list of a choice field without losing its selection. */
function compactPdfChoiceOptions(
  value: unknown,
  selectedValue: unknown,
): Array<{ value: string; display: string }> | null {
  if (!Array.isArray(value)) return null
  const selected = new Set<string>()
  const rawSelected = Array.isArray(selectedValue)
    ? selectedValue
    : typeof selectedValue === 'string' ? [selectedValue] : []
  for (const item of rawSelected) {
    if (typeof item === 'string' && item.length <= 2000) selected.add(item)
  }
  const options: Array<{ value: string; display: string }> = []
  for (const raw of value.slice(0, 2000)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const option = raw as { value?: unknown; display?: unknown }
    const optionValue = typeof option.value === 'string' ? option.value.slice(0, 2000) : ''
    if (!optionValue) continue
    const display = typeof option.display === 'string'
      ? option.display.slice(0, 2000) || optionValue
      : optionValue
    options.push({ value: optionValue, display })
  }
  // Put the selected values first so a bounded list remains usable even when
  // the original option list was much larger than the provenance budget.
  options.sort((left, right) =>
    Number(selected.has(right.value)) - Number(selected.has(left.value)))
  const compacted: Array<{ value: string; display: string }> = []
  let length = 2
  for (const option of options.slice(0, 500)) {
    const optionLength = JSON.stringify(option).length + 1
    if (compacted.length && length + optionLength > 60_000) break
    compacted.push(option)
    length += optionLength
  }
  return compacted
}

/**
 * Preserve bounded PDF provenance for project and History round trips.
 *
 * The PDF marker is retained even when its source page is missing or invalid,
 * so the Pages tree can keep the layer in its explicit untagged-PDF branch.
 * Only a canonical positive page number is retained for page-targeted export;
 * malformed page values remain rejected by the exporter.
 *
 * Each field is cloned independently so one circular, BigInt or oversized
 * value cannot erase the rest of the provenance. Export-critical semantics are
 * added first; optional details then use whatever space remains in the
 * bounded record.
 */
export function normalizeLayerPdfSource(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const source = value as Record<string, unknown>
  if (source.sourceFormat !== 'pdf') return undefined
  const pageNumber = pdfSourcePageNumberForExport(source)
  const normalizedSourceAnnotationId = normalizePdfAnnotationId(source.sourceAnnotationId)
  const sourceAnnotationId = isCanonicalPdfAnnotationId(normalizedSourceAnnotationId)
    ? normalizedSourceAnnotationId
    : undefined
  const sourceAnnotationOrdinal = Number.isSafeInteger(source.sourceAnnotationOrdinal) &&
    (source.sourceAnnotationOrdinal as number) >= 0
    ? source.sourceAnnotationOrdinal as number
    : undefined
  const sourcePdfId = normalizePdfSourceId(source.sourcePdfId)

  const declaredPageState = source.sourcePageState === 'exact' ||
    source.sourcePageState === 'missing' || source.sourcePageState === 'malformed'
    ? source.sourcePageState
    : undefined
  const derivedPageState = pdfSourcePageState(source)
  const sourcePageState = declaredPageState && declaredPageState !== derivedPageState
    ? 'malformed' : derivedPageState

  const declaredContainerState = source.sourcePdfIdState === 'exact' ||
    source.sourcePdfIdState === 'missing' || source.sourcePdfIdState === 'malformed'
    ? source.sourcePdfIdState
    : undefined
  const derivedContainerState = pdfSourceContainerState(source)
  const sourcePdfIdState = declaredContainerState && declaredContainerState !== derivedContainerState
    ? 'malformed' : derivedContainerState

  const declaredAnnotationState = source.sourceAnnotationIdentityState === 'exact' ||
    source.sourceAnnotationIdentityState === 'legacy-geometry' ||
    source.sourceAnnotationIdentityState === 'missing' ||
    source.sourceAnnotationIdentityState === 'malformed'
    ? source.sourceAnnotationIdentityState
    : undefined
  const derivedAnnotationState = pdfSourceAnnotationIdentityState(source)
  const sourceAnnotationIdentityState = declaredAnnotationState &&
    declaredAnnotationState !== derivedAnnotationState
    ? 'malformed' : derivedAnnotationState

  const clone: Record<string, unknown> = {
    sourceFormat: 'pdf',
    ...(pageNumber !== null ? { pageNumber } : {}),
    ...(sourceAnnotationId ? { sourceAnnotationId } : {}),
    ...(sourceAnnotationOrdinal !== undefined ? { sourceAnnotationOrdinal } : {}),
    ...(sourcePdfId ? { sourcePdfId } : {}),
    ...(sourcePageState === 'malformed' ? { sourcePageState } : {}),
    ...(sourcePdfIdState === 'malformed' ? { sourcePdfIdState } : {}),
    ...(sourceAnnotationIdentityState === 'malformed'
      ? { sourceAnnotationIdentityState }
      : {}),
  }
  const maxRecordLength = 131_072
  const maxFieldLength = 65_536

  const compactField = (key: string, field: unknown): unknown => {
    if (key === 'sourceChoiceOptions') {
      return compactPdfChoiceOptions(field, source.sourceFieldValue) ?? field
    }
    if (key === 'sourceContents' && typeof field === 'string') return field.slice(0, 5000)
    if (key === 'sourceTitle' && typeof field === 'string') return field.slice(0, 2000)
    if (key === 'sourceTooltip' && typeof field === 'string') return field.slice(0, 2000)
    if (key === 'sourceText' && typeof field === 'string') return field.slice(0, 10_000)
    if (key === 'sourceInvisibleText' && typeof field === 'string') return field.slice(0, 10_000)
    if (key === 'sourceRichText' && typeof field === 'string') return field.slice(0, 10_000)
    if (key === 'sourceRichTextXml' && typeof field === 'string') return field.slice(0, 50_000)
    if (key === 'sourceDefaultStyle' && typeof field === 'string') return field.slice(0, 20_000)
    if (key === 'sourcePassword' && typeof field === 'string') return field.slice(0, 5000)
    if (key === 'sourceFieldFlags') {
      return typeof field === 'number' && Number.isSafeInteger(field) &&
        field >= 0 && field <= 0xFFFF_FFFF
        ? field
        : 0
    }
    if (key === 'sourceFieldValue' || key === 'sourceDefaultValue') {
      if (typeof field === 'string') return field.slice(0, 5000)
      if (Array.isArray(field)) {
        return field.slice(0, 100).map(item => typeof item === 'string' ? item.slice(0, 2000) : item)
      }
    }
    return field
  }

  const addField = (key: string): void => {
    if (!(key in source) || key === 'sourceFormat' || key === 'pageNumber' ||
        key === 'sourceAnnotationId' || key === 'sourceAnnotationOrdinal' || key in clone) return
    let field: unknown
    try {
      field = compactField(key, structuredClone(source[key]))
      const fieldJson = JSON.stringify(field)
      if (!fieldJson || fieldJson.length > maxFieldLength) return
      const candidateJson = JSON.stringify({ ...clone, [key]: field })
      if (!candidateJson || candidateJson.length >= maxRecordLength) return
    } catch {
      return
    }
    clone[key] = field
  }

  // These fields decide whether a recovered object is still hidden by the
  // import, which object it represents, and which retained PDF owns it.
  for (const key of [
    'defaultHidden',
    'visualReference',
    'editableObject',
    'sourcePdfId',
    'sourcePdfIdState',
    'sourceRasterFingerprint',
    'sourcePageFingerprint',
  ]) addField(key)

  // These fields identify the source object and carry its page geometry.
  for (const key of [
    'sourcePdfRect',
    'sourceAnnotationSubtype',
    'sourceObjectKey',
    'sourceObjectClass',
    'sourceObjectKind',
    'sourceShapeKey',
    'sourceFieldName',
    'sourceWidgetRect',
    'sourceAnnotationRect',
    'sourceCanvasRect',
    'sourceTextWidth',
    'sourcePageState',
    'sourceAnnotationIdentityState',
    'rasterScale',
    'sourceUserUnit',
  ]) addField(key)

  // These fields are needed to reconstruct an editable form object or an
  // annotation after a project/History round trip.
  for (const key of [
    'sourceFieldFlags',
    'sourceFieldValue',
    'sourceDefaultValue',
    'sourceChoiceOptions',
    'sourceText',
    'sourceContents',
    'sourceTitle',
    'sourceInvisibleText',
    'sourcePassword',
  ]) addField(key)

  // Keep as much of the remaining export detail as the bound allows. A large
  // optional value is skipped independently instead of collapsing the record
  // to a page-only stub.
  for (const key of Object.keys(source)) addField(key)

  return clone
}

/** Resolve provenance from either a live layer or its sanitized UI metadata. */
export function layerPdfSourcePageNumber(layer: PdfSourcePageLayerLike): number | null {
  if (layer.pdfSourcePageNumber !== undefined) {
    const pageNumber = layer.pdfSourcePageNumber
    return typeof pageNumber === 'number' && Number.isSafeInteger(pageNumber) && pageNumber > 0
      ? pageNumber
      : null
  }
  return pdfSourcePageNumber(layer.pdfSource)
}

/** True when a layer carries PDF provenance, even if its page is invalid. */
export function layerHasPdfSource(layer: PdfSourcePageLayerLike): boolean {
  if (layer.hasPdfSource !== undefined) return layer.hasPdfSource
  return layer.pdfSource?.sourceFormat === 'pdf'
}

export interface PdfSourcePagePartitionOptions<T> {
  /**
   * Optional page resolver for a caller that must preserve an older grouping
   * contract. The Pages tree uses the strict one-based resolver by default.
   */
  resolvePageNumber?: (layer: T) => number | null
}

/**
 * Partition layers by original PDF source page without mutating their order.
 *
 * Missing or malformed provenance stays in `untaggedLayers`; it is never
 * silently attached to a source page.
 */
export function partitionLayersByPdfSourcePage<T extends PdfSourcePageLayerLike>(
  layers: readonly T[],
  options: PdfSourcePagePartitionOptions<T> = {},
): PdfSourceLayerPartition<T> {
  const byPage = new Map<number, T[]>()
  const untaggedLayers: T[] = []
  const untaggedPdfLayers: T[] = []
  for (const layer of layers) {
    const pageNumber = options.resolvePageNumber
      ? options.resolvePageNumber(layer)
      : layerPdfSourcePageNumber(layer)
    if (pageNumber === null || !Number.isFinite(pageNumber) || pageNumber <= 0) {
      untaggedLayers.push(layer)
      if (layerHasPdfSource(layer)) untaggedPdfLayers.push(layer)
      continue
    }
    const group = byPage.get(pageNumber)
    if (group) group.push(layer)
    else byPage.set(pageNumber, [layer])
  }
  const sourcePages = [...byPage.entries()]
    .sort(([left], [right]) => left - right)
    .map(([pageNumber, groupedLayers]) => ({ pageNumber, layers: groupedLayers }))
  return { sourcePages, untaggedLayers, untaggedPdfLayers }
}
