/**
 * The version of PDF a document was written for.
 *
 * The catalog of a document names the version it was written for, and the
 * header of the file names the version of the format the file uses. A document
 * that uses a feature of a newer version has to name that version, so a
 * document with article threads says version 2.0.
 */
import { PDFHexString, PDFName, PDFString, type PDFDocument } from 'pdf-lib'

/**
 * Name the version of PDF a document was written for.
 *
 * A document that already names a newer version keeps it: the version of the
 * source never lowers the version of the export.
 */
export function raisePdfVersion(pdf: PDFDocument, version: string): boolean {
  const text = version.trim()
  if (!/^\d+(\.\d+)?$/.test(text)) return false
  const current = pdf.catalog.lookupMaybe(PDFName.of('Version'), PDFString, PDFHexString)
  if (current) {
    let currentText = ''
    try {
      currentText = current.decodeText().trim()
    } catch {
      currentText = ''
    }
    if (currentText && comparePdfVersions(currentText, text) >= 0) return false
  }
  pdf.catalog.set(PDFName.of('Version'), PDFString.of(text))
  return true
}

/**
 * The order of two versions of PDF.
 *
 * A number that is missing counts as zero, so "1.7" is older than "1.10" and
 * "2" is newer than "1.7".
 */
export function comparePdfVersions(a: string, b: string): number {
  const left = a.trim().split('.')
  const right = b.trim().split('.')
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index++) {
    const first = Number(left[index] ?? 0)
    const second = Number(right[index] ?? 0)
    if (!Number.isFinite(first) || !Number.isFinite(second)) continue
    if (first !== second) return first < second ? -1 : 1
  }
  return 0
}
