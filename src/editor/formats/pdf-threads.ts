/**
 * The article threads of a PDF.
 *
 * A thread is an article that runs through a document: a magazine spreads its
 * text over columns and pages, and the beads of a thread say which part of
 * which page belongs to the article. The threads live in the catalog under
 * `/Threads`, and the beads of a thread form a ring: the next bead of the last
 * bead is the first bead again.
 *
 * The threads of the source are copied into the output, so a reader that shows
 * the reading order of a document finds the same articles. The page of a bead
 * is remapped to the page of the output, and the place of the bead is moved
 * with it. A bead whose page was not copied is left out, and the ring is closed
 * again around the beads that stayed.
 */
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFObjectCopier,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'

/** The largest number of threads that are copied from one document. */
const MAX_THREADS = 64
/** The largest number of beads that are copied from one document. */
const MAX_BEADS = 4096

/** A page of the output that a bead of a thread can point at. */
export interface PdfThreadPage {
  /** The page of the output. */
  page: PDFPage
  /**
   * The matrix that maps the user space of the source page onto the page of
   * the output. A page that was copied unchanged has no matrix.
   */
  matrix?: readonly number[] | null
}

/** The threads of a source that were copied into the output. */
export interface PdfThreadCopy {
  /** The copied threads, as the references of the output. */
  refs: PDFRef[]
  /** The number of copied beads. */
  beads: number
  /** The copied threads, by the thread of the source. */
  bySource: Map<PDFDict, PDFRef>
}

/** The state of a copy of the threads of a document. */
interface ThreadCopyState {
  source: PDFDocument
  /** The number of the page of the source, by the reference of the page. */
  pageNumbers: Map<string, number>
  /** The number of the page of the source, by the page itself. */
  pageObjects: Map<PDFDict, number>
  /** The number of copied beads. */
  beads: number
}

/** Read an entry of a dictionary without failing when it has another type. */
function safeDict(dict: PDFDict, key: string): PDFDict | null {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFDict) ?? null
  } catch {
    return null
  }
}

/** Read an array of a dictionary without failing when it has another type. */
function safeArray(dict: PDFDict, key: string): PDFArray | null {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFArray) ?? null
  } catch {
    return null
  }
}

/** Read the name of a dictionary without failing when it has another type. */
function safeName(dict: PDFDict, key: string): string | null {
  try {
    const name = dict.lookupMaybe(PDFName.of(key), PDFName)
    return name ? name.decodeText() : null
  } catch {
    return null
  }
}

/**
 * Copy the article threads of a document into another document.
 *
 * The threads of the source are read from the catalog. A thread without a bead
 * is left out, because a reader has nothing to show without one.
 */
export function copyPdfThreads(
  out: PDFDocument,
  source: PDFDocument,
  pages: ReadonlyMap<number, PdfThreadPage>,
): PdfThreadCopy {
  const threads = safeArray(source.catalog, 'Threads')
  if (!threads) return { refs: [], beads: 0, bySource: new Map() }
  const state: ThreadCopyState = {
    source,
    pageNumbers: new Map(),
    pageObjects: new Map(),
    beads: 0,
  }
  for (const [index, page] of source.getPages().entries()) {
    state.pageNumbers.set(page.ref.toString(), index + 1)
    state.pageObjects.set(page.node, index + 1)
  }
  const refs: PDFRef[] = []
  const bySource = new Map<PDFDict, PDFRef>()
  for (let index = 0; index < threads.size() && refs.length < MAX_THREADS; index++) {
    const thread = resolveDict(source, threads.get(index))
    if (!thread) continue
    const ref = copyThread(out, source, thread, pages, state)
    if (!ref) continue
    refs.push(ref)
    bySource.set(thread, ref)
  }
  return { refs, beads: state.beads, bySource }
}

/**
 * Write the threads of a document into the catalog of an output.
 *
 * The threads of every source of a merged document are written into the same
 * list, so the output shows the articles of all of them.
 */
export function writePdfThreads(out: PDFDocument, refs: readonly PDFRef[]): number {
  if (!refs.length) return 0
  const existing = safeArray(out.catalog, 'Threads')
  const list: PDFObject[] = existing ? existing.asArray().slice() : []
  for (const ref of refs) list.push(ref)
  out.catalog.set(PDFName.of('Threads'), out.context.obj(list))
  // The threads are a feature of PDF 2.0, so the document says so: the header
  // of a written file names version 1.7, and the catalog names the version of
  // the document itself.
  out.catalog.set(PDFName.of('Version'), PDFString.of('2.0'))
  return refs.length
}

/**
 * Copy one thread of the source.
 *
 * The beads of the thread form a ring. The beads whose page is not in the
 * output are left out, and the ring is closed around the beads that stayed.
 */
function copyThread(
  out: PDFDocument,
  source: PDFDocument,
  thread: PDFDict,
  pages: ReadonlyMap<number, PdfThreadPage>,
  state: ThreadCopyState,
): PDFRef | null {
  const ring = threadBeads(source, thread)
  const kept: Array<{ bead: PDFDict; page: PdfThreadPage }> = []
  for (const bead of ring) {
    if (state.beads >= MAX_BEADS) break
    const page = beadPage(source, bead, state, pages)
    if (!page) continue
    kept.push({ bead, page })
  }
  if (!kept.length) return null
  const dest = out.context.obj({})
  const ref = out.context.register(dest)
  // The information of the thread: its title, its author and its dates.
  const info = safeDict(thread, 'I')
  if (info) dest.set(PDFName.of('I'), out.context.register(copyThreadInfo(out, source, info)))
  // The metadata of the thread is a stream of its own.
  const metadata = thread.get(PDFName.of('Metadata'))
  if (metadata) {
    const copier = PDFObjectCopier.for(source.context, out.context)
    const copied = copier.copy(metadata)
    // A stream that is written into the dictionary directly needs a reference
    // of its own, because a stream cannot live inside another object.
    dest.set(PDFName.of('Metadata'),
      copied instanceof PDFStream ? out.context.register(copied) : copied)
  }
  // The rest of the thread dictionary is kept as it is.
  for (const [key, value] of thread.entries()) {
    const name = key.toString()
    if (name === '/F' || name === '/I' || name === '/Metadata') continue
    const copied = copyThreadValue(out, source, value)
    if (copied) dest.set(key, copied)
  }
  // The beads of the thread are copied one by one, and the ring is closed
  // around the beads that stayed.
  const copies = new Map<PDFDict, PDFRef>()
  for (const { bead } of kept) {
    copies.set(bead, out.context.register(out.context.obj({})))
  }
  kept.forEach((entry, index) => {
    const bead = copies.get(entry.bead)
    if (!bead) return
    const beadDict = out.context.lookup(bead)
    if (!(beadDict instanceof PDFDict)) return
    beadDict.set(PDFName.of('T'), ref)
    beadDict.set(PDFName.of('P'), entry.page.page.ref)
    const rect = beadRect(entry.bead, entry.page)
    if (rect) beadDict.set(PDFName.of('R'), out.context.obj(rect))
    const next = copies.get(kept[(index + 1) % kept.length].bead)
    const previous = copies.get(kept[(index - 1 + kept.length) % kept.length].bead)
    if (next) beadDict.set(PDFName.of('N'), next)
    if (previous) beadDict.set(PDFName.of('V'), previous)
    for (const [key, value] of entry.bead.entries()) {
      const name = key.toString()
      if (name === '/T' || name === '/N' || name === '/V' || name === '/P' || name === '/R') {
        continue
      }
      const copied = copyThreadValue(out, source, value)
      if (copied) beadDict.set(key, copied)
    }
  })
  const first = copies.get(kept[0].bead)
  if (first) dest.set(PDFName.of('F'), first)
  state.beads += kept.length
  return ref
}

/**
 * The beads of a thread in the order of the thread.
 *
 * The chain of the beads is followed from the first bead of the thread. A
 * chain that does not end is bounded, so a broken document cannot make the
 * export loop.
 */
function threadBeads(source: PDFDocument, thread: PDFDict): PDFDict[] {
  const beads: PDFDict[] = []
  const seen = new Set<PDFDict>()
  let current = safeDict(thread, 'F')
  while (current && beads.length < MAX_BEADS) {
    if (seen.has(current)) break
    seen.add(current)
    beads.push(current)
    current = safeDict(current, 'N')
  }
  return beads
}

/**
 * The page of the output that a bead belongs to.
 *
 * The bead points at the page of the source it was shown on. A page that is
 * not in the output has no bead, because the bead would point nowhere.
 */
function beadPage(
  source: PDFDocument,
  bead: PDFDict,
  state: ThreadCopyState,
  pages: ReadonlyMap<number, PdfThreadPage>,
): PdfThreadPage | null {
  const raw = bead.get(PDFName.of('P'))
  if (!raw) return null
  // The page is named by a reference, but a broken document may name it
  // directly.
  const number = raw instanceof PDFRef
    ? state.pageNumbers.get(raw.toString())
    : raw instanceof PDFDict
      ? state.pageObjects.get(raw)
      : undefined
  if (number === undefined) return null
  return pages.get(number) ?? null
}

/**
 * The place of a bead on its page.
 *
 * The rectangle is given in the user space of the page of the source, so it is
 * moved with the page when the page of the output shows the page of the source
 * at another size.
 */
function beadRect(bead: PDFDict, page: PdfThreadPage): number[] | null {
  const rect = safeArray(bead, 'R')
  if (!rect || rect.size() < 4) return null
  const values = [0, 1, 2, 3].map(index => rect.lookupMaybe(index, PDFNumber)?.asNumber())
  if (values.some(value => value === undefined || !Number.isFinite(value))) return null
  const corners = values as number[]
  if (!page.matrix) return corners
  return mapPdfRect(page.matrix, corners)
}

/**
 * The rectangle of a source page in the points of the output page.
 *
 * The four corners of the rectangle are mapped with the matrix of the page,
 * so a rotated or scaled page keeps the place of its beads.
 */
function mapPdfRect(matrix: readonly number[], rect: readonly number[]): number[] | null {
  if (rect.length < 4 || matrix.length < 6) return null
  const [a, b, c, d, e, f] = matrix
  const xs: number[] = []
  const ys: number[] = []
  for (const [x, y] of [
    [rect[0], rect[1]], [rect[2], rect[1]], [rect[0], rect[3]], [rect[2], rect[3]],
  ] as Array<[number, number]>) {
    xs.push(a * x + c * y + e)
    ys.push(b * x + d * y + f)
  }
  if (xs.some(value => !Number.isFinite(value)) || ys.some(value => !Number.isFinite(value))) {
    return null
  }
  return [
    Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys),
  ]
}

/**
 * Copy the information of a thread.
 *
 * The information of a thread has the shape of the information of a document:
 * a title, an author, a subject and dates. Only simple values are copied, so
 * the information cannot drag the pages of the source into the output.
 */
function copyThreadInfo(
  out: PDFDocument,
  source: PDFDocument,
  info: PDFDict,
): PDFDict {
  const dest = out.context.obj({})
  for (const [key, value] of info.entries()) {
    const copied = copyThreadValue(out, source, value)
    if (copied) dest.set(key, copied)
  }
  return dest
}

/**
 * Copy a value of a thread.
 *
 * A thread holds nothing but text and numbers, so only simple values are
 * copied. A dictionary that points at a page or at another bead of the thread
 * is left out, because copying it would bring the pages of the source into the
 * output.
 */
function copyThreadValue(
  out: PDFDocument,
  source: PDFDocument,
  value: PDFObject,
  depth = 0,
): PDFObject | null {
  if (depth > 8) return null
  if (value instanceof PDFString || value instanceof PDFHexString || value instanceof PDFName ||
      value instanceof PDFNumber || value instanceof PDFBool || value === PDFNull) {
    return value.clone()
  }
  if (value instanceof PDFArray) {
    const list: PDFObject[] = []
    for (const entry of value.asArray()) {
      const copied = copyThreadValue(out, source, entry, depth + 1)
      if (copied) list.push(copied)
    }
    return list.length ? out.context.obj(list) : null
  }
  if (value instanceof PDFDict) {
    if (!isPlainThreadValue(source, value, depth)) return null
    const dest = out.context.obj({})
    for (const [key, entry] of value.entries()) {
      const copied = copyThreadValue(out, source, entry, depth + 1)
      if (copied) dest.set(key, copied)
    }
    return dest
  }
  if (value instanceof PDFRef) {
    const resolved = source.context.lookup(value)
    if (!resolved) return null
    if (resolved instanceof PDFStream) return null
    if (!isPlainThreadValue(source, resolved, depth + 1)) return null
    return copyThreadValue(out, source, resolved, depth + 1)
  }
  return null
}

/**
 * True when a value holds nothing but text, names and numbers.
 *
 * The pages of the source and the beads of a thread are not simple: they point
 * at other objects, and copying them would bring the source into the output.
 */
function isPlainThreadValue(
  source: PDFDocument,
  value: PDFObject,
  depth: number,
): boolean {
  if (depth > 8) return false
  if (value instanceof PDFString || value instanceof PDFHexString || value instanceof PDFName ||
      value instanceof PDFNumber || value instanceof PDFBool || value === PDFNull) {
    return true
  }
  if (value instanceof PDFArray) {
    for (const entry of value.asArray()) {
      const resolved = resolveValue(source, entry)
      if (!resolved || !isPlainThreadValue(source, resolved, depth + 1)) return false
    }
    return true
  }
  if (value instanceof PDFDict) {
    const type = safeName(value, 'Type')
    if (type === 'Page' || type === 'Pages' || type === 'Bead' || type === 'Thread') return false
    for (const [, entry] of value.entries()) {
      const resolved = resolveValue(source, entry)
      if (!resolved || !isPlainThreadValue(source, resolved, depth + 1)) return false
    }
    return true
  }
  return false
}

/** The object a value names, whether it is given directly or by a reference. */
function resolveValue(source: PDFDocument, value: PDFObject): PDFObject | null {
  try {
    if (value instanceof PDFRef) return source.context.lookup(value) ?? null
    return value
  } catch {
    return null
  }
}

/** The dictionary a value names, whether it is given directly or by a reference. */
function resolveDict(source: PDFDocument, value: PDFObject): PDFDict | null {
  const resolved = resolveValue(source, value)
  return resolved instanceof PDFDict ? resolved : null
}
