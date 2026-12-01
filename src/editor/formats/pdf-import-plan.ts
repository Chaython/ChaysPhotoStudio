// Bounded planning for PDF.js rendering. Pure helpers allow validation in Bun
// without a DOM or a PDF.js worker.
export const MAX_PDF_BYTES = 100 * 1024 * 1024
export const MAX_PDF_PAGES = 32
export const MAX_PDF_PAGE_PIXELS = 14_000_000
export const MAX_PDF_TOTAL_PIXELS = 48_000_000
export const MAX_PDF_EDGE = 8192

export type PdfPageChoice = 'all' | number | null // selected page is zero-based

export function selectedPdfPages(total: number, choice: PdfPageChoice): number[] {
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('PDF has no importable pages')
  if (choice === null) throw new Error('PDF import cancelled')
  if (choice === 'all') {
    if (total > MAX_PDF_PAGES) {
      throw new Error(`PDF has ${total} pages; import at most ${MAX_PDF_PAGES} at once or select a single page`)
    }
    return Array.from({ length: total }, (_, index) => index)
  }
  if (!Number.isSafeInteger(choice) || choice < 0 || choice >= total) {
    throw new Error('Selected PDF page is outside the document')
  }
  return [choice]
}

export interface PdfRenderSize { scale: number; width: number; height: number; pixels: number }

export function pdfRenderSize(pageWidth: number, pageHeight: number): PdfRenderSize {
  if (!Number.isFinite(pageWidth) || !Number.isFinite(pageHeight) ||
      pageWidth <= 0 || pageHeight <= 0) {
    throw new Error('Invalid PDF page dimensions')
  }
  const scale = Math.min(
    2, // 144 DPI for ordinary 72 pt/in PDF pages
    MAX_PDF_EDGE / Math.max(pageWidth, pageHeight),
    Math.sqrt(MAX_PDF_PAGE_PIXELS / (pageWidth * pageHeight)),
  )
  if (!Number.isFinite(scale) || scale < 0.001) throw new Error('PDF page is too large to render safely')
  const width = Math.max(1, Math.floor(pageWidth * scale))
  const height = Math.max(1, Math.floor(pageHeight * scale))
  return { scale, width, height, pixels: width * height }
}

export function checkPdfPixelBudget(alreadyRendered: number, nextPixels: number): number {
  if (!Number.isSafeInteger(alreadyRendered) || !Number.isSafeInteger(nextPixels) ||
      alreadyRendered < 0 || nextPixels < 1 ||
      alreadyRendered + nextPixels > MAX_PDF_TOTAL_PIXELS) {
    throw new Error('Selected PDF pages exceed the safe raster memory budget; import fewer pages')
  }
  return alreadyRendered + nextPixels
}

/** The bytes of the name of the encryption dictionary of a PDF. */
const PDF_ENCRYPT_NAME = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74]

/**
 * True when the bytes of a PDF hold an encrypted document.
 *
 * The trailer of an encrypted document names its encryption dictionary. The
 * dictionary sits in the trailer or in the dictionary of a cross-reference
 * stream, and neither of them is compressed, so the name is found in the
 * bytes. The entry is always an indirect reference inside a dictionary, and
 * both are checked: a text that happens to read "/Encrypt 12 0 R" is not an
 * encrypted document.
 */
export function pdfIsEncrypted(bytes: Uint8Array): boolean {
  const limit = bytes.length - PDF_ENCRYPT_NAME.length
  for (let start = 0; start <= limit; start++) {
    let match = true
    for (let index = 0; index < PDF_ENCRYPT_NAME.length; index++) {
      if (bytes[start + index] !== PDF_ENCRYPT_NAME[index]) {
        match = false
        break
      }
    }
    if (!match) continue
    if (!pdfInsideDictionary(bytes, start)) continue
    let index = start + PDF_ENCRYPT_NAME.length
    while (index < bytes.length && isPdfSpace(bytes[index])) index++
    // The object number of the dictionary.
    let digits = 0
    while (index < bytes.length && bytes[index] >= 0x30 && bytes[index] <= 0x39) {
      index++
      digits++
    }
    if (!digits) continue
    while (index < bytes.length && isPdfSpace(bytes[index])) index++
    // The generation number of the dictionary.
    digits = 0
    while (index < bytes.length && bytes[index] >= 0x30 && bytes[index] <= 0x39) {
      index++
      digits++
    }
    if (!digits) continue
    while (index < bytes.length && isPdfSpace(bytes[index])) index++
    if (bytes[index] === 0x52 || bytes[index] === 0x72) return true
  }
  return false
}

/**
 * True when the place in the bytes sits inside a dictionary.
 *
 * The name of the encryption dictionary is an entry of the trailer or of the
 * dictionary of a cross-reference stream, so it sits between the two angle
 * brackets of a dictionary.
 */
function pdfInsideDictionary(bytes: Uint8Array, at: number): boolean {
  let opened = -1
  let closed = -1
  const from = Math.max(0, at - 1024)
  for (let index = at - 1; index >= from; index--) {
    if (bytes[index] === 0x3c && index > 0 && bytes[index - 1] === 0x3c) {
      opened = index
      break
    }
    if (bytes[index] === 0x3e && index > 0 && bytes[index - 1] === 0x3e) {
      closed = index
      break
    }
  }
  if (opened < 0) return false
  return closed < 0 || opened > closed
}

/** True for the white space of a PDF file. */
function isPdfSpace(byte: number): boolean {
  return byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09 || byte === 0x00
}
