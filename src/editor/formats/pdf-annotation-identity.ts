/**
 * Stable identity helpers for annotations recovered from a PDF.
 *
 * PDF.js reports the indirect-object reference of an annotation as its ID
 * (for example `12R`). The retained PDF bytes are read by pdf-lib, whose
 * references use another spelling (`12 0 R`). Both forms are normalized to the
 * same canonical identity so two annotations with the same rectangle can never
 * be mistaken for one another.
 */

/** True when an identity names an indirect PDF object. */
export function isCanonicalPdfAnnotationId(value: unknown): value is string {
  if (typeof value !== 'string') return false
  return /^[1-9]\d*R\d+$/.test(value)
}

/**
 * Normalize a PDF.js or pdf-lib annotation reference to one canonical key.
 *
 * A non-empty string that is not an indirect-object reference is kept as an
 * opaque identity. Such an identity is still useful for grouping recovered
 * marks, but it must never be replaced by a geometry-only match when the
 * source cannot resolve it.
 */
export function normalizePdfAnnotationId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!text || text.length > 200) return undefined

  // PDF.js uses `<object-number>R` and occasionally includes the generation.
  const pdfJs = /^([1-9]\d*)\s*R(?:([0-9]+))?$/.exec(text)
  if (pdfJs) {
    const objectNumber = Number(pdfJs[1])
    const generation = pdfJs[2] === undefined ? 0 : Number(pdfJs[2])
    if (Number.isSafeInteger(objectNumber) && objectNumber > 0 &&
        Number.isSafeInteger(generation) && generation >= 0) {
      return `${objectNumber}R${generation}`
    }
  }

  // pdf-lib writes an indirect reference as `<object-number> <generation> R`.
  const pdfLib = /^([1-9]\d*)\s+([0-9]+)\s+R$/.exec(text)
  if (pdfLib) {
    const objectNumber = Number(pdfLib[1])
    const generation = Number(pdfLib[2])
    if (Number.isSafeInteger(objectNumber) && objectNumber > 0 &&
        Number.isSafeInteger(generation) && generation >= 0) {
      return `${objectNumber}R${generation}`
    }
  }

  // A direct annotation has no indirect-object identity. PDF.js may still give
  // it a stable opaque name, which is retained and resolved fail-closed.
  return text
}

/** The stable source identity and ordinal of one recovered PDF annotation. */
export function pdfAnnotationIdentity(
  annotation: { id?: string },
  ordinal: number,
): { sourceAnnotationId?: string; sourceAnnotationOrdinal: number } {
  const normalizedId = normalizePdfAnnotationId(annotation.id)
  const sourceAnnotationId = isCanonicalPdfAnnotationId(normalizedId)
    ? normalizedId
    : undefined
  return {
    ...(sourceAnnotationId ? { sourceAnnotationId } : {}),
    sourceAnnotationOrdinal: Number.isSafeInteger(ordinal) && ordinal >= 0 ? ordinal : 0,
  }
}
