import type { PdfSourceFile, PdfSourceOwnership } from '../types'
import { normalizePdfSourceId } from './pdf-source-object'

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key)
}

/**
 * Normalize durable PDF ownership without repairing malformed evidence.
 *
 * A malformed list is never narrowed into a smaller valid list. The valid
 * prefix is retained for diagnosis and an explicit marker keeps PDF export
 * fail-closed after a project or History round trip.
 */
export function normalizePdfSourceOwnership(value: unknown): PdfSourceOwnership | undefined {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      importedPages: [],
      importedPagesMalformed: true,
      annotationOverflowPagesMalformed: true,
    }
  }

  const record = value as Record<string, unknown>
  const hasSourcePdfId = hasOwn(record, 'sourcePdfId')
  const sourcePdfId = normalizePdfSourceId(record.sourcePdfId)
  const declaredContainerState = record.sourcePdfIdState
  const malformedContainerState = declaredContainerState !== undefined &&
    declaredContainerState !== 'exact' && declaredContainerState !== 'missing' &&
    declaredContainerState !== 'malformed'
  const contradictoryContainerState = declaredContainerState === 'exact' && !sourcePdfId ||
    declaredContainerState === 'missing' && !!sourcePdfId
  const malformedSourcePdfId = (hasSourcePdfId && !sourcePdfId) ||
    record.sourcePdfIdMalformed === true || malformedContainerState ||
    contradictoryContainerState || declaredContainerState === 'malformed'

  const importedPages: number[] = []
  const importedSeen = new Set<number>()
  let malformedImportedPages = !Array.isArray(record.importedPages)
  if (Array.isArray(record.importedPages)) {
    for (const page of record.importedPages.slice(0, 4096)) {
      if (!Number.isSafeInteger(page) || (page as number) < 0 ||
          importedSeen.has(page as number)) {
        malformedImportedPages = true
        continue
      }
      importedSeen.add(page as number)
      importedPages.push(page as number)
    }
    if (record.importedPages.length > 4096) malformedImportedPages = true
  }

  const annotationOverflowPages: number[] = []
  const overflowSeen = new Set<number>()
  const hasOverflowPages = hasOwn(record, 'annotationOverflowPages') &&
    record.annotationOverflowPages !== undefined
  let malformedOverflowPages = hasOverflowPages && !Array.isArray(record.annotationOverflowPages)
  if (Array.isArray(record.annotationOverflowPages)) {
    for (const page of record.annotationOverflowPages.slice(0, 4096)) {
      if (!Number.isSafeInteger(page) || (page as number) <= 0 ||
          overflowSeen.has(page as number)) {
        malformedOverflowPages = true
        continue
      }
      overflowSeen.add(page as number)
      annotationOverflowPages.push(page as number)
    }
    if (record.annotationOverflowPages.length > 4096) malformedOverflowPages = true
  }

  // The navigation marker is the only evidence that the bookmarks and the
  // named destinations of the source were recovered completely. A value that
  // is not the explicit marker is malformed evidence, not a missing marker.
  const hasNavigationMarker = hasOwn(record, 'navigationIncomplete') &&
    record.navigationIncomplete !== undefined
  const malformedNavigation = hasNavigationMarker && record.navigationIncomplete !== true ||
    record.navigationIncompleteMalformed === true
  const navigationIncomplete = record.navigationIncomplete === true

  return {
    ...(sourcePdfId ? { sourcePdfId } : {}),
    ...(malformedSourcePdfId ? { sourcePdfIdMalformed: true as const } : {}),
    importedPages,
    ...(malformedImportedPages ? { importedPagesMalformed: true as const } : {}),
    ...(annotationOverflowPages.length ? { annotationOverflowPages } : {}),
    ...(malformedOverflowPages
      ? { annotationOverflowPagesMalformed: true as const }
      : {}),
    ...(navigationIncomplete ? { navigationIncomplete: true as const } : {}),
    ...(malformedNavigation ? { navigationIncompleteMalformed: true as const } : {}),
  }
}

function strictOwnership(
  value: unknown,
  label: string,
): PdfSourceOwnership {
  const normalized = normalizePdfSourceOwnership(value)
  if (!normalized) {
    throw new Error(`PDF ${label} ownership is missing`)
  }
  if (normalized.sourcePdfIdMalformed) {
    throw new Error(`PDF ${label} source-container identity is malformed`)
  }
  if (normalized.importedPagesMalformed) {
    throw new Error(`PDF ${label} imported-page ownership is malformed`)
  }
  if (normalized.annotationOverflowPagesMalformed) {
    throw new Error(`PDF ${label} annotation-overflow ownership is malformed`)
  }
  if (normalized.navigationIncompleteMalformed) {
    throw new Error(`PDF ${label} navigation ownership is malformed`)
  }
  return normalized
}

function sameNumberSet(left: readonly number[], right: readonly number[]): boolean {
  const leftSet = new Set(left)
  const rightSet = new Set(right)
  return leftSet.size === rightSet.size &&
    [...leftSet].every(value => rightSet.has(value))
}

/**
 * Reconcile durable ownership with the retained source container.
 *
 * Both sides describe the same imported PDF. A disagreement is never repaired
 * by preferring one side: it makes persistence and export fail closed while
 * both independent pieces of evidence are still available.
 */
export function reconcilePdfSourceOwnership(
  durable: PdfSourceOwnership | undefined,
  live: PdfSourceFile | undefined,
): PdfSourceOwnership | undefined {
  if (!durable && !live) return undefined

  const liveRecord: Record<string, unknown> | undefined = live ? {
    ...(hasOwn(live as unknown as Record<string, unknown>, 'sourcePdfId')
      ? { sourcePdfId: (live as unknown as Record<string, unknown>).sourcePdfId }
      : {}),
    importedPages: live.importedPages,
    ...(live.annotationOverflowPages !== undefined
      ? { annotationOverflowPages: live.annotationOverflowPages }
      : {}),
    ...(live.navigationIncomplete !== undefined
      ? { navigationIncomplete: live.navigationIncomplete }
      : {}),
  } : undefined

  const durableOwnership = durable
    ? strictOwnership(durable, 'durable')
    : undefined
  const liveOwnership = liveRecord
    ? strictOwnership(liveRecord, 'retained')
    : undefined

  if (durableOwnership && liveOwnership) {
    if (durableOwnership.sourcePdfId !== liveOwnership.sourcePdfId) {
      throw new Error(
        'PDF durable and retained source-container identities do not agree',
      )
    }
    if (!sameNumberSet(durableOwnership.importedPages, liveOwnership.importedPages)) {
      throw new Error(
        'PDF durable and retained imported-page ownership does not agree',
      )
    }
    if (!sameNumberSet(
      durableOwnership.annotationOverflowPages ?? [],
      liveOwnership.annotationOverflowPages ?? [],
    )) {
      throw new Error(
        'PDF durable and retained annotation-overflow ownership does not agree',
      )
    }
    if (!!durableOwnership.navigationIncomplete !== !!liveOwnership.navigationIncomplete) {
      throw new Error(
        'PDF durable and retained navigation ownership does not agree',
      )
    }
  }

  return durableOwnership ?? liveOwnership
}

/** Clone durable ownership so live and History state never share arrays. */
export function clonePdfSourceOwnership(
  ownership: PdfSourceOwnership | undefined,
): PdfSourceOwnership | undefined {
  if (!ownership) return undefined
  return {
    ...ownership,
    importedPages: [...ownership.importedPages],
    ...(ownership.annotationOverflowPages
      ? { annotationOverflowPages: [...ownership.annotationOverflowPages] }
      : {}),
  }
}
