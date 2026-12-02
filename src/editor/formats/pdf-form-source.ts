/**
 * Form details that PDF.js does not expose.
 *
 * PDF.js reports the field name, value, default value, flags, tooltip (`/TU`)
 * and additional actions of a widget, but it drops the rich-text value
 * (`/RV`), the default style (`/DS`), the partial field name (`/TI`), the
 * mapping name (`/TM`), the quadding (`/Q`) of a choice field and the action
 * (`/A`) of a field. All of
 * them live in the source document, which the editor keeps in memory after an
 * import, so the missing entries are read back from the original bytes with
 * pdf-lib and matched to the recovered widgets by their fully qualified field
 * name.
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
} from 'pdf-lib'
import { loadPdfDocument } from './pdf-pages'

export interface PdfSourceFieldInfo {
  /** Plain text of the rich-text value (`/RV`). */
  richText?: string
  /**
   * The rich-text value (`/RV`) with its formatting. It is written back to
   * the exported field, so a rich text keeps its bold, italic and color runs.
   */
  richTextXml?: string
  /**
   * The default style string (`/DS`) of a field with variable text. It tells a
   * reader which style to use when it draws the text of the field.
   */
  defaultStyle?: string
  /** Partial field name (`/TI`) of a field split across pages. */
  partialName?: string
  /**
   * Mapping name (`/TM`) of the field. PDF 2.0 uses it to bind a field to a
   * named entry of the data model of the document.
   */
  mappingName?: string
  /** Quadding (`/Q`): 0 left, 1 center, 2 right. */
  quadding?: number
  /** JavaScript of the field action (`/A`). */
  actionScripts?: string[]
}

/** The longest rich-text value that is kept for the export. */
const MAX_RICH_TEXT_XML = 100_000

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

/** Read an inheritable text entry from a field dictionary chain. */
function inheritedText(dict: PDFDict, key: string): string | null {
  let current: PDFDict | undefined = dict
  for (let depth = 0; current && depth < 16; depth++) {
    const value = current.lookupMaybe(PDFName.of(key), PDFString, PDFHexString)
    if (value) {
      try { return value.decodeText() } catch { return null }
    }
    current = current.lookupMaybe(PDFName.of('Parent'), PDFDict)
  }
  return null
}

/** Read an inheritable number entry from a field dictionary chain. */
function inheritedNumber(dict: PDFDict, key: string): number | null {
  let current: PDFDict | undefined = dict
  for (let depth = 0; current && depth < 16; depth++) {
    const value = current.lookupMaybe(PDFName.of(key), PDFNumber)
    if (value) return value.asNumber()
    current = current.lookupMaybe(PDFName.of('Parent'), PDFDict)
  }
  return null
}

const MAX_ACTION_SCRIPTS = 8
const MAX_ACTION_SCRIPT_LENGTH = 10000
const MAX_ACTION_DEPTH = 4

/** Decode the text of a JavaScript action, which may be a string or a stream. */
function pdfActionText(value: unknown): string {
  const text = decodePdfText(value)
  if (text !== null) return text
  if (value instanceof PDFRawStream) {
    const bytes = value.getContents()
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      let result = ''
      for (let index = 2; index + 1 < bytes.length; index += 2) {
        result += String.fromCharCode((bytes[index] << 8) | bytes[index + 1])
      }
      return result
    }
    return value.getContentsString()
  }
  return ''
}

/**
 * Collect the JavaScript of an action dictionary. A field action may chain
 * several actions through `/Next`; only JavaScript is kept, because the other
 * action types cannot be reproduced safely.
 */
function pdfActionScripts(value: unknown, depth = 0): string[] {
  if (depth > MAX_ACTION_DEPTH) return []
  const dict = value instanceof PDFDict ? value : null
  if (!dict) return []
  const scripts: string[] = []
  const type = dict.lookupMaybe(PDFName.of('S'), PDFName)
  if (type && decodePdfText(type) === 'JavaScript') {
    const text = pdfActionText(dict.lookup(PDFName.of('JS'))).trim()
    if (text) scripts.push(text.slice(0, MAX_ACTION_SCRIPT_LENGTH))
  }
  const next = dict.lookup(PDFName.of('Next'))
  const chain = next instanceof PDFArray ? next.asArray() : next ? [next] : []
  for (const entry of chain) {
    const resolved = entry instanceof PDFRawStream || entry instanceof PDFDict
      ? entry
      : (dict.context.lookup(entry))
    scripts.push(...pdfActionScripts(resolved, depth + 1))
    if (scripts.length >= MAX_ACTION_SCRIPTS) break
  }
  return scripts.slice(0, MAX_ACTION_SCRIPTS)
}

/** Read the JavaScript action (`/A`) of a field dictionary. */
function fieldActionScripts(dict: PDFDict): string[] {
  const action = dict.lookup(PDFName.of('A'))
  if (action instanceof PDFArray) {
    const scripts: string[] = []
    for (const entry of action.asArray()) {
      scripts.push(...pdfActionScripts(dict.context.lookup(entry)))
      if (scripts.length >= MAX_ACTION_SCRIPTS) break
    }
    return scripts
  }
  return pdfActionScripts(action)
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
    // The AcroForm dictionary may define a default quadding for every field.
    const formQuadding = pdf.getForm().acroForm.dict.lookupMaybe(PDFName.of('Q'), PDFNumber)
      ?.asNumber()
    for (const field of pdf.getForm().getFields()) {
      const name = field.getName()
      if (!name) continue
      const dict = field.acroField.dict
      const info: PdfSourceFieldInfo = {}
      const richText = decodePdfText(dict.lookupMaybe(PDFName.of('RV'), PDFString, PDFHexString))
      if (richText) {
        const plain = pdfRichTextPlainText(richText)
        if (plain) info.richText = plain.slice(0, 10000)
        if (richText.length <= MAX_RICH_TEXT_XML) info.richTextXml = richText
      }
      const partialName = inheritedText(dict, 'TI')
      if (partialName) info.partialName = partialName.slice(0, 2000)
      const mappingName = inheritedText(dict, 'TM')
      if (mappingName) info.mappingName = mappingName.slice(0, 2000)
      const defaultStyle = inheritedText(dict, 'DS')
      if (defaultStyle && defaultStyle.length <= MAX_RICH_TEXT_XML) {
        info.defaultStyle = defaultStyle
      }
      const quadding = inheritedNumber(dict, 'Q') ?? formQuadding
      if (quadding === 0 || quadding === 1 || quadding === 2) info.quadding = quadding
      const actionScripts = fieldActionScripts(dict)
      if (actionScripts.length) info.actionScripts = actionScripts
      if (info.richText || info.richTextXml || info.defaultStyle || info.partialName ||
          info.mappingName || info.quadding !== undefined || info.actionScripts) {
        fields.set(name, info)
      }
    }
  } catch {
    // A malformed form dictionary must not break the export.
  }
  return fields
}
