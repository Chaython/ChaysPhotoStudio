/**
 * PDF page operations backed by pdf-lib. Unlike the visual-reference exporter,
 * these functions copy the original page objects, so untouched text, vectors,
 * images and annotation appearances survive reordering, extraction and merging.
 * pdf-lib does not re-register copied widget annotations in the AcroForm field
 * tree, so interactive form fields should be flattened before page operations.
 * All inputs are validated before pdf-lib sees them.
 */
import { degrees, PDFDocument, PDFHexString, PDFName, type PDFDict } from 'pdf-lib'
import { MAX_PDF_BYTES } from './pdf-import-plan'

export const MAX_PDF_OPERATION_PAGES = 512
export const MAX_PDF_PAGE_POINTS = 14_400

export interface PdfMetadata {
  title?: string
  author?: string
  subject?: string
  keywords?: string[]
  creator?: string
  producer?: string
  creationDate?: Date
  modificationDate?: Date
}

export interface PdfPageInfo {
  /** zero-based */
  index: number
  width: number
  height: number
  /** clockwise display rotation in degrees: 0, 90, 180 or 270 */
  rotation: number
}

export interface PdfInfo {
  pageCount: number
  pages: PdfPageInfo[]
  title?: string
  author?: string
  subject?: string
  keywords: string[]
  creator?: string
  producer?: string
}

function invalid(message: string): never {
  throw new Error(message)
}

function normalizeRotation(value: number): number {
  if (!Number.isFinite(value)) invalid('PDF page rotation must be a finite number')
  const rotation = ((Math.round(value) % 360) + 360) % 360
  if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) {
    invalid('PDF page rotation must be a multiple of 90°')
  }
  return rotation
}

export function assertPdfBytes(bytes: Uint8Array): void {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 8) invalid('PDF data is empty')
  if (bytes.byteLength > MAX_PDF_BYTES) invalid('PDF exceeds the 100 MiB page-operation limit')
  const head = bytes.subarray(0, Math.min(bytes.byteLength, 1024))
  let at = -1
  for (let i = 0; i <= head.length - 5; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 &&
        head[i + 3] === 0x46 && head[i + 4] === 0x2d) { at = i; break }
  }
  if (at < 0) invalid('Invalid PDF: %PDF signature not found')
}

export async function loadPdfDocument(bytes: Uint8Array): Promise<PDFDocument> {
  assertPdfBytes(bytes)
  try {
    return await PDFDocument.load(bytes, {
      ignoreEncryption: false,
      updateMetadata: false,
      throwOnInvalidObject: false,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/encrypt/i.test(message)) {
      invalid('Encrypted PDFs are not supported for page operations. Remove the password first.')
    }
    invalid(`Invalid or damaged PDF: ${message}`)
  }
}

function assertPageCount(count: number): void {
  if (!Number.isSafeInteger(count) || count < 1) invalid('PDF has no pages')
  if (count > MAX_PDF_OPERATION_PAGES) {
    invalid(`PDF page operations are limited to ${MAX_PDF_OPERATION_PAGES} pages`)
  }
}

export function assertPageIndices(indices: readonly number[], pageCount: number): number[] {
  assertPageCount(pageCount)
  if (!indices.length) invalid('Select at least one PDF page')
  if (indices.length > pageCount) invalid('Selected more PDF pages than the document contains')
  const seen = new Set<number>()
  const out: number[] = []
  for (const index of indices) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= pageCount) {
      invalid(`PDF page ${String(index)} is outside the document`)
    }
    if (seen.has(index)) invalid(`PDF page ${index + 1} is selected more than once`)
    seen.add(index)
    out.push(index)
  }
  return out
}

export function assertPageOrder(order: readonly number[], pageCount: number): number[] {
  assertPageCount(pageCount)
  if (order.length !== pageCount) invalid('PDF page order must include every page exactly once')
  const seen = new Set<number>()
  for (const index of order) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= pageCount) {
      invalid(`PDF page ${String(index)} is outside the document`)
    }
    if (seen.has(index)) invalid(`PDF page ${index + 1} appears more than once`)
    seen.add(index)
  }
  return [...order]
}

function keywordsOf(doc: PDFDocument): string[] {
  const raw = doc.getKeywords()
  if (!raw) return []
  // pdf-lib's setKeywords() joins with spaces, which is lossy for multi-word
  // keywords. We write commas ourselves; only split on explicit separators.
  return raw.split(/\s*[,;]\s*/).map(value => value.trim()).filter(Boolean)
}

function writeKeywords(doc: PDFDocument, raw: string): void {
  // pdf-lib exposes getInfoDict() at runtime but marks it private in its
  // typings. The public setKeywords() helper joins with spaces and destroys
  // multi-word keyword boundaries, so write the Info value directly.
  const info = (doc as unknown as { getInfoDict(): PDFDict }).getInfoDict()
  info.set(PDFName.of('Keywords'), PDFHexString.fromText(raw))
}

export async function readPdfInfo(bytes: Uint8Array): Promise<PdfInfo> {
  const doc = await loadPdfDocument(bytes)
  const pageCount = doc.getPageCount()
  assertPageCount(pageCount)
  const pages = doc.getPages().map((page, index) => {
    const size = page.getSize()
    if (!Number.isFinite(size.width) || !Number.isFinite(size.height) ||
        size.width <= 0 || size.height <= 0) {
      invalid(`PDF page ${index + 1} has invalid dimensions`)
    }
    return {
      index,
      width: size.width,
      height: size.height,
      rotation: normalizeRotation(page.getRotation().angle),
    }
  })
  return {
    pageCount,
    pages,
    title: doc.getTitle(),
    author: doc.getAuthor(),
    subject: doc.getSubject(),
    keywords: keywordsOf(doc),
    creator: doc.getCreator(),
    producer: doc.getProducer(),
  }
}

function copyMetadata(source: PDFDocument, target: PDFDocument): void {
  const title = source.getTitle()
  const author = source.getAuthor()
  const subject = source.getSubject()
  const keywords = source.getKeywords()
  const creator = source.getCreator()
  const producer = source.getProducer()
  const created = source.getCreationDate()
  const modified = source.getModificationDate()
  if (title) target.setTitle(title)
  if (author) target.setAuthor(author)
  if (subject) target.setSubject(subject)
  if (keywords) writeKeywords(target, keywords)
  if (creator) target.setCreator(creator)
  if (producer) target.setProducer(producer)
  if (created) target.setCreationDate(created)
  if (modified) target.setModificationDate(modified)
}

export function applyPdfMetadata(doc: PDFDocument, metadata?: PdfMetadata): void {
  if (!metadata) return
  if (metadata.title !== undefined) doc.setTitle(metadata.title)
  if (metadata.author !== undefined) doc.setAuthor(metadata.author)
  if (metadata.subject !== undefined) doc.setSubject(metadata.subject)
  if (metadata.keywords !== undefined) {
    writeKeywords(doc, metadata.keywords.map(value => value.trim()).filter(Boolean).join(', '))
  }
  if (metadata.creator !== undefined) doc.setCreator(metadata.creator)
  if (metadata.producer !== undefined) doc.setProducer(metadata.producer)
  if (metadata.creationDate !== undefined) doc.setCreationDate(metadata.creationDate)
  if (metadata.modificationDate !== undefined) doc.setModificationDate(metadata.modificationDate)
}

export async function savePdfDocument(doc: PDFDocument): Promise<Uint8Array> {
  if (doc.getPageCount() < 1) invalid('PDF must contain at least one page')
  return doc.save({ useObjectStreams: true, addDefaultPage: false })
}

async function copyPagesToNewDocument(
  source: PDFDocument,
  indices: readonly number[],
  metadata?: PdfMetadata,
  rotations?: Readonly<Record<number, number>>,
): Promise<PDFDocument> {
  const out = await PDFDocument.create()
  copyMetadata(source, out)
  applyPdfMetadata(out, metadata)
  const copied = await out.copyPages(source, [...indices])
  for (const [position, page] of copied.entries()) {
    const originalIndex = indices[position]
    const rotation = rotations?.[originalIndex]
    if (rotation !== undefined) page.setRotation(degrees(normalizeRotation(rotation)))
    out.addPage(page)
  }
  return out
}

export async function extractPdfPages(
  bytes: Uint8Array,
  pageIndices: readonly number[],
  metadata?: PdfMetadata,
  rotations?: Readonly<Record<number, number>>,
): Promise<Uint8Array> {
  const source = await loadPdfDocument(bytes)
  const indices = assertPageIndices(pageIndices, source.getPageCount())
  return savePdfDocument(await copyPagesToNewDocument(source, indices, metadata, rotations))
}

export async function reorderPdfPages(
  bytes: Uint8Array,
  order: readonly number[],
  metadata?: PdfMetadata,
  rotations?: Readonly<Record<number, number>>,
): Promise<Uint8Array> {
  const source = await loadPdfDocument(bytes)
  const indices = assertPageOrder(order, source.getPageCount())
  return savePdfDocument(await copyPagesToNewDocument(source, indices, metadata, rotations))
}

export async function deletePdfPages(
  bytes: Uint8Array,
  pageIndices: readonly number[],
  metadata?: PdfMetadata,
  rotations?: Readonly<Record<number, number>>,
): Promise<Uint8Array> {
  const source = await loadPdfDocument(bytes)
  const count = source.getPageCount()
  const removed = new Set(assertPageIndices(pageIndices, count))
  const keep = Array.from({ length: count }, (_, index) => index).filter(index => !removed.has(index))
  if (!keep.length) invalid('PDF page operations must leave at least one page')
  return savePdfDocument(await copyPagesToNewDocument(source, keep, metadata, rotations))
}

export async function rotatePdfPages(
  bytes: Uint8Array,
  rotations: Readonly<Record<number, number>>,
  metadata?: PdfMetadata,
): Promise<Uint8Array> {
  const doc = await loadPdfDocument(bytes)
  const count = doc.getPageCount()
  const entries = Object.entries(rotations)
  if (!entries.length) invalid('Specify at least one PDF page rotation')
  for (const [rawIndex, rawRotation] of entries) {
    const index = Number(rawIndex)
    if (!Number.isSafeInteger(index) || index < 0 || index >= count) {
      invalid(`PDF page ${rawIndex} is outside the document`)
    }
    doc.getPage(index).setRotation(degrees(normalizeRotation(rawRotation)))
  }
  applyPdfMetadata(doc, metadata)
  return savePdfDocument(doc)
}

export async function insertPdfPages(
  baseBytes: Uint8Array,
  insertedBytes: Uint8Array,
  atIndex: number,
  metadata?: PdfMetadata,
): Promise<Uint8Array> {
  const base = await loadPdfDocument(baseBytes)
  const inserted = await loadPdfDocument(insertedBytes)
  const baseCount = base.getPageCount()
  const insertedCount = inserted.getPageCount()
  assertPageCount(baseCount)
  assertPageCount(insertedCount)
  if (baseCount + insertedCount > MAX_PDF_OPERATION_PAGES) {
    invalid(`PDF page operations are limited to ${MAX_PDF_OPERATION_PAGES} pages`)
  }
  if (!Number.isSafeInteger(atIndex) || atIndex < 0 || atIndex > baseCount) {
    invalid(`Insert position ${String(atIndex)} is outside the document`)
  }
  const out = await PDFDocument.create()
  copyMetadata(base, out)
  applyPdfMetadata(out, metadata)
  const before = await out.copyPages(base, Array.from({ length: atIndex }, (_, index) => index))
  before.forEach(page => out.addPage(page))
  const added = await out.copyPages(inserted, Array.from({ length: inserted.getPageCount() }, (_, index) => index))
  added.forEach(page => out.addPage(page))
  const after = await out.copyPages(base, Array.from({ length: baseCount - atIndex }, (_, index) => atIndex + index))
  after.forEach(page => out.addPage(page))
  return savePdfDocument(out)
}

export async function mergePdfDocuments(
  sources: readonly Uint8Array[],
  metadata?: PdfMetadata,
): Promise<Uint8Array> {
  if (!sources.length) invalid('Select at least one PDF to merge')
  if (sources.length > 64) invalid('Merge at most 64 PDFs at once')
  const docs = await Promise.all(sources.map(loadPdfDocument))
  const total = docs.reduce((sum, doc) => sum + doc.getPageCount(), 0)
  assertPageCount(total)
  const out = await PDFDocument.create()
  copyMetadata(docs[0], out)
  applyPdfMetadata(out, metadata)
  for (const doc of docs) {
    const indices = Array.from({ length: doc.getPageCount() }, (_, index) => index)
    const copied = await out.copyPages(doc, indices)
    copied.forEach(page => out.addPage(page))
  }
  return savePdfDocument(out)
}

export async function updatePdfMetadata(
  bytes: Uint8Array,
  metadata: PdfMetadata,
): Promise<Uint8Array> {
  const doc = await loadPdfDocument(bytes)
  applyPdfMetadata(doc, metadata)
  return savePdfDocument(doc)
}
