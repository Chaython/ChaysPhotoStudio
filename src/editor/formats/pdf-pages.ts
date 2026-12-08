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
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObjectCopier,
  PDFPage,
  PDFRef,
  PDFStream,
  PDFString,
} from 'pdf-lib'
import type { PDFObject } from 'pdf-lib'
import { MAX_PDF_BYTES } from './pdf-import-plan'
import {
  copyPdfStructureTree,
  pdfStructureParents,
  pdfStructureRoles,
  writePdfStructureTree,
} from './pdf-structure'
import {
  copyPdfThreads,
  writePdfThreads,
  type PdfThreadPage,
} from './pdf-threads'
import { copyPdfBeads, type PdfBeadPage } from './pdf-beads'
import { copyPdfPlainValue, resolvePdfValue } from './pdf-plain-values'
import { raisePdfVersion } from './pdf-version'
import { copyPdfPortfolio } from './pdf-portfolio'
import {
  pdfCalculationOrder, pdfCalculationRefs, pdfFieldFullName, writePdfCalculationOrder,
} from './pdf-form-order'

export const MAX_PDF_OPERATION_PAGES = 512
export const MAX_PDF_PAGE_POINTS = 14_400

/** The resource categories of the default resources of a form. */
export const PDF_FORM_RESOURCE_CATEGORIES = [
  'Font', 'XObject', 'ExtGState', 'ColorSpace', 'Pattern', 'Shading', 'Properties',
] as const

/** Read a dictionary of an untrusted document without failing on a wrong type. */
function safePdfDict(dict: PDFDict, key: string): PDFDict | null {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFDict) ?? null
  } catch {
    return null
  }
}

/**
 * Add the resources of a form that the target does not have.
 *
 * The resources of a form are looked up by name, so two merged documents can
 * use the same name for different faces. The entries of the target win, because
 * they belong to the document that is written, and the missing names are added
 * one by one, so a face of a second document does not disappear behind the
 * whole category of the first one.
 */
export function mergePdfFormResources(
  context: PDFContext,
  target: PDFDict,
  source: PDFDict | null,
  copier: PDFObjectCopier,
): number {
  if (!source) return 0
  let copied = 0
  for (const category of PDF_FORM_RESOURCE_CATEGORIES) {
    const entries = safePdfDict(source, category)
    if (!entries) continue
    let targetEntries = safePdfDict(target, category)
    if (!targetEntries) {
      targetEntries = context.obj({})
      target.set(PDFName.of(category), targetEntries)
    }
    for (const [key, value] of entries.entries()) {
      if (targetEntries.has(key)) continue
      targetEntries.set(key, copier.copy(value))
      copied++
    }
  }
  return copied
}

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

/** The keywords of a document, split on the separators a writer may use. */
export function keywordsOf(doc: PDFDocument): string[] {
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

// ---------- Internal link destinations and outlines ----------
// pdf-lib copies page annotations, but page references inside /Dest and GoTo
// actions still point at the source document. Copying such a reference can even
// clone an orphan page object. The helpers below detach internal links before
// copying, then rebuild them against the output pages. The catalog outline tree
// is not copied by copyPages at all, so it is rebuilt the same way.

interface PdfCopiedPageMap {
  source: PDFDocument
  /** source page index -> copied page in the output document */
  pages: Map<number, PDFPage>
  /**
   * The copier that copied the pages of the source.
   *
   * The copier remembers the objects it has copied, so an object of the source
   * that the pages name - a layer group, for example - is the same object in
   * the output as the one the pages use.
   */
  copier: PDFObjectCopier
}

interface DetachedPdfLink {
  source: PDFDocument
  pageIndex: number
  annot: PDFDict
  /** Destination array and its source page index, when /Dest was present. */
  dest: PDFArray | null
  destPageIndex: number | null
  /** GoTo action destination, when /A was a local GoTo action. */
  goTo: PDFArray | null
  goToPageIndex: number | null
}

/** A jump of an action of a page that waits for the pages of the output. */
interface DetachedPdfPageAction {
  source: PDFDocument
  /** The action of the source that holds the jump. */
  action: PDFDict
  /** The destination of the jump. */
  destination: PDFArray
  /** The page of the source the jump points at. */
  pageIndex: number
}

function pdfTextKey(value: PDFObject | undefined): string | null {
  if (value instanceof PDFName) return value.decodeText()
  if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText()
  return null
}

function lookupPdfNameTree(
  doc: PDFDocument, node: PDFDict, key: string, depth = 0,
): PDFObject | null {
  if (depth > 32) return null
  const names = node.lookupMaybe(PDFName.of('Names'), PDFArray)
  if (names) {
    const limit = Math.min(names.size() - 1, 20_000)
    for (let index = 0; index < limit; index += 2) {
      if (pdfTextKey(names.get(index)) === key) return names.get(index + 1)
    }
  }
  const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray)
  if (kids) {
    for (let index = 0; index < Math.min(kids.size(), 64); index++) {
      const kid = doc.context.lookupMaybe(kids.get(index), PDFDict)
      if (!kid) continue
      const found = lookupPdfNameTree(doc, kid, key, depth + 1)
      if (found) return found
    }
  }
  return null
}

function resolvePdfNamedDestination(doc: PDFDocument, name: string): PDFObject | null {
  const dests = doc.catalog.lookupMaybe(PDFName.of('Dests'), PDFDict)
  if (dests) {
    const value = dests.get(PDFName.of(name))
    if (value) return doc.context.lookup(value) ?? null
  }
  const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  const tree = names?.lookupMaybe(PDFName.of('Dests'), PDFDict)
  return tree ? lookupPdfNameTree(doc, tree, name) : null
}

/** Resolve an explicit destination array, a destination dictionary, or a
 * named destination. Returns null when the value cannot be resolved locally. */
export function pdfDestinationArray(
  doc: PDFDocument, value: PDFObject | undefined, depth = 0,
): PDFArray | null {
  if (!value || depth > 8) return null
  const object = doc.context.lookup(value)
  if (object instanceof PDFArray) return object
  if (object instanceof PDFDict) {
    const nested = object.get(PDFName.of('D'))
    return nested ? pdfDestinationArray(doc, nested, depth + 1) : null
  }
  const name = pdfTextKey(object)
  if (!name) return null
  const resolved = resolvePdfNamedDestination(doc, name)
  return resolved ? pdfDestinationArray(doc, resolved, depth + 1) : null
}

function pdfPageRefIndex(doc: PDFDocument): Map<string, number> {
  const indices = new Map<string, number>()
  for (const [index, page] of doc.getPages().entries()) {
    indices.set(page.ref.toString(), index)
  }
  return indices
}

function pdfDestinationPageIndex(
  doc: PDFDocument, array: PDFArray, pageRefs: Map<string, number>, depth = 0,
): number | null {
  if (depth > 8 || array.size() < 1) return null
  const first = array.get(0)
  if (first instanceof PDFRef) return pageRefs.get(first.toString()) ?? null
  if (first instanceof PDFNumber) {
    const value = first.asNumber()
    return Number.isSafeInteger(value) && value >= 0 ? value : null
  }
  const name = pdfTextKey(first)
  if (!name) return null
  const resolved = resolvePdfNamedDestination(doc, name)
  const nested = resolved ? pdfDestinationArray(doc, resolved) : null
  return nested && nested !== array
    ? pdfDestinationPageIndex(doc, nested, pageRefs, depth + 1) : null
}

function remapPdfDestination(
  out: PDFDocument, array: PDFArray, page: PDFPage, source?: PDFDocument,
): PDFArray {
  const rest = array.asArray().slice(1)
  // A coordinate may be an indirect object of the source document, so it is
  // copied into the output instead of being carried over as a foreign ref.
  const copier = source ? PDFObjectCopier.for(source.context, out.context) : null
  return out.context.obj([
    page.ref,
    ...rest.map(value => (copier ? copier.copy(value) : value)),
  ])
}

/**
 * Prepare annotations before copyPages. Every annotation loses /P so
 * PDFObjectCopier cannot clone its source page; widgets get it back from
 * restoreCopiedAcroForm. Links are removed and re-attached after copying with
 * destinations remapped to the output pages. A link whose target page is not
 * included is dropped when it has no other action to keep.
 */
function detachPdfPageLinks(
  source: PDFDocument, included: ReadonlySet<number>,
): DetachedPdfLink[] {
  const pageRefs = pdfPageRefIndex(source)
  const detached: DetachedPdfLink[] = []
  for (const [pageIndex, page] of source.getPages().entries()) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let index = annots.size() - 1; index >= 0; index--) {
      const annot = annots.lookupMaybe(index, PDFDict)
      if (!annot) continue
      // /P is optional; removing it stops PDFObjectCopier from cloning the
      // source page. Widgets and links get it restored after copying.
      annot.delete(PDFName.of('P'))
      const isLink = annot.get(PDFName.of('Subtype'))?.toString() === '/Link'
      const hasDest = !!annot.get(PDFName.of('Dest'))
      const action = annot.lookupMaybe(PDFName.of('A'), PDFDict)
      const isGoTo = action?.get(PDFName.of('S'))?.toString() === '/GoTo'
      // Detach every link so /P cannot make pdf-lib clone the source page.
      if (!isLink && !hasDest && !isGoTo) continue

      let dest: PDFArray | null = null
      let destPageIndex: number | null = null
      if (hasDest) {
        dest = pdfDestinationArray(source, annot.get(PDFName.of('Dest')))
        destPageIndex = dest ? pdfDestinationPageIndex(source, dest, pageRefs) : null
        if (destPageIndex === null || !included.has(destPageIndex)) {
          annot.delete(PDFName.of('Dest'))
          dest = null
          destPageIndex = null
        }
      }

      let goTo: PDFArray | null = null
      let goToPageIndex: number | null = null
      if (isGoTo && action) {
        goTo = pdfDestinationArray(source, action.get(PDFName.of('D')))
        goToPageIndex = goTo ? pdfDestinationPageIndex(source, goTo, pageRefs) : null
        if (goToPageIndex === null || !included.has(goToPageIndex)) {
          annot.delete(PDFName.of('A'))
          goTo = null
          goToPageIndex = null
        }
      }

      // An internal link whose target page was removed and that has no other
      // action is dead; drop it. URI links and inert links are still copied.
      if ((hasDest || isGoTo) &&
          !annot.get(PDFName.of('Dest')) && !annot.get(PDFName.of('A'))) {
        annots.remove(index)
        continue
      }

      if (dest) annot.delete(PDFName.of('Dest'))
      if (goTo) annot.delete(PDFName.of('A'))
      detached.push({ source, pageIndex, annot, dest, destPageIndex, goTo, goToPageIndex })
      annots.remove(index)
    }
  }
  return detached
}

function restorePdfPageLinks(
  out: PDFDocument, maps: readonly PdfCopiedPageMap[], detached: readonly DetachedPdfLink[],
): number {
  let restored = 0
  for (const link of detached) {
    const map = maps.find(candidate => candidate.source === link.source)
    const page = map?.pages.get(link.pageIndex)
    if (!page) continue
    const copied = PDFObjectCopier.for(link.source.context, out.context).copy(link.annot)
    if (!(copied instanceof PDFDict)) continue
    copied.set(PDFName.of('P'), page.ref)
    if (link.dest && link.destPageIndex !== null) {
      const target = map?.pages.get(link.destPageIndex)
      if (target) copied.set(PDFName.of('Dest'), remapPdfDestination(out, link.dest, target))
    }
    if (link.goTo && link.goToPageIndex !== null) {
      const target = map?.pages.get(link.goToPageIndex)
      if (target) {
        copied.set(PDFName.of('A'), out.context.obj({
          S: 'GoTo',
          D: remapPdfDestination(out, link.goTo, target),
        }))
      }
    }
    page.node.addAnnot(out.context.register(copied))
    restored++
  }
  return restored
}

/**
 * Prepare the actions of the pages before the pages are copied.
 *
 * A page may carry actions that run when it is opened, closed or printed. A
 * jump in such an action names a page of the source, and copying it as it is
 * would drag that page into the output as a page outside the page tree. The
 * destination is therefore taken out of the action and written again once the
 * pages of the output exist.
 *
 * A jump to a page that is not part of the output loses its destination, so the
 * output never points at a page it does not have.
 */
function detachPdfPageActions(
  source: PDFDocument, included: ReadonlySet<number>,
): DetachedPdfPageAction[] {
  const pageRefs = pdfPageRefIndex(source)
  const detached: DetachedPdfPageAction[] = []
  const visit = (dict: PDFDict, depth: number): void => {
    if (depth > 16) return
    if (dict.get(PDFName.of('S'))?.toString() === '/GoTo') {
      const destination = pdfDestinationArray(source, dict.get(PDFName.of('D')))
      if (destination) {
        const index = pdfDestinationPageIndex(source, destination, pageRefs)
        dict.delete(PDFName.of('D'))
        if (index !== null && included.has(index)) {
          detached.push({ source, action: dict, destination, pageIndex: index })
        }
      }
    }
    const next = dict.get(PDFName.of('Next'))
    const nextDict = next instanceof PDFRef
      ? source.context.lookupMaybe(next, PDFDict)
      : next
    if (nextDict instanceof PDFDict) {
      visit(nextDict, depth + 1)
      return
    }
    if (!(next instanceof PDFArray)) return
    for (let index = 0; index < next.size(); index++) {
      const entry = next.get(index)
      const entryDict = entry instanceof PDFRef
        ? source.context.lookupMaybe(entry, PDFDict)
        : entry
      if (entryDict instanceof PDFDict) visit(entryDict, depth + 1)
    }
  }
  for (const [pageIndex, page] of source.getPages().entries()) {
    if (!included.has(pageIndex)) continue
    const events = page.node.get(PDFName.of('AA'))
    const dict = events instanceof PDFRef
      ? source.context.lookupMaybe(events, PDFDict)
      : events
    if (!(dict instanceof PDFDict)) continue
    for (const [, value] of dict.entries()) {
      const action = value instanceof PDFRef
        ? source.context.lookupMaybe(value, PDFDict)
        : value
      if (action instanceof PDFDict) {
        visit(action, 0)
        continue
      }
      if (!(value instanceof PDFArray)) continue
      for (const entry of value.asArray()) {
        const entryDict = entry instanceof PDFRef
          ? source.context.lookupMaybe(entry, PDFDict)
          : entry
        if (entryDict instanceof PDFDict) visit(entryDict, 0)
      }
    }
  }
  return detached
}

/**
 * Write the destinations of the jumps of the actions of the pages again.
 *
 * The action was copied with the page, so the copier of the source gives the
 * action of the output, and its destination points at the copied page.
 */
function restorePdfPageActions(
  out: PDFDocument, maps: readonly PdfCopiedPageMap[],
  detached: readonly DetachedPdfPageAction[],
): number {
  let restored = 0
  for (const entry of detached) {
    const map = maps.find(candidate => candidate.source === entry.source)
    if (!map) continue
    const target = map.pages.get(entry.pageIndex)
    if (!target) continue
    const copied = map.copier.copy(entry.action)
    if (!(copied instanceof PDFDict)) continue
    copied.set(PDFName.of('D'),
      remapPdfDestination(out, entry.destination, target, entry.source))
    restored++
  }
  return restored
}

interface PdfOutlineSourceItem {
  source: PDFDocument
  title: PDFObject | null
  flags: PDFObject | null
  color: PDFObject | null
  dest: PDFArray | null
  destPageIndex: number | null
  goTo: PDFArray | null
  goToPageIndex: number | null
  uriAction: PDFDict | null
  closed: boolean
  children: PdfOutlineSourceItem[]
}

function readPdfOutlineItems(
  map: PdfCopiedPageMap, parent: PDFDict, pageRefs: Map<string, number>,
  visited: Set<PDFDict>, depth = 0,
): PdfOutlineSourceItem[] {
  if (depth > 32) return []
  const source = map.source
  const items: PdfOutlineSourceItem[] = []
  let cursor = parent.get(PDFName.of('First'))
  for (let guard = 0; cursor && guard < 2000; guard++) {
    const dict = source.context.lookupMaybe(cursor, PDFDict)
    if (!dict || visited.has(dict)) break
    visited.add(dict)
    cursor = dict.get(PDFName.of('Next'))

    const dest = pdfDestinationArray(source, dict.get(PDFName.of('Dest')))
    const destPageIndex = dest ? pdfDestinationPageIndex(source, dest, pageRefs) : null
    const action = dict.lookupMaybe(PDFName.of('A'), PDFDict)
    const actionType = action?.get(PDFName.of('S'))?.toString()
    let goTo: PDFArray | null = null
    let goToPageIndex: number | null = null
    let uriAction: PDFDict | null = null
    if (actionType === '/GoTo' && action) {
      goTo = pdfDestinationArray(source, action.get(PDFName.of('D')))
      goToPageIndex = goTo ? pdfDestinationPageIndex(source, goTo, pageRefs) : null
      if (goToPageIndex === null || !map.pages.has(goToPageIndex)) {
        goTo = null
        goToPageIndex = null
      }
    } else if (actionType === '/URI' && action) {
      uriAction = action
    }

    const children = readPdfOutlineItems(map, dict, pageRefs, visited, depth + 1)
    const hasValidDest = dest !== null && destPageIndex !== null && map.pages.has(destPageIndex)
    const hasValidGoTo = goTo !== null && goToPageIndex !== null
    if (!hasValidDest && !hasValidGoTo && !uriAction && !children.length) continue

    const count = dict.lookupMaybe(PDFName.of('Count'), PDFNumber)
    items.push({
      source,
      title: dict.get(PDFName.of('Title')) ?? null,
      flags: dict.get(PDFName.of('F')) ?? null,
      color: dict.get(PDFName.of('C')) ?? null,
      dest: hasValidDest ? dest : null,
      destPageIndex: hasValidDest ? destPageIndex : null,
      goTo: hasValidGoTo ? goTo : null,
      goToPageIndex: hasValidGoTo ? goToPageIndex : null,
      uriAction,
      closed: !!count && count.asNumber() < 0,
      children,
    })
  }
  return items
}

interface WrittenPdfOutline {
  first: PDFRef
  last: PDFRef
  count: number
}

function writePdfOutlineItems(
  out: PDFDocument, maps: readonly PdfCopiedPageMap[],
  items: readonly PdfOutlineSourceItem[], parent: PDFRef,
): WrittenPdfOutline | null {
  if (!items.length) return null
  const written: Array<{ ref: PDFRef; count: number }> = []
  for (const item of items) {
    const map = maps.find(candidate => candidate.source === item.source)
    if (!map) continue
    const copier = PDFObjectCopier.for(item.source.context, out.context)
    const dict = out.context.obj({})
    const ref = out.context.register(dict)
    dict.set(PDFName.of('Parent'), parent)
    dict.set(PDFName.of('Title'),
      item.title ? copier.copy(item.title) : PDFString.of('Untitled'))
    if (item.flags) dict.set(PDFName.of('F'), copier.copy(item.flags))
    if (item.color) dict.set(PDFName.of('C'), copier.copy(item.color))

    if (item.dest && item.destPageIndex !== null) {
      const target = map.pages.get(item.destPageIndex)
      if (target) {
        dict.set(PDFName.of('Dest'),
          remapPdfDestination(out, item.dest, target))
      }
    }
    if (item.goTo && item.goToPageIndex !== null) {
      const target = map.pages.get(item.goToPageIndex)
      if (target) {
        dict.set(PDFName.of('A'), out.context.obj({
          S: 'GoTo',
          D: remapPdfDestination(out, item.goTo, target),
        }))
      }
    } else if (item.uriAction) {
      const action = copier.copy(item.uriAction)
      if (action instanceof PDFDict) dict.set(PDFName.of('A'), action)
    }

    const children = writePdfOutlineItems(out, maps, item.children, ref)
    if (children) {
      dict.set(PDFName.of('First'), children.first)
      dict.set(PDFName.of('Last'), children.last)
      dict.set(PDFName.of('Count'),
        PDFNumber.of(item.closed ? -children.count : children.count))
    }
    written.push({ ref, count: children?.count ?? 0 })
  }
  if (!written.length) return null
  for (let index = 0; index < written.length; index++) {
    const dict = out.context.lookup(written[index].ref, PDFDict)
    if (index > 0) dict.set(PDFName.of('Prev'), written[index - 1].ref)
    if (index + 1 < written.length) dict.set(PDFName.of('Next'), written[index + 1].ref)
  }
  const count = written.reduce((sum, entry) => sum + 1 + entry.count, 0)
  return { first: written[0].ref, last: written[written.length - 1].ref, count }
}

/**
 * Copy the open action of a source document into the output document.
 *
 * The open action tells a viewer where the document opens. Only a jump to a
 * page is carried over: a script or a file would run or open something the
 * output must not bring along. The page of the destination is remapped to the
 * copied page, so a document still opens where it opened before.
 */
function copyPdfOpenAction(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): boolean {
  for (const map of maps) {
    const raw = map.source.catalog.get(PDFName.of('OpenAction'))
    if (!raw) continue
    const action = raw instanceof PDFRef ? map.source.context.lookup(raw) : raw
    // A named destination: the named destinations of the source are copied, so
    // the name still finds its page.
    if (action instanceof PDFName || action instanceof PDFString) {
      const resolved = resolvePdfNamedDestination(map.source, action.decodeText())
      const array = resolved ? pdfDestinationArray(map.source, resolved) : null
      if (!array || !pdfCopiedDestinationPage(map, array)) continue
      out.catalog.set(PDFName.of('OpenAction'), map.copier.copy(action))
      return true
    }
    if (action instanceof PDFArray) {
      const target = pdfCopiedDestinationPage(map, action)
      if (!target) continue
      out.catalog.set(PDFName.of('OpenAction'),
        remapPdfDestination(out, action, target, map.source))
      return true
    }
    if (action instanceof PDFDict) {
      // Only a jump to a page is safe to carry over.
      if (action.get(PDFName.of('S'))?.toString() !== '/GoTo') continue
      const rawDestination = action.get(PDFName.of('D'))
      const array = rawDestination instanceof PDFRef
        ? map.source.context.lookupMaybe(rawDestination, PDFArray)
        : rawDestination
      if (!(array instanceof PDFArray)) continue
      const target = pdfCopiedDestinationPage(map, array)
      if (!target) continue
      const copied = map.copier.copy(action)
      if (!(copied instanceof PDFDict)) continue
      copied.set(PDFName.of('D'), remapPdfDestination(out, array, target, map.source))
      out.catalog.set(PDFName.of('OpenAction'), copied)
      return true
    }
  }
  return false
}

/** The copied page a destination of a source points at. */
function pdfCopiedDestinationPage(
  map: PdfCopiedPageMap, array: PDFArray,
): PDFPage | null {
  const index = pdfDestinationPageIndex(map.source, array, pdfPageRefIndex(map.source))
  if (index === null) return null
  return map.pages.get(index) ?? null
}

/**
 * Copy the transition, the display duration and the thumbnail of every copied
 * page.
 *
 * These entries describe how a page is shown: the transition that comes before
 * it, how long it stays on the screen and the picture a viewer shows while it
 * loads. A page operation writes new pages, so the entries are copied into
 * them and a presentation keeps its effects.
 */
function copyPdfPageExtras(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  let copied = 0
  for (const map of maps) {
    const sourcePages = map.source.getPages()
    for (const [sourceIndex, page] of map.pages) {
      const source = sourcePages[sourceIndex]
      if (!source) continue
      const transition = source.node.get(PDFName.of('Trans'))
      if (transition) {
        const value = transition instanceof PDFRef
          ? map.source.context.lookup(transition)
          : transition
        if (value instanceof PDFArray || value instanceof PDFDict) {
          page.node.set(PDFName.of('Trans'), copyPdfPageValue(out, map, transition))
          copied++
        }
      }
      const duration = source.node.get(PDFName.of('Dur'))
      if (duration) {
        const value = duration instanceof PDFRef
          ? map.source.context.lookup(duration)
          : duration
        if (value instanceof PDFNumber) {
          page.node.set(PDFName.of('Dur'), copyPdfPageValue(out, map, duration))
          copied++
        }
      }
      const thumbnail = source.node.get(PDFName.of('Thumb'))
      if (thumbnail) {
        const value = thumbnail instanceof PDFRef
          ? map.source.context.lookup(thumbnail)
          : thumbnail
        if (value instanceof PDFStream) {
          page.node.set(PDFName.of('Thumb'), copyPdfPageValue(out, map, thumbnail))
          copied++
        }
      }
    }
  }
  return copied
}

/**
 * Copy a value of a source page into the output document.
 *
 * An indirect object stays indirect, so the copied page and the source share
 * one object in the output instead of writing it twice. A stream that the
 * source kept directly in the page is registered, because a stream cannot be
 * written as a direct object of a dictionary.
 */
function copyPdfPageValue(
  out: PDFDocument, map: PdfCopiedPageMap, value: PDFObject,
): PDFObject {
  if (value instanceof PDFRef) return map.copier.copy(value)
  const copied = map.copier.copy(value)
  if (copied instanceof PDFStream) return out.context.register(copied)
  return copied
}

/** Rebuild the source catalogs' outline trees in the output document. */
function copyPdfOutlines(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  const topLevel: PdfOutlineSourceItem[] = []
  for (const map of maps) {
    const outlines = map.source.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)
    if (!outlines) continue
    topLevel.push(...readPdfOutlineItems(
      map, outlines, pdfPageRefIndex(map.source), new Set()))
  }
  if (!topLevel.length) return 0
  const root = out.context.obj({ Type: 'Outlines' })
  const rootRef = out.context.register(root)
  const written = writePdfOutlineItems(out, maps, topLevel, rootRef)
  if (!written) return 0
  root.set(PDFName.of('First'), written.first)
  root.set(PDFName.of('Last'), written.last)
  root.set(PDFName.of('Count'), PDFNumber.of(written.count))
  out.catalog.set(PDFName.of('Outlines'), rootRef)
  return written.count
}

// ---------- Document structures of a page operation ----------
// A page operation writes a new document, so the structures that live in the
// catalog are not copied by pdf-lib: the attachments of the document, the
// named destinations, the viewer settings, the page labels and the XMP packet
// are rebuilt here, so a reordered or extracted document still reads the same.

/** The entries of a name tree of a source document. */
function collectPdfNameTree(
  doc: PDFDocument, tree: PDFDict, limit = 512,
): Array<[string, PDFObject]> {
  const entries: Array<[string, PDFObject]> = []
  const collect = (node: PDFDict, depth: number): void => {
    if (depth > 16 || entries.length >= limit) return
    const list = node.lookupMaybe(PDFName.of('Names'), PDFArray)
    if (list) {
      for (let index = 0; index + 1 < list.size() && entries.length < limit; index += 2) {
        const name = list.get(index)
        const value = list.get(index + 1)
        if (!(name instanceof PDFString) && !(name instanceof PDFHexString)) continue
        const text = name.decodeText().replace(/[\u0000-\u001f\u007f]/g, '').trim()
        if (!text || text.length > 512) continue
        entries.push([text, value])
      }
    }
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray)
    if (!kids) return
    for (let index = 0; index < Math.min(kids.size(), 64); index++) {
      const kid = doc.context.lookupMaybe(kids.get(index), PDFDict)
      if (kid) collect(kid, depth + 1)
    }
  }
  collect(tree, 0)
  return entries
}

/** Write a name tree into the catalog of the output document. */
function writePdfNameTree(
  out: PDFDocument, key: string, entries: readonly (readonly [string, PDFObject])[],
): void {
  if (!entries.length) return
  const list: PDFObject[] = []
  for (const [name, value] of entries) list.push(PDFString.of(name), value)
  const root = out.context.obj({ Names: out.context.obj(list) })
  const catalogNames = out.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  if (catalogNames) {
    catalogNames.set(PDFName.of(key), out.context.register(root))
  } else {
    out.catalog.set(PDFName.of('Names'), out.context.obj({
      [key]: out.context.register(root),
    }))
  }
}

/**
 * Copy the embedded files of the sources into the output document.
 *
 * The files are listed in the catalog under `/Names /EmbeddedFiles`, which is
 * where a viewer shows the attachments of a PDF. The names of the tree are
 * kept, and every file specification is copied with its file.
 *
 * The media of a multimedia annotation belongs to the document as well, so it
 * is listed with the files when the source does not list it already.
 */
function copyPdfEmbeddedFiles(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  const entries: Array<[string, PDFObject]> = []
  const names = new Set<string>()
  for (const map of maps) {
    const tree = map.source.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
      ?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
    const copier = PDFObjectCopier.for(map.source.context, out.context)
    if (tree) {
      for (const [name, value] of collectPdfNameTree(map.source, tree)) {
        if (names.has(name)) continue
        names.add(name)
        entries.push([name, copier.copy(value)])
      }
    }
    for (const [name, value] of collectPdfMediaAssets(map.source)) {
      if (names.has(name)) continue
      names.add(name)
      entries.push([name, copier.copy(value)])
    }
  }
  writePdfNameTree(out, 'EmbeddedFiles', entries)
  return entries.length
}

/**
 * The media of the multimedia annotations of a document.
 *
 * A multimedia annotation holds its media in a list of assets. The files are
 * part of the document, so they are listed with the embedded files and a reader
 * finds them in its attachment panel.
 */
function collectPdfMediaAssets(source: PDFDocument): Array<[string, PDFObject]> {
  const entries: Array<[string, PDFObject]> = []
  for (const page of source.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let index = 0; index < annots.size(); index++) {
      const annot = annots.lookupMaybe(index, PDFDict)
      if (!annot) continue
      if (annot.get(PDFName.of('Subtype'))?.toString() !== '/RichMedia') continue
      const content = safePdfDict(annot, 'RichMediaContent')
      const assets = content ? safePdfDict(content, 'Assets') : null
      const list = assets?.lookupMaybe(PDFName.of('Names'), PDFArray)
      if (!list) continue
      for (let entry = 0; entry + 1 < list.size() && entries.length < 512; entry += 2) {
        const name = list.get(entry)
        const value = list.get(entry + 1)
        const text = pdfTextKey(name)
        if (!text || text.length > 512) continue
        entries.push([text, value])
      }
    }
  }
  return entries
}

/**
 * Copy the named destinations of the sources into the output document.
 *
 * A named destination points at a page of the document, so its page is
 * replaced by the copied page. A destination whose page is not part of the
 * output is left out, because it would point nowhere.
 */
function copyPdfNamedDestinations(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  const entries: Array<[string, PDFObject]> = []
  const names = new Set<string>()
  for (const map of maps) {
    const tree = map.source.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
      ?.lookupMaybe(PDFName.of('Dests'), PDFDict)
    if (!tree) continue
    const pageRefs = pdfPageRefIndex(map.source)
    for (const [name, value] of collectPdfNameTree(map.source, tree)) {
      if (names.has(name)) continue
      const resolved = map.source.context.lookup(value) ?? value
      if (!(resolved instanceof PDFArray)) continue
      const pageIndex = pdfDestinationPageIndex(map.source, resolved, pageRefs)
      if (pageIndex === null) continue
      const target = map.pages.get(pageIndex)
      if (!target) continue
      names.add(name)
      entries.push([name, remapPdfDestination(out, resolved, target, map.source)])
    }
  }
  writePdfNameTree(out, 'Dests', entries)
  return entries.length
}

/**
 * Copy the viewer settings of the source document into the output document.
 *
 * The page layout, the page mode, the viewer preferences, the language and
 * the page labels describe how a document is read. The page labels are
 * remapped to the pages of the output, and a page mode is only kept when the
 * output carries what it shows.
 *
 * The base URI of the document is copied as well: a relative link of the
 * source only finds its target when the base URI is there.
 */
function copyPdfViewerSettings(
  out: PDFDocument,
  maps: readonly PdfCopiedPageMap[],
  content: { outline: boolean; attachments: boolean },
): number {
  let copied = 0
  const first = maps[0]
  if (!first) return 0
  const copier = PDFObjectCopier.for(first.source.context, out.context)
  const preferences = first.source.catalog.lookupMaybe(PDFName.of('ViewerPreferences'), PDFDict)
  if (preferences) {
    out.catalog.set(PDFName.of('ViewerPreferences'), copier.copy(preferences))
    copied++
  }
  const language = first.source.catalog.lookupMaybe(PDFName.of('Lang'), PDFString, PDFHexString)
  if (language) {
    out.catalog.set(PDFName.of('Lang'), copier.copy(language))
    copied++
  }
  const base = first.source.catalog.lookupMaybe(PDFName.of('URI'), PDFDict)
  if (base) {
    out.catalog.set(PDFName.of('URI'), copier.copy(base))
    copied++
  }
  const layout = first.source.catalog.lookupMaybe(PDFName.of('PageLayout'), PDFName)
  if (layout) {
    out.catalog.set(PDFName.of('PageLayout'), copier.copy(layout))
    copied++
  }
  const mode = first.source.catalog.lookupMaybe(PDFName.of('PageMode'), PDFName)
  if (mode) {
    const name = mode.decodeText()
    const keeps = name === 'UseNone' || name === 'UseThumbs' || name === 'FullScreen' ||
      (name === 'UseOutlines' && content.outline) ||
      (name === 'UseAttachments' && content.attachments)
    if (keeps) {
      out.catalog.set(PDFName.of('PageMode'), copier.copy(mode))
      copied++
    }
  }
  copied += copyPdfPageLabels(out, maps)
  return copied
}

/**
 * Copy the page labels of the source document into the output document.
 *
 * A label tells a viewer how to number a page: "i", "ii", "A-1" and so on.
 * The labels are read from the number tree of the source and written for the
 * pages of the output, so the numbering of the document survives.
 */
function copyPdfPageLabels(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  const outputIndices = new Map<string, number>()
  out.getPages().forEach((page, index) => outputIndices.set(page.ref.toString(), index))
  const nums: PDFObject[] = []
  for (const map of maps) {
    const tree = map.source.catalog.lookupMaybe(PDFName.of('PageLabels'), PDFDict)
    if (!tree) continue
    const entries: Array<[number, PDFDict]> = []
    const collect = (node: PDFDict, depth: number): void => {
      if (depth > 16 || entries.length >= 512) return
      const nums = node.lookupMaybe(PDFName.of('Nums'), PDFArray)
      if (nums) {
        for (let index = 0; index + 1 < nums.size() && entries.length < 512; index += 2) {
          const key = nums.get(index)
          const value = nums.get(index + 1)
          if (key instanceof PDFNumber && value instanceof PDFDict) {
            entries.push([key.asNumber(), value])
          }
        }
      }
      const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray)
      if (!kids) return
      for (let index = 0; index < Math.min(kids.size(), 64); index++) {
        const kid = map.source.context.lookupMaybe(kids.get(index), PDFDict)
        if (kid) collect(kid, depth + 1)
      }
    }
    collect(tree, 0)
    if (!entries.length) continue
    entries.sort((a, b) => a[0] - b[0])
    const copier = PDFObjectCopier.for(map.source.context, out.context)
    for (const [sourcePage, copiedPage] of map.pages) {
      const outputPage = outputIndices.get(copiedPage.ref.toString())
      if (outputPage === undefined) continue
      // A label applies from its page until the next label starts.
      let label: PDFDict | null = null
      for (const [start, value] of entries) {
        if (start > sourcePage) break
        label = value
      }
      if (!label) continue
      nums.push(PDFNumber.of(outputPage), copier.copy(label))
    }
  }
  if (!nums.length) return 0
  out.catalog.set(PDFName.of('PageLabels'), out.context.obj({
    Nums: out.context.obj(nums),
  }))
  return 1
}

/** The content streams of a page, in the order of the page. */
function pdfContentStreamRefs(page: PDFPage): Array<PDFRef | null> {
  const contents = page.node.get(PDFName.of('Contents'))
  if (contents instanceof PDFRef) return [contents]
  if (contents instanceof PDFArray) {
    return contents.asArray().map(entry => (entry instanceof PDFRef ? entry : null))
  }
  return []
}

/**
 * The copied content streams of the pages of a source.
 *
 * The copy of a page keeps the streams of the page in the same order, so the
 * stream of the source and its copy are found next to each other.
 */
function pdfCopiedContentStreams(map: PdfCopiedPageMap): Map<string, PDFRef> {
  const streams = new Map<string, PDFRef>()
  for (const [sourceIndex, copiedPage] of map.pages) {
    const sourcePage = map.source.getPages()[sourceIndex]
    if (!sourcePage) continue
    const original = pdfContentStreamRefs(sourcePage)
    const copied = pdfContentStreamRefs(copiedPage)
    for (let index = 0; index < original.length; index++) {
      const from = original[index]
      const to = copied[index]
      if (from && to) streams.set(from.toString(), to)
    }
  }
  return streams
}

/**
 * The names that the roles of a source get in the output document.
 *
 * Two documents can use the same name for different roles, so a role that
 * means something else in the output gets a name of its own. The roles of the
 * output are the roles of its role map and the standard roles that its
 * elements use for themselves.
 */
function pdfStructureRenames(
  source: PDFDocument,
  root: PDFDict,
  roles: Map<string, string>,
  direct: Set<string>,
  index: number,
): Map<string, string> {
  const renames = new Map<string, string>()
  const used = pdfStructureRoles(source, root)
  const fresh = (role: string): string => {
    let name = `${role}_${index}`
    let counter = 1
    while (roles.has(name) || direct.has(name)) name = `${role}_${index}_${counter++}`
    return name
  }
  for (const [role, name] of used.custom) {
    const existing = roles.get(role)
    if (existing === undefined && !direct.has(role)) {
      roles.set(role, name)
      continue
    }
    if (existing === name) continue
    const renamed = fresh(role)
    renames.set(role, renamed)
    roles.set(renamed, name)
  }
  for (const role of used.direct) {
    if (roles.has(role)) {
      const renamed = fresh(role)
      renames.set(role, renamed)
      roles.set(renamed, role)
    } else {
      direct.add(role)
    }
  }
  return renames
}

/**
 * Copy the logical structure of the sources into the output document.
 *
 * A tagged PDF holds the meaning of its content: the headings, the paragraphs,
 * the tables and the figures. The structure tree of every source is copied
 * with the elements of the pages that were copied, and the trees are merged
 * into the one tree of the output.
 */
function copyPdfStructureTrees(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  const elements: PDFObject[] = []
  const roles = new Map<string, string>()
  const direct = new Set<string>()
  const ids: Array<[string, PDFObject]> = []
  const parentTree = new Map<number, Map<number, PDFRef>>()
  const parentPages = new Map<number, PDFPage>()
  const annotationTree = new Map<number, PDFRef>()
  let key = 0
  let overflow = false
  for (const [index, map] of maps.entries()) {
    const root = map.source.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)
    if (!root) continue
    const pages = new Map<number, PDFPage>()
    for (const [sourceIndex, page] of map.pages) pages.set(sourceIndex + 1, page)
    const streams = pdfCopiedContentStreams(map)
    const renames = pdfStructureRenames(map.source, root, roles, direct, index)
    const copy = copyPdfStructureTree(out, map.source, root, {
      pages,
      // The content of a page of the output is the content of the copied page.
      content: (pageNumber, streamRef) => {
        const page = pages.get(pageNumber)
        if (!page) return null
        if (streamRef) {
          const mapped = streams.get(streamRef)
          if (mapped) return mapped
        }
        return pdfContentStreamRefs(page)[0] ?? null
      },
      role: role => renames.get(role) ?? role,
      // The same copier is used for the pages, so an object that is named
      // twice in the source is one object in the output as well.
      copier: map.copier,
    })
    elements.push(...copy.elements)
    for (const [key, value] of copy.ids) {
      if (!ids.some(([name]) => name === key)) ids.push([key, value])
    }
    if (copy.overflow) overflow = true
    for (const pageNumber of [...copy.pages].sort((a, b) => a - b)) {
      const page = pages.get(pageNumber)
      const marked = copy.parentTree.get(pageNumber)
      if (!page || !marked) continue
      parentPages.set(key, page)
      parentTree.set(key, marked)
      key++
    }
    // The annotations of a copied page name the entry of the parent tree of
    // the source that holds the element they belong to. The parent tree of the
    // output has its own numbers, so every annotation is given a number of its
    // own that points at the copy of its element.
    const parents = pdfStructureParents(map.source)
    for (const page of map.pages.values()) {
      const annots = page.node.Annots()
      if (!annots) continue
      for (let position = 0; position < annots.size(); position++) {
        const ref = annots.get(position)
        if (!(ref instanceof PDFRef)) continue
        const annotation = out.context.lookup(ref, PDFDict)
        if (!annotation) continue
        const number = annotation.lookupMaybe(PDFName.of('StructParent'), PDFNumber)
        if (!number) continue
        const element = parents.get(number.asNumber())
        const copiedElement = element ? copy.refs.get(element.toString()) : undefined
        if (!copiedElement) {
          // The element of the annotation was not copied, so the annotation
          // belongs to no element of the output.
          annotation.delete(PDFName.of('StructParent'))
          continue
        }
        annotationTree.set(key, copiedElement)
        annotation.set(PDFName.of('StructParent'), out.context.obj(key))
        key++
      }
    }
  }
  // A page without structure carries no number of a parent tree, so the
  // number of the source is removed from the copied page.
  const structured = new Set([...parentPages.values()].map(page => page.ref.toString()))
  for (const source of maps) {
    for (const page of source.pages.values()) {
      if (!structured.has(page.ref.toString())) {
        page.node.delete(PDFName.of('StructParents'))
      }
    }
  }
  if (overflow) {
    parentTree.clear()
    parentPages.clear()
    annotationTree.clear()
  }
  return writePdfStructureTree(out, {
    elements, roles, ids, parentTree, annotationTree,
  }, parentPages)
}

/** Copy the XMP packet of the source document into the output document. */
function copyPdfXmp(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  let copied = 0
  for (const map of maps) {
    if (copied) break
    const packet = map.source.catalog.get(PDFName.of('Metadata'))
    if (!packet) continue
    const copier = PDFObjectCopier.for(map.source.context, out.context)
    out.catalog.set(PDFName.of('Metadata'), copier.copy(packet))
    copied++
  }
  return copied
}

/**
 * Copy the version of the source document into the output document.
 *
 * The catalog names the version of PDF the document was written for. The
 * version of the first source that names one is kept, and a document that uses
 * a feature of a newer version needs the newer version, so the higher of the
 * two wins.
 */
function copyPdfVersion(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  let copied = 0
  for (const map of maps) {
    const version = map.source.catalog.lookupMaybe(PDFName.of('Version'), PDFString, PDFHexString)
    if (!version) continue
    let text = ''
    try {
      text = version.decodeText()
    } catch {
      continue
    }
    if (raisePdfVersion(out, text)) copied++
  }
  return copied
}

/**
 * Copy the output intents of the source document into the output document.
 *
 * An output intent names the color profile a document was prepared for, so a
 * reader shows the colors of the source the way the author intended. A PDF/A
 * file needs one, so a page operation keeps it as well. The intents of the
 * first source that has one are used, because a merged document shows one
 * profile for all of its pages.
 */
function copyPdfOutputIntents(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  for (const map of maps) {
    const intents = map.source.catalog.lookupMaybe(PDFName.of('OutputIntents'), PDFArray)
    if (!intents || intents.size() === 0) continue
    const list: PDFObject[] = []
    for (let index = 0; index < intents.size(); index++) {
      const copied = map.copier.copy(intents.get(index))
      if (copied) list.push(copied)
    }
    if (!list.length) continue
    out.catalog.set(PDFName.of('OutputIntents'), out.context.obj(list))
    return list.length
  }
  return 0
}

/**
 * Copy pages with a shared copier.
 *
 * pdf-lib copies the pages of a document with a copier of its own. A page
 * operation needs to know which objects of the source ended up in the output,
 * so the pages are copied with a copier that the caller keeps: the layers of
 * the source are then the same objects in the output as the ones the pages
 * name.
 */
async function copyPdfPages(
  out: PDFDocument,
  source: PDFDocument,
  indices: readonly number[],
  copier: PDFObjectCopier,
): Promise<PDFPage[]> {
  await source.flush()
  const pages = source.getPages()
  const copied: PDFPage[] = []
  for (const index of indices) {
    const node = copier.copy(pages[index].node)
    const ref = out.context.register(node)
    copied.push(PDFPage.of(node, ref, out))
  }
  return copied
}

/**
 * Copy the layers of the sources into the output document.
 *
 * A document with layers draws its layers into its pages and remembers which
 * of them are shown. The groups and their state live in the catalog, so a page
 * operation has to write them again: without them every layer of the source
 * would show, even the ones the source had hidden.
 */
function copyPdfOptionalContent(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  const groups: PDFObject[] = []
  const order: PDFObject[] = []
  const on: PDFObject[] = []
  const off: PDFObject[] = []
  let count = 0
  for (const map of maps) {
    const properties = map.source.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
    if (!properties) continue
    const list = properties.lookupMaybe(PDFName.of('OCGs'), PDFArray)
    if (!list || list.size() === 0) continue
    // The copier already copied the groups that the pages name, so the groups
    // of the output are the same objects as the ones in the pages.
    const copied = map.copier.copy(properties)
    if (!(copied instanceof PDFDict)) continue
    const copiedGroups = copied.lookupMaybe(PDFName.of('OCGs'), PDFArray)
    if (!copiedGroups || copiedGroups.size() === 0) continue
    for (let index = 0; index < copiedGroups.size(); index++) {
      groups.push(copiedGroups.get(index))
    }
    count += copiedGroups.size()
    const config = copied.lookupMaybe(PDFName.of('D'), PDFDict)
    if (!config) continue
    const copiedOrder = config.lookupMaybe(PDFName.of('Order'), PDFArray)
    if (copiedOrder) {
      for (let index = 0; index < copiedOrder.size(); index++) order.push(copiedOrder.get(index))
    }
    const copiedOn = config.lookupMaybe(PDFName.of('ON'), PDFArray)
    if (copiedOn) {
      for (let index = 0; index < copiedOn.size(); index++) on.push(copiedOn.get(index))
    }
    const copiedOff = config.lookupMaybe(PDFName.of('OFF'), PDFArray)
    if (copiedOff) {
      for (let index = 0; index < copiedOff.size(); index++) off.push(copiedOff.get(index))
    }
  }
  if (!count) return 0
  out.catalog.set(PDFName.of('OCProperties'), out.context.obj({
    OCGs: out.context.obj(groups),
    D: out.context.obj({
      // The order of the layers is the order of the sources; a source without
      // an order keeps the order of its groups.
      Order: out.context.obj(order.length ? order : groups),
      ON: out.context.obj(on),
      OFF: out.context.obj(off),
    }),
  }))
  return count
}

/**
 * Copy the legal notice and the private data of the sources into the output
 * document.
 *
 * A document may say who owns it in its legal notice, and it may carry data
 * for the program that wrote it. Both are part of the document, so they are
 * copied into the output.
 *
 * The private data is application specific, so only the plain values of it
 * are copied: a value that points at a page of a source is left out, because
 * copying it would bring the source into the output. The first source that has
 * the data wins, because the output is one document and cannot carry two
 * notices.
 */
function copyPdfDocumentDetails(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  const first = maps[0]
  if (!first) return 0
  const legal = first.source.catalog.lookupMaybe(PDFName.of('Legal'), PDFString, PDFHexString)
  if (legal) {
    out.catalog.set(PDFName.of('Legal'), first.copier.copy(legal))
  }
  const piece = first.source.catalog.lookupMaybe(PDFName.of('PieceInfo'), PDFDict)
  if (piece) {
    const value = copyPdfPlainValue(out, first.source, piece)
    if (value) out.catalog.set(PDFName.of('PieceInfo'), value)
  }
  // A document that was made by capturing a web page keeps the faces and the
  // colors of that page.
  const spider = first.source.catalog.lookupMaybe(PDFName.of('SpiderInfo'), PDFDict)
  if (spider) {
    const value = copyPdfPlainValue(out, first.source, spider)
    if (value) out.catalog.set(PDFName.of('SpiderInfo'), value)
  }
  // A portfolio is a collection of files that the document carries.
  const collection = first.source.catalog.lookupMaybe(PDFName.of('Collection'), PDFDict)
  if (collection) {
    const value = copyPdfPortfolio(out, first.source, collection, first.copier)
    if (value) out.catalog.set(PDFName.of('Collection'), value)
  }
  // A document may name the extensions it uses. The list belongs to the
  // document, so the first source that names them wins.
  const extensions = first.source.catalog.lookupMaybe(PDFName.of('Extensions'), PDFArray)
  if (extensions) {
    const value = copyPdfPlainValue(out, first.source, extensions)
    if (value) out.catalog.set(PDFName.of('Extensions'), value)
  }
  return (legal ? 1 : 0) + (piece ? 1 : 0) + (spider ? 1 : 0) + (collection ? 1 : 0)
}

/**
 * Copy the associated files of the sources into the output document.
 *
 * A document may name the files that belong to it, such as the model behind a
 * three-dimensional annotation. They live in the catalog under `/AF`, and every
 * file travels with its own content.
 *
 * The files of every source are listed in the output, because the output holds
 * the pages of all of them.
 */
function copyPdfAssociatedFiles(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  const list: PDFObject[] = []
  const names = new Set<string>()
  for (const map of maps) {
    const raw = map.source.catalog.get(PDFName.of('AF'))
    if (!raw) continue
    const value = resolvePdfValue(map.source, raw)
    const specs: PDFObject[] = []
    if (value instanceof PDFArray) {
      for (const entry of value.asArray()) {
        if (specs.length >= 256) break
        const spec = resolvePdfValue(map.source, entry)
        if (spec instanceof PDFDict) specs.push(entry)
      }
    } else if (value instanceof PDFDict) {
      specs.push(raw)
    }
    for (const spec of specs) {
      const key = fileSpecKey(map.source, spec)
      if (key) {
        if (names.has(key)) continue
        names.add(key)
      }
      list.push(map.copier.copy(spec))
    }
  }
  if (!list.length) return 0
  out.catalog.set(PDFName.of('AF'), out.context.obj(list))
  return list.length
}

/**
 * The name of a file specification, so the same file is not listed twice.
 *
 * Two sources may name the same file. The name of the file tells them apart
 * when they have one.
 */
function fileSpecKey(source: PDFDocument, value: PDFObject): string | null {
  const spec = resolvePdfValue(source, value)
  if (!(spec instanceof PDFDict)) return null
  for (const key of ['UF', 'F', 'DOS', 'Mac', 'Unix']) {
    const name = spec.lookupMaybe(PDFName.of(key), PDFString, PDFHexString)
    if (!name) continue
    try {
      const text = name.decodeText().trim()
      if (text) return text
    } catch {
      // A name that cannot be read tells nothing, so the next one is tried.
    }
  }
  return null
}

/**
 * Copy the article threads of the sources into the output document.
 *
 * A thread is an article that runs through the pages of a document. Every bead
 * of the thread points at the page it belongs to, so a thread of a source keeps
 * the pages that were copied and loses the beads of the pages that were not.
 */
function copyPdfThreadsFromSources(
  out: PDFDocument,
  maps: readonly PdfCopiedPageMap[],
): number {
  const refs: PDFRef[] = []
  for (const map of maps) {
    const pages = new Map<number, PdfThreadPage>()
    for (const [sourceIndex, page] of map.pages) {
      // A copied page keeps its own size and its own rotation, so the place of
      // a bead does not move.
      pages.set(sourceIndex + 1, { page })
    }
    const copy = copyPdfThreads(out, map.source, pages)
    refs.push(...copy.refs)
  }
  return writePdfThreads(out, refs)
}

/**
 * Copy the article beads of the pages of the sources into the output document.
 *
 * A document of PDF 1.3 to PDF 1.6 keeps its articles in its pages: every page
 * lists its beads under `/B`, and every bead points at the bead that follows
 * it. A bead whose page was not copied is left out, and the chain is closed
 * around the beads that stayed.
 */
function copyPdfBeadsFromSources(
  out: PDFDocument,
  maps: readonly PdfCopiedPageMap[],
): number {
  let copied = 0
  for (const map of maps) {
    const pages = new Map<number, PdfBeadPage>()
    for (const [sourceIndex, page] of map.pages) {
      // A copied page keeps its own size and its own rotation, so the place of
      // a bead does not move.
      pages.set(sourceIndex + 1, { page })
    }
    copied += copyPdfBeads(out, map.source, pages)
  }
  return copied
}

/**
 * Copy the document structures of the sources into the output document.
 *
 * The attachments, the named destinations, the viewer settings, the page
 * labels and the XMP packet of a document live in its catalog, so a page
 * operation has to write them again for the new document.
 */
function copyPdfDocumentStructures(
  out: PDFDocument,
  maps: readonly PdfCopiedPageMap[],
  outline: number,
): { attachments: number; destinations: number; settings: number } {
  const attachments = copyPdfEmbeddedFiles(out, maps)
  const destinations = copyPdfNamedDestinations(out, maps)
  const settings = copyPdfViewerSettings(out, maps, {
    outline: outline > 0,
    attachments: attachments > 0,
  })
  copyPdfStructureTrees(out, maps)
  copyPdfOptionalContent(out, maps)
  copyPdfXmp(out, maps)
  copyPdfVersion(out, maps)
  copyPdfOutputIntents(out, maps)
  copyPdfOpenAction(out, maps)
  copyPdfPageExtras(out, maps)
  copyPdfThreadsFromSources(out, maps)
  copyPdfBeadsFromSources(out, maps)
  copyPdfDocumentDetails(out, maps)
  copyPdfAssociatedFiles(out, maps)
  copyPdfDocumentScripts(out, maps)
  return { attachments, destinations, settings }
}

/**
 * Copy the scripts of the source document into the output document.
 *
 * A document may carry actions that run when it is opened, closed, saved or
 * printed, and it may list scripts in the name tree of the catalog. A page
 * operation writes the pages of the source into a new document, so the scripts
 * of the document belong to that document as well.
 *
 * The first source that carries the actions wins, because the output is one
 * document and cannot run the actions of two documents at once. The scripts of
 * the name tree of every source are kept, because a name tree may hold many
 * scripts and every one of them has its own name.
 */
function copyPdfDocumentScripts(out: PDFDocument, maps: readonly PdfCopiedPageMap[]): number {
  const entries: Array<[string, PDFObject]> = []
  const names = new Set<string>()
  let actions = false
  for (const map of maps) {
    if (!actions) {
      const sourceActions = map.source.catalog.lookupMaybe(PDFName.of('AA'), PDFDict)
      if (sourceActions) {
        const copied = copyPdfActionEvents(out, map, sourceActions)
        if (copied) {
          out.catalog.set(PDFName.of('AA'), copied)
          actions = true
        }
      }
    }
    const tree = map.source.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
      ?.lookupMaybe(PDFName.of('JavaScript'), PDFDict)
    if (!tree) continue
    const pageRefs = pdfPageRefIndex(map.source)
    for (const [name, value] of collectPdfNameTree(map.source, tree)) {
      if (names.has(name)) continue
      const action = copyPdfAction(out, map, value, pageRefs)
      if (!action) continue
      names.add(name)
      entries.push([name, action])
    }
  }
  writePdfNameTree(out, 'JavaScript', entries)
  return entries.length
}

/**
 * Copy the additional actions of a document into the output document.
 *
 * The additional actions of a document are a dictionary of events, and every
 * event holds an action. An event whose action cannot be copied is left out.
 */
function copyPdfActionEvents(
  out: PDFDocument, map: PdfCopiedPageMap, events: PDFDict,
): PDFRef | null {
  const pageRefs = pdfPageRefIndex(map.source)
  const copied = out.context.obj({})
  for (const [key, value] of events.entries()) {
    const action = copyPdfAction(out, map, value, pageRefs)
    if (!action) continue
    copied.set(key, action)
  }
  return copied.keys().length ? out.context.register(copied) : null
}

/**
 * Copy an action of a source document into the output document.
 *
 * A jump to a page is rebuilt: the page of the source is replaced by the page
 * of the output, and a jump to a page that is not part of the output is left
 * out, so the output never points at a page it does not have and the page of
 * the source never travels into it. An action may chain other actions through
 * `/Next`, and every action of the chain is copied as well.
 */
function copyPdfAction(
  out: PDFDocument,
  map: PdfCopiedPageMap,
  value: PDFObject,
  pageRefs: Map<string, number>,
  depth = 0,
): PDFObject | null {
  if (depth > 16) return null
  if (value instanceof PDFArray) {
    const list: PDFObject[] = []
    for (const entry of value.asArray()) {
      const copied = copyPdfAction(out, map, entry, pageRefs, depth + 1)
      if (copied) list.push(copied)
    }
    return list.length ? out.context.obj(list) : null
  }
  const dict = map.source.context.lookupMaybe(value, PDFDict)
  if (!dict) return null
  const type = dict.lookupMaybe(PDFName.of('S'), PDFName)?.decodeText() ?? null
  const rawNext = dict.get(PDFName.of('Next'))
  const next = rawNext
    ? copyPdfAction(out, map, rawNext, pageRefs, depth + 1)
    : null
  // A jump to a page that is not part of the output is left out, and the
  // action that follows it still runs.
  if (type === 'GoTo') {
    const destination = pdfDestinationArray(map.source, dict.get(PDFName.of('D')))
    const index = destination
      ? pdfDestinationPageIndex(map.source, destination, pageRefs)
      : null
    const target = index === null ? null : map.pages.get(index) ?? null
    if (!destination || !target) return next
    const action = out.context.obj({})
    for (const [key, entry] of dict.entries()) {
      if (key.toString() === '/Next' || key.toString() === '/D') continue
      action.set(key, map.copier.copy(entry))
    }
    action.set(PDFName.of('D'), remapPdfDestination(out, destination, target, map.source))
    if (next) action.set(PDFName.of('Next'), next)
    return out.context.register(action)
  }
  const action = out.context.obj({})
  for (const [key, entry] of dict.entries()) {
    if (key.toString() === '/Next') continue
    action.set(key, map.copier.copy(entry))
  }
  if (next) action.set(PDFName.of('Next'), next)
  return out.context.register(action)
}

/**
 * Give a copied widget appearance the resources of its own document.
 *
 * Many writers leave the resources of a widget appearance out and let the
 * viewer find the face in the default resources of the form: a widget
 * appearance inherits them from the AcroForm, not from its page. Merged
 * documents use the same names for different faces, so the appearance of every
 * widget receives the default resources of the form it came from, and the
 * resources of its page fill the gaps. An appearance that brings its own
 * resources keeps them; only the entries it does not have are added.
 */
function attachWidgetAppearanceResources(
  out: PDFDocument,
  widget: PDFDict,
  page: PDFPage,
  source: PDFDocument | null,
): void {
  const appearance = safePdfDict(widget, 'AP')
  const normal = appearance?.get(PDFName.of('N'))
  if (!normal) return
  let pageResources: PDFDict | null = null
  try {
    pageResources = page.node.Resources() ?? null
  } catch {
    // A page without usable resources simply leaves the appearance as it is.
  }
  const sourceAcroForm = source ? safePdfDict(source.catalog, 'AcroForm') : null
  const formResources = sourceAcroForm ? safePdfDict(sourceAcroForm, 'DR') : null
  const copier = source ? PDFObjectCopier.for(source.context, out.context) : null
  if (!copier && !pageResources) return

  const attach = (stream: PDFStream): void => {
    const existing = stream.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? null
    const merged = existing ?? out.context.obj({})
    let added = false
    for (const category of PDF_FORM_RESOURCE_CATEGORIES) {
      const entries = merged.lookupMaybe(PDFName.of(category), PDFDict) ?? out.context.obj({})
      let count = 0
      // The default resources of the form come first: they belong to the widget
      // and name the faces it draws with. Entries the appearance already has are
      // never replaced, so a shared name cannot pick up another document's face.
      const formEntries = formResources ? safePdfDict(formResources, category) : null
      if (formEntries && copier) {
        for (const [key, value] of formEntries.entries()) {
          if (entries.has(key)) continue
          entries.set(key, copier.copy(value))
          count++
        }
      }
      // The resources of the page fill the gaps.
      const pageEntries = pageResources ? safePdfDict(pageResources, category) : null
      if (pageEntries) {
        for (const [key, value] of pageEntries.entries()) {
          if (entries.has(key)) continue
          entries.set(key, value)
          count++
        }
      }
      if (!count) continue
      if (!merged.has(PDFName.of(category))) merged.set(PDFName.of(category), entries)
      added = true
    }
    // An appearance that already had resources keeps them; only the missing
    // entries were added.
    if (added) stream.dict.set(PDFName.of('Resources'), merged)
  }

  // `/N` is normally a stream, but a checkbox or radio button keeps one
  // appearance stream per state in a dictionary and an array can hold several
  // appearances, so collect every normal stream before filling its resources.
  const seen = new Set<string>()
  const visit = (value: PDFObject | undefined, depth: number): void => {
    if (!value || depth > 4) return
    let resolved: PDFObject | undefined = value
    if (value instanceof PDFRef) {
      const key = value.toString()
      if (seen.has(key)) return
      seen.add(key)
      resolved = out.context.lookup(value)
    }
    if (!resolved) return
    if (resolved instanceof PDFStream) {
      attach(resolved)
    } else if (resolved instanceof PDFArray) {
      for (const item of resolved.asArray()) visit(item, depth + 1)
    } else if (resolved instanceof PDFDict) {
      for (const [, item] of resolved.entries()) visit(item, depth + 1)
    }
  }
  visit(normal, 0)
}

/**
 * Whether a field already inherits a default appearance from itself or one of
 * its ancestors. The AcroForm-wide `/DA` is not considered: it belongs to one
 * source document and is not safe for a merged form.
 */
function fieldHasDefaultAppearance(out: PDFDocument, field: PDFDict): boolean {
  let current = field
  for (let depth = 0; depth < 32; depth++) {
    if (current.get(PDFName.of('DA'))) return true
    const parent = current.get(PDFName.of('Parent'))
    if (!(parent instanceof PDFRef)) return false
    const next = out.context.lookup(parent, PDFDict)
    if (!next) return false
    current = next
  }
  return true
}

/**
 * Re-register copied widget annotations in a new AcroForm. `copyPages` carries
 * the widget and parent field dictionaries (including values, flags and
 * appearance streams), but not the source catalog's AcroForm entry. This also
 * prunes widgets whose pages were not copied and renames duplicate field names
 * when several source PDFs are merged.
 */
function restoreCopiedAcroForm(
  out: PDFDocument,
  sources: readonly PDFDocument[],
  maps: readonly PdfCopiedPageMap[] = [],
): void {
  const presentWidgets = new Set<string>()
  /** Terminal fields (the dictionaries that own FT) reached from live widgets. */
  const terminalFields = new Map<string, PDFRef>()
  /** Every field dictionary on a live widget's parent chain, including roots. */
  const liveFields = new Map<string, PDFRef>()
  /** Root fields, which are the entries that belong in AcroForm.Fields. */
  const rootFields = new Map<string, PDFRef>()
  /** Source document that owns each live field, used for its default resources. */
  const fieldSources = new Map<string, number>()
  /** Copied page reference to the source document it came from. */
  const pageSources = new Map<string, number>()
  maps.forEach((map, index) => {
    for (const page of map.pages.values()) pageSources.set(page.ref.toString(), index)
  })

  for (const page of out.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    const pageSource = pageSources.get(page.ref.toString())
    for (let index = 0; index < annots.size(); index++) {
      const annotRef = annots.get(index)
      if (!(annotRef instanceof PDFRef)) continue
      const annot = out.context.lookup(annotRef, PDFDict)
      if (!annot || annot.get(PDFName.of('Subtype'))?.toString() !== '/Widget') continue
      presentWidgets.add(annotRef.toString())
      annot.set(PDFName.of('P'), page.ref)
      // A widget appearance often has no resources of its own and uses the
      // default resources of the form instead. Merged documents share the names
      // of those resources, so every appearance gets the resources of the
      // document it came from.
      attachWidgetAppearanceResources(
        out, annot, page, pageSource === undefined ? null : sources[pageSource])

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
      if (pageSource !== undefined && !fieldSources.has(terminalRef.toString())) {
        fieldSources.set(terminalRef.toString(), pageSource)
      }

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
        if (pageSource !== undefined && !fieldSources.has(rootRef.toString())) {
          fieldSources.set(rootRef.toString(), pageSource)
        }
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

  // The calculation order of a form names its fields, so the order of the
  // source is carried over to the fields that were copied. The names are read
  // before the duplicate names are renamed, because the order names the fields
  // of the source.
  const calculationFields = new Map<number, Map<string, PDFRef>>()
  for (const [fieldKey, sourceIndex] of fieldSources) {
    const fieldRef = terminalFields.get(fieldKey)
    if (!fieldRef) continue
    const field = out.context.lookup(fieldRef, PDFDict)
    if (!field) continue
    const name = pdfFieldFullName(out, field)
    if (!name) continue
    let names = calculationFields.get(sourceIndex)
    if (!names) {
      names = new Map<string, PDFRef>()
      calculationFields.set(sourceIndex, names)
    }
    if (!names.has(name)) names.set(name, fieldRef)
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

  // The calculation order of every source is carried over, so a reader that
  // calculates the form of the output finds the same order.
  const calculationRefs: PDFRef[] = []
  sources.forEach((source, index) => {
    const names = calculationFields.get(index)
    if (!names) return
    calculationRefs.push(...pdfCalculationRefs(pdfCalculationOrder(source), names))
  })
  writePdfCalculationOrder(out, calculationRefs)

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

    const resources = safePdfDict(sourceAcroForm, 'DR')
    if (resources) {
      let target = safePdfDict(acroForm.dict, 'DR')
      if (!target) {
        target = out.context.obj({})
        acroForm.dict.set(PDFName.of('DR'), target)
      }
      const copier = PDFObjectCopier.for(source.context, out.context)
      // The resources of a form are looked up by name, so two merged documents
      // can use the same name for different faces. The names that are already
      // there win and the missing ones are added one by one, so a face of the
      // second document does not disappear behind the category of the first.
      mergePdfFormResources(out.context, target, resources, copier)
      // A category the code does not know is copied as a whole.
      for (const [key, value] of resources.entries()) {
        if (target.get(key)) continue
        target.set(key, copier.copy(value))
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

  // Merged documents often use the same default resource names - `/Helv` for
  // different fonts, for example - so the first document would win and the
  // other fields would render with the wrong face when a viewer regenerates
  // their appearance. Give every field the default resources and the default
  // appearance of the document it came from; a field-level `/DR` takes
  // precedence over the form-wide one. The default appearance carries the font
  // size and colour as well as a resource name, so it must travel with the
  // field too: the single form-wide `/DA` belongs to the first source only.
  const sourceResourceRefs = new Map<number, PDFRef>()
  const sourceCopiers = new Map<number, PDFObjectCopier>()
  for (const [fieldKey, sourceIndex] of fieldSources) {
    const fieldRef = liveFields.get(fieldKey)
    const source = sources[sourceIndex]
    if (!fieldRef || !source) continue
    const field = out.context.lookup(fieldRef, PDFDict)
    if (!field) continue
    let copier = sourceCopiers.get(sourceIndex)
    if (!copier) {
      copier = PDFObjectCopier.for(source.context, out.context)
      sourceCopiers.set(sourceIndex, copier)
    }
    const sourceAcroForm = source.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
    const sourceAppearance = sourceAcroForm?.get(PDFName.of('DA'))
    if (sourceAppearance && !fieldHasDefaultAppearance(out, field)) {
      field.set(PDFName.of('DA'), copier.copy(sourceAppearance))
    }
    if (field.get(PDFName.of('DR'))) continue
    let resourceRef = sourceResourceRefs.get(sourceIndex)
    if (!resourceRef) {
      const resources = sourceAcroForm?.lookupMaybe(PDFName.of('DR'), PDFDict)
      if (!resources) continue
      resourceRef = out.context.register(copier.copy(resources))
      sourceResourceRefs.set(sourceIndex, resourceRef)
    }
    field.set(PDFName.of('DR'), resourceRef)
  }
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

/**
 * Merge the document information of an imported PDF into the metadata of an
 * export.
 *
 * The metadata of the export wins, so a title, an author or a set of keywords
 * the user chose is never overwritten by the source. A value the export leaves
 * empty keeps the value of the source, so an imported document does not lose
 * its identity on the way out.
 */
export function mergePdfMetadata(
  source?: PdfMetadata,
  exportInfo?: PdfMetadata,
): PdfMetadata {
  const merged: PdfMetadata = { ...source }
  if (!exportInfo) return merged
  if (exportInfo.title !== undefined) merged.title = exportInfo.title
  if (exportInfo.author !== undefined) merged.author = exportInfo.author
  if (exportInfo.subject !== undefined) merged.subject = exportInfo.subject
  if (exportInfo.keywords !== undefined) merged.keywords = exportInfo.keywords
  if (exportInfo.creator !== undefined) merged.creator = exportInfo.creator
  if (exportInfo.producer !== undefined) merged.producer = exportInfo.producer
  if (exportInfo.creationDate !== undefined) merged.creationDate = exportInfo.creationDate
  if (exportInfo.modificationDate !== undefined) merged.modificationDate = exportInfo.modificationDate
  return merged
}

/**
 * Write the XMP packet of a document into the catalog of a PDF.
 *
 * The packet is the modern place for the properties of a document; the
 * information dictionary keeps the classic ones.
 */
export function writePdfXmpMetadata(pdf: PDFDocument, packet: string): void {
  const stream = pdf.context.stream(new TextEncoder().encode(packet), {
    Type: 'Metadata',
    Subtype: 'XML',
  })
  pdf.catalog.set(PDFName.of('Metadata'), pdf.context.register(stream))
}

export async function savePdfDocument(doc: PDFDocument): Promise<Uint8Array> {
  if (doc.getPageCount() < 1) invalid('PDF must contain at least one page')
  // pdf-lib only regenerates appearances that are missing or marked dirty, so a
  // copied appearance stream and its source resources survive this save.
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
  const detachedLinks = detachPdfPageLinks(source, new Set(indices))
  const detachedActions = detachPdfPageActions(source, new Set(indices))
  const copier = PDFObjectCopier.for(source.context, out.context)
  const copied = await copyPdfPages(out, source, indices, copier)
  for (const [position, page] of copied.entries()) {
    const originalIndex = indices[position]
    const rotation = rotations?.[originalIndex]
    if (rotation !== undefined) page.setRotation(degrees(normalizeRotation(rotation)))
    out.addPage(page)
  }
  const pages = new Map<number, PDFPage>()
  indices.forEach((originalIndex, position) => pages.set(originalIndex, out.getPage(position)))
  const pageMap: PdfCopiedPageMap = { source, pages, copier }
  restorePdfPageLinks(out, [pageMap], detachedLinks)
  restorePdfPageActions(out, [pageMap], detachedActions)
  restoreCopiedAcroForm(out, [source], [pageMap])
  const outline = copyPdfOutlines(out, [pageMap])
  copyPdfDocumentStructures(out, [pageMap], outline)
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
  const baseIndices = Array.from({ length: baseCount }, (_, index) => index)
  const insertedIndices = Array.from({ length: insertedCount }, (_, index) => index)
  const detachedBase = detachPdfPageLinks(base, new Set(baseIndices))
  const detachedInserted = detachPdfPageLinks(inserted, new Set(insertedIndices))
  const detachedBaseActions = detachPdfPageActions(base, new Set(baseIndices))
  const detachedInsertedActions = detachPdfPageActions(inserted, new Set(insertedIndices))
  // Copy every base page in one pass so a field whose widgets span the insert
  // position keeps a single shared field dictionary instead of being split.
  const baseCopier = PDFObjectCopier.for(base.context, out.context)
  const insertedCopier = PDFObjectCopier.for(inserted.context, out.context)
  const basePages = await copyPdfPages(out, base, baseIndices, baseCopier)
  const added = await copyPdfPages(out, inserted, insertedIndices, insertedCopier)
  basePages.slice(0, atIndex).forEach(page => out.addPage(page))
  added.forEach(page => out.addPage(page))
  basePages.slice(atIndex).forEach(page => out.addPage(page))
  const baseMap: PdfCopiedPageMap = {
    source: base,
    pages: new Map(basePages.map((page, index) => [index, page])),
    copier: baseCopier,
  }
  const insertedMap: PdfCopiedPageMap = {
    source: inserted,
    pages: new Map(added.map((page, index) => [index, page])),
    copier: insertedCopier,
  }
  restorePdfPageLinks(out, [baseMap, insertedMap], [...detachedBase, ...detachedInserted])
  restorePdfPageActions(out, [baseMap, insertedMap],
    [...detachedBaseActions, ...detachedInsertedActions])
  restoreCopiedAcroForm(out, [base, inserted], [baseMap, insertedMap])
  const outline = copyPdfOutlines(out, [baseMap, insertedMap])
  copyPdfDocumentStructures(out, [baseMap, insertedMap], outline)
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
  const maps: PdfCopiedPageMap[] = []
  const detachedLinks: DetachedPdfLink[] = []
  const detachedActions: DetachedPdfPageAction[] = []
  for (const doc of docs) {
    const indices = Array.from({ length: doc.getPageCount() }, (_, index) => index)
    detachedLinks.push(...detachPdfPageLinks(doc, new Set(indices)))
    detachedActions.push(...detachPdfPageActions(doc, new Set(indices)))
    const copier = PDFObjectCopier.for(doc.context, out.context)
    const copied = await copyPdfPages(out, doc, indices, copier)
    copied.forEach(page => out.addPage(page))
    maps.push({
      source: doc,
      pages: new Map(copied.map((page, index) => [index, page])),
      copier,
    })
  }
  restorePdfPageLinks(out, maps, detachedLinks)
  restorePdfPageActions(out, maps, detachedActions)
  restoreCopiedAcroForm(out, docs, maps)
  const outline = copyPdfOutlines(out, maps)
  copyPdfDocumentStructures(out, maps, outline)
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
