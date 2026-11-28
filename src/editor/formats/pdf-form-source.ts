/**
 * Form details that PDF.js does not expose.
 *
 * PDF.js reports the field name, value, default value, flags, tooltip (`/TU`)
 * and additional actions of a widget, but it drops the rich-text value
 * (`/RV`) and the partial field name (`/TI`) of a field. Both live in the
 * source document, which the editor keeps in memory after an import, so the
 * missing entries are read back from the original bytes with pdf-lib and
 * matched to the recovered widgets by their fully qualified field name.
 */
import { PDFDict, PDFHexString, PDFName, PDFString } from 'pdf-lib'
import { loadPdfDocument } from './pdf-pages'

export interface PdfSourceFieldInfo {
  /** Plain text of the rich-text value (`/RV`). */
  richText?: string
  /** Partial field name (`/TI`) of a field split across pages. */
  partialName?: string
}

function decodePdfText(value: unknown): string | null {
  if (value instanceof PDFString || value instanceof PDFHexString || value instanceof PDFName) {
    try { return value.decodeText() } catch { return null }
  }
  return null
}

/** Named HTML entities that a rich-text value may contain. */
const RICH_TEXT_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
}

/**
 * Turn the HTML fragment of a rich-text value into plain text. The markup is
 * discarded, but the words, line breaks and entities survive, so the field
 * keeps its content even when the formatting cannot be reproduced.
 */
export function pdfRichTextPlainText(value: string): string {
  if (!value) return ''
  const text = value
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&([a-z]+);/gi, (match, name: string) =>
      RICH_TEXT_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const point = Number(code)
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point) : ''
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => {
      const point = parseInt(code, 16)
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point) : ''
    })
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Read `/TI` from a field dictionary or one of its parents. */
function inheritedPartialName(dict: PDFDict): string | null {
  let current: PDFDict | undefined = dict
  for (let depth = 0; current && depth < 16; depth++) {
    const value = current.lookupMaybe(PDFName.of('TI'), PDFString, PDFHexString)
    if (value) {
      try { return value.decodeText() } catch { return null }
    }
    current = current.lookupMaybe(PDFName.of('Parent'), PDFDict)
  }
  return null
}

/**
 * Read the form entries PDF.js does not expose from the original PDF bytes.
 * Returns a map of fully qualified field name to the recovered entries.
 */
export async function pdfSourceFieldInfo(
  bytes?: Uint8Array,
): Promise<Map<string, PdfSourceFieldInfo>> {
  const fields = new Map<string, PdfSourceFieldInfo>()
  if (!bytes || bytes.byteLength < 8) return fields
  let pdf
  try {
    pdf = await loadPdfDocument(bytes)
  } catch {
    // A damaged or encrypted source simply has no extra form details.
    return fields
  }
  try {
    for (const field of pdf.getForm().getFields()) {
      const name = field.getName()
      if (!name) continue
      const dict = field.acroField.dict
      const info: PdfSourceFieldInfo = {}
      const richText = decodePdfText(dict.lookupMaybe(PDFName.of('RV'), PDFString, PDFHexString))
      if (richText) {
        const plain = pdfRichTextPlainText(richText)
        if (plain) info.richText = plain.slice(0, 10000)
      }
      const partialName = inheritedPartialName(dict)
      if (partialName) info.partialName = partialName.slice(0, 2000)
      if (info.richText || info.partialName) fields.set(name, info)
    }
  } catch {
    // A malformed form dictionary must not break the export.
  }
  return fields
}
