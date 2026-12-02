/**
 * The plain values of a PDF.
 *
 * Many dictionaries of a document hold nothing but text, names and numbers.
 * Such a value cannot point at another object, so copying it cannot bring the
 * pages of the source into the output. A dictionary that points at a page, at
 * another bead or at a thread is refused, and so is a stream.
 *
 * The helpers are shared by the parts of the export that copy such a
 * dictionary: the threads of a document, the beads of its pages and the
 * private data of a document.
 */
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'

/** The kinds of dictionary that are never copied as a plain value. */
export const PDF_PLAIN_REFUSED_TYPES = ['Page', 'Pages', 'Bead', 'Thread'] as const

/** The greatest depth of a plain value. */
const MAX_DEPTH = 8

/**
 * Copy a value that holds nothing but text, names and numbers.
 *
 * A value that points at something else is left out, so the pages of the
 * source are never dragged into the output.
 */
export function copyPdfPlainValue(
  out: PDFDocument,
  source: PDFDocument,
  value: PDFObject,
  refused: readonly string[] = PDF_PLAIN_REFUSED_TYPES,
  depth = 0,
): PDFObject | null {
  if (depth > MAX_DEPTH) return null
  if (value instanceof PDFString || value instanceof PDFHexString || value instanceof PDFName ||
      value instanceof PDFNumber || value instanceof PDFBool || value === PDFNull) {
    return value.clone()
  }
  if (value instanceof PDFArray) {
    const list: PDFObject[] = []
    for (const entry of value.asArray()) {
      const copied = copyPdfPlainValue(out, source, entry, refused, depth + 1)
      if (copied) list.push(copied)
    }
    return list.length ? out.context.obj(list) : null
  }
  if (value instanceof PDFDict) {
    if (!isPdfPlainValue(source, value, refused, depth)) return null
    const dest = out.context.obj({})
    for (const [key, entry] of value.entries()) {
      const copied = copyPdfPlainValue(out, source, entry, refused, depth + 1)
      if (copied) dest.set(key, copied)
    }
    return dest
  }
  if (value instanceof PDFRef) {
    const resolved = resolvePdfValue(source, value)
    if (!resolved || resolved instanceof PDFStream) return null
    if (!isPdfPlainValue(source, resolved, refused, depth + 1)) return null
    return copyPdfPlainValue(out, source, resolved, refused, depth + 1)
  }
  return null
}

/**
 * True when a value holds nothing but text, names and numbers.
 *
 * The pages of the source and the beads of a document are not plain: they
 * point at other objects, and copying them would bring the source into the
 * output.
 */
export function isPdfPlainValue(
  source: PDFDocument,
  value: PDFObject,
  refused: readonly string[] = PDF_PLAIN_REFUSED_TYPES,
  depth = 0,
): boolean {
  if (depth > MAX_DEPTH) return false
  if (value instanceof PDFString || value instanceof PDFHexString || value instanceof PDFName ||
      value instanceof PDFNumber || value instanceof PDFBool || value === PDFNull) {
    return true
  }
  if (value instanceof PDFArray) {
    for (const entry of value.asArray()) {
      const resolved = resolvePdfValue(source, entry)
      if (!resolved || !isPdfPlainValue(source, resolved, refused, depth + 1)) return false
    }
    return true
  }
  if (value instanceof PDFDict) {
    const type = safePdfName(value, 'Type')
    if (type && refused.includes(type)) return false
    for (const [, entry] of value.entries()) {
      const resolved = resolvePdfValue(source, entry)
      if (!resolved || !isPdfPlainValue(source, resolved, refused, depth + 1)) return false
    }
    return true
  }
  return false
}

/** The object a value names, whether it is given directly or by a reference. */
export function resolvePdfValue(source: PDFDocument, value: PDFObject): PDFObject | null {
  try {
    if (value instanceof PDFRef) return source.context.lookup(value) ?? null
    return value
  } catch {
    return null
  }
}

/** The name of a dictionary without failing when it has another type. */
export function safePdfName(dict: PDFDict, key: string): string | null {
  try {
    const name = dict.lookupMaybe(PDFName.of(key), PDFName)
    return name ? name.decodeText() : null
  } catch {
    return null
  }
}
