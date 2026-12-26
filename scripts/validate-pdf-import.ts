import { pdfRenderSize, selectedPdfPages, checkPdfPixelBudget, pdfIsEncrypted,
  MAX_PDF_EDGE, MAX_PDF_PAGE_PIXELS, MAX_PDF_PAGES, MAX_PDF_TOTAL_PIXELS, MAX_PDF_BYTES } from '../src/editor/formats/pdf-import-plan'
import { defaultPdfMetadata } from '../src/editor/formats/pdf-multipage-export'
import {
  mergePdfDocumentInfo, pdfDocumentInfo, pdfDocumentInfoFields, pdfXmpPacket,
} from '../src/editor/formats/pdf-metadata'
import { editableMetadataFromFields } from '../src/editor/formats/metadata'

function check(ok: boolean, message: string): void {
  if (!ok) throw new Error('PDF import regression: ' + message)
}
function rejects(fn: () => unknown, message: string): void {
  let failed = false
  try { fn() } catch { failed = true }
  check(failed, message)
}
check(selectedPdfPages(3, 'all').join(',') === '0,1,2', 'all page selection')
check(selectedPdfPages(500, 499).join(',') === '499', 'high individual page index')
check(selectedPdfPages(2, 0).join(',') === '0', 'first page')
rejects(() => selectedPdfPages(0, 'all'), 'empty PDF rejected')
rejects(() => selectedPdfPages(2, null), 'cancel rejected')
rejects(() => selectedPdfPages(3, -1), 'negative page rejected')
rejects(() => selectedPdfPages(3, 3), 'out-of-range page rejected')
rejects(() => selectedPdfPages(2, 1.5), 'fractional page rejected')
rejects(() => selectedPdfPages(MAX_PDF_PAGES + 1, 'all'), 'oversized all-pages import rejected')
check(selectedPdfPages(MAX_PDF_PAGES, 'all').length === MAX_PDF_PAGES, 'batch boundary accepted')
const letter = pdfRenderSize(612, 792)
check(letter.width === 1224 && letter.height === 1584 && letter.scale === 2, 'ordinary letter PDF at 144 DPI')
const huge = pdfRenderSize(100000, 100000)
check(huge.width <= MAX_PDF_EDGE && huge.height <= MAX_PDF_EDGE, 'huge page clipped to max edge')
check(huge.pixels <= MAX_PDF_PAGE_PIXELS, 'huge page clipped to pixel budget')
rejects(() => pdfRenderSize(0, 100), 'zero width rejected')
rejects(() => pdfRenderSize(NaN, 100), 'NaN rejected')
rejects(() => pdfRenderSize(Infinity, 100), 'infinite width rejected')
check(checkPdfPixelBudget(0, 123) === 123, 'increment budget')
check(checkPdfPixelBudget(MAX_PDF_TOTAL_PIXELS - 1, 1) === MAX_PDF_TOTAL_PIXELS, 'budget boundary')
rejects(() => checkPdfPixelBudget(MAX_PDF_TOTAL_PIXELS, 1), 'over budget rejected')
rejects(() => checkPdfPixelBudget(0, -1), 'negative pixels rejected')

// ---------- an encrypted PDF is recognized ----------
const encoder = new TextEncoder()
check(!pdfIsEncrypted(encoder.encode('%PDF-1.7\n1 0 obj\n<< >>\nendobj\n')), 'a plain PDF is not encrypted')
check(pdfIsEncrypted(encoder.encode(
  '%PDF-1.7\ntrailer\n<< /Root 1 0 R /Encrypt 12 0 R >>\n')), 'an encrypted PDF is recognized')
check(pdfIsEncrypted(encoder.encode(
  '%PDF-1.7\n12 0 obj\n<< /Filter /Standard >>\nendobj\ntrailer\n<< /Encrypt 12 0 R >>\n')),
  'an encryption dictionary in the trailer is recognized')
check(!pdfIsEncrypted(encoder.encode('%PDF-1.7\nBT /Encrypt 12 0 R ET\n')),
  'the word Encrypt in a text is not an encrypted document')
check(!pdfIsEncrypted(encoder.encode(
  '%PDF-1.7\n1 0 obj\n<< /Length 42 >>\nstream\nBT /Encrypt 12 0 R ET\nendstream\nendobj\n')),
  'the word Encrypt in the content of a page is not an encrypted document')
check(!pdfIsEncrypted(encoder.encode('%PDF-1.7\ntrailer\n<< /Root 1 0 R >>\n')),
  'a trailer without an encryption dictionary is not encrypted')

// ---------- document information of an imported PDF ----------
const info = pdfDocumentInfo({
  Title: 'Quarterly Report',
  Author: 'Ada Lovelace',
  Subject: 'Financial summary',
  Keywords: 'report, finance; 2026',
  Creator: 'Acme Writer',
  Producer: 'Acme Publisher',
  CreationDate: "D:20200504030201Z",
  ModDate: "D:20210604030201Z",
  PDFFormatVersion: '1.7',
})
check(info.title === 'Quarterly Report', 'the title of the document is read')
check(info.author === 'Ada Lovelace', 'the author of the document is read')
check(info.subject === 'Financial summary', 'the subject of the document is read')
check(info.keywords?.join('|') === 'report|finance|2026', 'the keywords are split')
check(info.creator === 'Acme Writer', 'the creator of the document is read')
check(info.producer === 'Acme Publisher', 'the producer of the document is read')
check(info.creationDate === "D:20200504030201Z", 'the creation date is read')
check(info.modificationDate === "D:20210604030201Z", 'the modification date is read')
const emptyInfo = pdfDocumentInfo({ Title: '   ', Keywords: '' })
check(emptyInfo.title === undefined && emptyInfo.keywords === undefined,
  'an empty value is left out')
check(pdfDocumentInfo(null).title === undefined, 'a missing information dictionary is handled')
const fields = pdfDocumentInfoFields(info)
check(fields.length === 8, 'every value of the information dictionary is listed')
check(fields.every(field => field.group === 'PDF'), 'the values are listed as PDF fields')
check(fields.every(field => field.label.startsWith('PDF ')),
  'the labels do not collide with the fields of an image')
const merged = mergePdfDocumentInfo(undefined, info)
check(merged?.editable?.title === 'Quarterly Report', 'the title is editable')
check(merged?.editable?.author === 'Ada Lovelace', 'the author is editable')
check(merged?.editable?.description === 'Financial summary', 'the subject is editable')
check(merged?.editable?.keywords?.join('|') === 'report|finance|2026', 'the keywords are editable')
check(merged?.editable?.credit === 'Acme Writer', 'the creator is editable')
check(merged?.fields.length === 8, 'the values are listed in the File Info')
const withMetadata = mergePdfDocumentInfo({
  fileName: 'report.pdf', mimeType: 'application/pdf', fileSize: 10, format: 'PDF',
  fields: [{ group: 'File', tag: 'Name', label: 'File Name', value: 'report.pdf' }],
  editable: { title: 'Chosen Title' },
}, info)
check(withMetadata?.fields.length === 9, 'the values of the file are kept')
check(withMetadata?.editable?.title === 'Chosen Title', 'a value the document carries wins')
check(mergePdfDocumentInfo(undefined, undefined) === undefined,
  'a document without information keeps its metadata')
const rebuilt = editableMetadataFromFields(fields)
check(rebuilt.title === 'Quarterly Report', 'the title stays editable after a reset')
check(rebuilt.author === 'Ada Lovelace', 'the author stays editable after a reset')
check(rebuilt.description === 'Financial summary', 'the subject stays editable after a reset')
check(rebuilt.keywords?.join('|') === 'report|finance|2026', 'the keywords stay editable after a reset')
check(rebuilt.credit === 'Acme Writer', 'the creator stays editable after a reset')
const packet = pdfXmpPacket(merged, { title: 'Export Title', author: 'Export Author' })
check(!!packet?.includes('Export Title'), 'the XMP packet carries the title of the export')
check(!!packet?.includes('Export Author'), 'the XMP packet carries the author of the export')
check(!!packet?.includes('Copyright') === false, 'the packet carries no value that is not set')
check(pdfXmpPacket(undefined, undefined) === undefined,
  'a document without properties has no XMP packet')
// The 100 MiB import cap, and the multipage-export metadata defaults.
check(MAX_PDF_BYTES === 100 * 1024 * 1024, 'the import byte cap is 100 MiB')
{
  const m = defaultPdfMetadata({ title: 'x' })
  check(m.creator === "Chay's Photo Studio", 'the creator default is the app name')
  check(m.producer === "Chay's Photo Studio", 'the producer default is the app name')
  check(m.title === 'x', 'a provided title is kept')
  check(m.creationDate instanceof Date && m.modificationDate instanceof Date, 'dates are stamped')
}

console.log('PDF page selection, dimensions, raster memory budget, byte cap and default metadata: OK')
console.log('PDF document information: OK')
