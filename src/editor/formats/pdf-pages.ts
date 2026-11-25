/**
 * PDF page operations backed by pdf-lib. Unlike the visual-reference exporter,
 * these functions copy the original page objects, so untouched text, vectors,
 * images and annotation appearances survive reordering, extraction and merging.
 * pdf-lib copies widget annotations with their parent field dictionaries but
 * does not rebuild the AcroForm field tree; `restoreCopiedAcroForm` re-registers
 * those fields so imported text fields, checkboxes and signature widgets remain
 * fillable and signable after page operations. All inputs are validated before
 * pdf-lib sees them.
 */
import {
  degrees,
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObjectCopier,
  PDFRef,
  PDFString,
} from 'pdf-lib'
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

function fieldPartialName(dict: PDFDict): string | null {
  const name = dict.get(PDFName.of('T'))
  if (name instanceof PDFString || name instanceof PDFHexString) return name.decodeText()
  return null
}

/** Fully qualified parent name, excluding the terminal field's partial name. */
function fieldNamePrefix(doc: PDFDocument, field: PDFDict): string {
  const parts: string[] = []
  let parent = field.get(PDFName.of('Parent'))
  for (let depth = 0; depth < 32 && parent instanceof PDFRef; depth++) {
    const dict = doc.context.lookup(parent, PDFDict)
    if (!dict) break
    const name = fieldPartialName(dict)
    if (name) parts.unshift(name)
    parent = dict.get(PDFName.of('Parent'))
  }
  return parts.join('.')
}

/**
 * Re-register copied widget annotations in a new AcroForm. `copyPages` carries
 * the widget and parent field dictionaries (including values, flags and
 * appearance streams), but not the source catalog's AcroForm entry. This also
 * prunes widgets whose pages were not copied and renames duplicate field names
 * when several source PDFs are merged.
 */
function restoreCopiedAcroForm(out: PDFDocument, sources: readonly PDFDocument[]): void {
  const presentWidgets = new Set<string>()
  /** Terminal fields (the dictionaries that own FT) reached from live widgets. */
  const terminalFields = new Map<string, PDFRef>()
  /** Every field dictionary on a live widget's parent chain, including roots. */
  const liveFields = new Map<string, PDFRef>()
  /** Root fields, which are the entries that belong in AcroForm.Fields. */
  const rootFields = new Map<string, PDFRef>()

  for (const page of out.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let index = 0; index < annots.size(); index++) {
      const annotRef = annots.get(index)
      if (!(annotRef instanceof PDFRef)) continue
      const annot = out.context.lookup(annotRef, PDFDict)
      if (!annot || annot.get(PDFName.of('Subtype'))?.toString() !== '/Widget') continue
      presentWidgets.add(annotRef.toString())
      annot.set(PDFName.of('P'), page.ref)

      // A widget can be a merged field/widget (FT on the widget) or a kid of a
      // terminal field. Walk up until the dictionary that owns FT.
      let terminalRef = annotRef
      let terminal = annot
      let hasFieldType = !!terminal.get(PDFName.of('FT'))
      for (let depth = 0; depth < 32 && !hasFieldType; depth++) {
        const parent = terminal.get(PDFName.of('Parent'))
        if (!(parent instanceof PDFRef)) break
        const parentDict = out.context.lookup(parent, PDFDict)
        if (!parentDict) break
        terminalRef = parent
        terminal = parentDict
        hasFieldType = !!terminal.get(PDFName.of('FT'))
      }
      if (!hasFieldType) continue
      terminalFields.set(terminalRef.toString(), terminalRef)
      liveFields.set(terminalRef.toString(), terminalRef)

      // AcroForm.Fields contains roots only; child fields stay reachable
      // through their parent's Kids array.
      let rootRef = terminalRef
      let root = terminal
      for (let depth = 0; depth < 32; depth++) {
        const parent = root.get(PDFName.of('Parent'))
        if (!(parent instanceof PDFRef)) break
        const parentDict = out.context.lookup(parent, PDFDict)
        if (!parentDict) break
        rootRef = parent
        root = parentDict
        liveFields.set(rootRef.toString(), rootRef)
      }
      rootFields.set(rootRef.toString(), rootRef)
    }
  }
  if (!rootFields.size) return

  // Keep only kids that are widgets on a copied page or child fields that
  // still lead to one. This drops widgets from pages that were deleted or not
  // selected, along with field branches that became empty.
  for (const ref of liveFields.values()) {
    const field = out.context.lookup(ref, PDFDict)
    if (!field) continue
    const kids = field.lookupMaybe(PDFName.of('Kids'), PDFArray)
    if (!kids) continue
    const kept = kids.asArray().filter(kid => kid instanceof PDFRef &&
      (presentWidgets.has(kid.toString()) || liveFields.has(kid.toString())))
    if (kept.length === kids.size()) continue
    while (kids.size()) kids.remove(kids.size() - 1)
    for (const kid of kept) kids.push(kid)
  }

  // Merging documents commonly produces fields with identical names; suffix
  // the terminal names so viewers do not link unrelated fields into one value.
  const usedNames = new Set<string>()
  for (const ref of terminalFields.values()) {
    const field = out.context.lookup(ref, PDFDict)
    if (!field) continue
    const base = fieldPartialName(field)
    if (base === null) continue
    const prefix = fieldNamePrefix(out, field)
    let name = base
    let full = prefix ? `${prefix}.${name}` : name
    let suffix = 2
    while (usedNames.has(full)) {
      name = `${base}_${suffix++}`
      full = prefix ? `${prefix}.${name}` : name
    }
    if (name !== base) field.set(PDFName.of('T'), PDFHexString.fromText(name))
    usedNames.add(full)
  }

  const acroForm = out.getForm().acroForm
  for (const ref of rootFields.values()) acroForm.addField(ref)

  let sigFlags = 0
  let needAppearances = false
  let copiedDefaultAppearance = false
  for (const source of sources) {
    const sourceAcroForm = source.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
    if (!sourceAcroForm) continue
    const flags = sourceAcroForm.lookupMaybe(PDFName.of('SigFlags'), PDFNumber)
    if (flags) sigFlags |= flags.asNumber()
    if (sourceAcroForm.lookupMaybe(PDFName.of('NeedAppearances'), PDFBool)?.asBoolean()) {
      needAppearances = true
    }

    const resources = sourceAcroForm.lookupMaybe(PDFName.of('DR'), PDFDict)
    if (resources) {
      let target = acroForm.dict.lookupMaybe(PDFName.of('DR'), PDFDict)
      if (!target) {
        target = out.context.obj({})
        acroForm.dict.set(PDFName.of('DR'), target)
      }
      const copier = PDFObjectCopier.for(source.context, out.context)
      for (const [key, value] of resources.entries()) {
        if (!target.get(key)) target.set(key, copier.copy(value))
      }
    }

    if (!copiedDefaultAppearance) {
      const appearance = sourceAcroForm.get(PDFName.of('DA'))
      if (appearance) {
        acroForm.dict.set(PDFName.of('DA'),
          PDFObjectCopier.for(source.context, out.context).copy(appearance))
        copiedDefaultAppearance = true
      }
    }
  }
  if (sigFlags) acroForm.dict.set(PDFName.of('SigFlags'), PDFNumber.of(sigFlags))
  if (needAppearances) acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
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
  restoreCopiedAcroForm(out, [source])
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
  // Copy every base page in one pass so a field whose widgets span the insert
  // position keeps a single shared field dictionary instead of being split.
  const basePages = await out.copyPages(
    base, Array.from({ length: baseCount }, (_, index) => index))
  const added = await out.copyPages(
    inserted, Array.from({ length: insertedCount }, (_, index) => index))
  basePages.slice(0, atIndex).forEach(page => out.addPage(page))
  added.forEach(page => out.addPage(page))
  basePages.slice(atIndex).forEach(page => out.addPage(page))
  restoreCopiedAcroForm(out, [base, inserted])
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
  restoreCopiedAcroForm(out, docs)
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
