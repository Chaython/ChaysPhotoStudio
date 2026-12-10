/** Read-only grouping of editor layers by their original PDF source page. */

export interface PdfSourcePageLayerGroup<T> {
  /** One-based page number in the imported source PDF. */
  pageNumber: number
  layers: T[]
}

export interface PdfSourceLayerPartition<T> {
  /** Source-page groups in ascending page-number order. */
  sourcePages: PdfSourcePageLayerGroup<T>[]
  /** Layers without valid PDF source-page provenance. */
  untaggedLayers: T[]
}

export interface PdfSourcePageLayerLike {
  pdfSource?: Record<string, unknown>
  /** Sanitized page number exposed by the UI store. */
  pdfSourcePageNumber?: number
}

/** Return a valid one-based PDF page number, or null for invalid provenance. */
export function pdfSourcePageNumber(source: unknown): number | null {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null
  const record = source as Record<string, unknown>
  if (record.sourceFormat !== 'pdf') return null
  const pageNumber = record.pageNumber
  if (typeof pageNumber !== 'number' || !Number.isSafeInteger(pageNumber) || pageNumber <= 0) return null
  return pageNumber
}

/**
 * Preserve bounded PDF provenance for project and History round trips.
 *
 * A source record is retained only when it has a valid one-based source page.
 * The whole record is cloned so editor visibility changes cannot mutate a
 * frozen History snapshot.
 */
export function normalizeLayerPdfSource(value: unknown): Record<string, unknown> | undefined {
  if (pdfSourcePageNumber(value) === null) return undefined
  try {
    const json = JSON.stringify(value)
    if (!json || json.length >= 8192) return undefined
    return structuredClone(value) as Record<string, unknown>
  } catch {
    return undefined
  }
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
  for (const layer of layers) {
    const pageNumber = options.resolvePageNumber
      ? options.resolvePageNumber(layer)
      : layerPdfSourcePageNumber(layer)
    if (pageNumber === null || !Number.isFinite(pageNumber) || pageNumber <= 0) {
      untaggedLayers.push(layer)
      continue
    }
    const group = byPage.get(pageNumber)
    if (group) group.push(layer)
    else byPage.set(pageNumber, [layer])
  }
  const sourcePages = [...byPage.entries()]
    .sort(([left], [right]) => left - right)
    .map(([pageNumber, groupedLayers]) => ({ pageNumber, layers: groupedLayers }))
  return { sourcePages, untaggedLayers }
}
