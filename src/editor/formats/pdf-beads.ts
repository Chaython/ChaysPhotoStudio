/**
 * The article beads of the pages of a PDF.
 *
 * A document of PDF 1.3 to PDF 1.6 keeps its articles in its pages: every page
 * lists the beads of the articles it shows under `/B`, and every bead points at
 * the bead that follows it and at the bead that came before. The chain of the
 * beads runs through the whole document, so an article can continue on the next
 * page.
 *
 * PDF 2.0 moved the articles into the catalog under `/Threads`. Both forms are
 * copied, so a reader finds the reading order of the source either way.
 *
 * A bead whose page is not in the output is left out, and the chain is closed
 * around the beads that stayed. The place of a bead is moved with the page when
 * the output shows the page of the source at another size.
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
  type PDFPage,
} from 'pdf-lib'

/** The largest number of beads that are copied from one document. */
const MAX_BEADS = 4096

/** A page of the output that a bead can point at. */
export interface PdfBeadPage {
  /** The page of the output. */
  page: PDFPage
  /**
   * The matrix that maps the user space of the source page onto the page of the
   * output. A page that was copied unchanged has no matrix.
   */
  matrix?: readonly number[] | null
}

/** Read a dictionary of an untrusted document without failing on a wrong type. */
function safeDict(source: PDFDocument, value: PDFObject | undefined): PDFDict | null {
  if (!value) return null
  try {
    return source.context.lookupMaybe(value, PDFDict) ?? null
  } catch {
    return null
  }
}

/** Read an array of an untrusted document without failing on a wrong type. */
function safeArray(source: PDFDocument, value: PDFObject | undefined): PDFArray | null {
  if (!value) return null
  try {
    return source.context.lookupMaybe(value, PDFArray) ?? null
  } catch {
    return null
  }
}

/**
 * Copy the article beads of the pages of a source into an output.
 *
 * The beads of a page are listed in the page itself, so the beads of a page
 * that was not copied are left out. The chain of the beads is closed around the
 * beads that stayed, and the thread of a bead points at the copied thread when
 * the document has threads as well.
 */
export function copyPdfBeads(
  out: PDFDocument,
  source: PDFDocument,
  pages: ReadonlyMap<number, PdfBeadPage>,
  threads: ReadonlyMap<PDFDict, PDFRef> = new Map(),
): number {
  const pageNumbers = new Map<string, number>()
  const pageObjects = new Map<PDFDict, number>()
  source.getPages().forEach((page, index) => {
    pageNumbers.set(page.ref.toString(), index + 1)
    pageObjects.set(page.node, index + 1)
  })
  // The beads of every page of the source, with the page they belong to.
  const beads: Array<{ bead: PDFDict; page: number }> = []
  const seen = new Set<PDFDict>()
  for (const [index, page] of source.getPages().entries()) {
    const list = safeArray(source, page.node.get(PDFName.of('B')))
    if (!list) continue
    for (let entry = 0; entry < list.size() && beads.length < MAX_BEADS; entry++) {
      const bead = safeDict(source, list.get(entry))
      if (!bead || seen.has(bead)) continue
      seen.add(bead)
      // The bead points at the page it was shown on. A page that is not in the
      // output has no bead, because the bead would point nowhere.
      const number = beadPageNumber(source, bead, pageNumbers, pageObjects) ?? index + 1
      if (!pages.has(number)) continue
      beads.push({ bead, page: number })
    }
  }
  if (!beads.length) return 0
  // The beads are written first, so the chain of the beads can point at them.
  const copies = new Map<PDFDict, PDFRef>()
  for (const entry of beads) {
    copies.set(entry.bead, out.context.register(out.context.obj({})))
  }
  const byPage = new Map<number, PDFRef[]>()
  for (const entry of beads) {
    const ref = copies.get(entry.bead)
    const target = pages.get(entry.page)
    if (!ref || !target) continue
    const dict = out.context.lookup(ref)
    if (!(dict instanceof PDFDict)) continue
    dict.set(PDFName.of('P'), target.page.ref)
    const rect = beadRect(source, entry.bead, target)
    if (rect) dict.set(PDFName.of('R'), out.context.obj(rect))
    // The chain of the beads: the bead that follows and the bead that came
    // before. A bead that was not copied breaks the chain.
    const next = beadRef(copies, beadDict(source, entry.bead.get(PDFName.of('N'))))
    const previous = beadRef(copies, beadDict(source, entry.bead.get(PDFName.of('V'))))
    dict.set(PDFName.of('N'), next ?? PDFNull)
    dict.set(PDFName.of('V'), previous ?? PDFNull)
    // The thread of the bead, when the document has threads as well.
    const thread = beadDict(source, entry.bead.get(PDFName.of('T')))
    const threadRef = thread ? threads.get(thread) : undefined
    if (threadRef) dict.set(PDFName.of('T'), threadRef)
    // The rest of the bead is kept as it is.
    for (const [key, value] of entry.bead.entries()) {
      const name = key.toString()
      if (name === '/N' || name === '/V' || name === '/P' || name === '/R' || name === '/T') {
        continue
      }
      const copied = copyBeadValue(out, source, value)
      if (copied) dict.set(key, copied)
    }
    const list = byPage.get(entry.page) ?? []
    list.push(ref)
    byPage.set(entry.page, list)
  }
  // The beads of a page are listed in the page itself.
  for (const [number, list] of byPage) {
    const target = pages.get(number)
    if (!target || !list.length) continue
    target.page.node.set(PDFName.of('B'), out.context.obj(list))
  }
  return beads.length
}

/** The number of the page of the source that a bead points at. */
function beadPageNumber(
  source: PDFDocument,
  bead: PDFDict,
  pageNumbers: ReadonlyMap<string, number>,
  pageObjects: ReadonlyMap<PDFDict, number>,
): number | null {
  const raw = bead.get(PDFName.of('P'))
  if (!raw) return null
  if (raw instanceof PDFRef) return pageNumbers.get(raw.toString()) ?? null
  if (raw instanceof PDFDict) return pageObjects.get(raw) ?? null
  return null
}

/** The dictionary of a value, whether it is given directly or by a reference. */
function beadDict(source: PDFDocument, value: PDFObject | undefined): PDFDict | null {
  if (!value) return null
  return safeDict(source, value)
}

/** The copy of a bead of the source, when the bead was copied. */
function beadRef(copies: ReadonlyMap<PDFDict, PDFRef>, bead: PDFDict | null): PDFRef | undefined {
  return bead ? copies.get(bead) : undefined
}

/**
 * The place of a bead on its page.
 *
 * The rectangle is given in the user space of the page of the source, so it is
 * moved with the page when the page of the output shows the page of the source
 * at another size.
 */
function beadRect(
  source: PDFDocument,
  bead: PDFDict,
  page: PdfBeadPage,
): number[] | null {
  const rect = safeArray(source, bead.get(PDFName.of('R')))
  if (!rect || rect.size() < 4) return null
  const values = [0, 1, 2, 3].map(index => rect.lookupMaybe(index, PDFNumber)?.asNumber())
  if (values.some(value => value === undefined || !Number.isFinite(value))) return null
  const corners = values as number[]
  if (!page.matrix) return corners
  return mapBeadRect(page.matrix, corners)
}

/**
 * The rectangle of a source page in the points of the output page.
 *
 * The four corners of the rectangle are mapped with the matrix of the page, so
 * a rotated or scaled page keeps the place of its beads.
 */
function mapBeadRect(matrix: readonly number[], rect: readonly number[]): number[] | null {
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
 * Copy a value of a bead.
 *
 * A bead holds nothing but text and numbers, so only simple values are copied.
 * A dictionary that points at a page or at another bead is left out, because
 * copying it would bring the pages of the source into the output.
 */
function copyBeadValue(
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
      const copied = copyBeadValue(out, source, entry, depth + 1)
      if (copied) list.push(copied)
    }
    return list.length ? out.context.obj(list) : null
  }
  if (value instanceof PDFDict) {
    if (!isPlainBeadValue(source, value, depth)) return null
    const dest = out.context.obj({})
    for (const [key, entry] of value.entries()) {
      const copied = copyBeadValue(out, source, entry, depth + 1)
      if (copied) dest.set(key, copied)
    }
    return dest
  }
  if (value instanceof PDFRef) {
    const resolved = source.context.lookup(value)
    if (!resolved || resolved instanceof PDFStream) return null
    if (!isPlainBeadValue(source, resolved, depth + 1)) return null
    return copyBeadValue(out, source, resolved, depth + 1)
  }
  return null
}

/**
 * True when a value holds nothing but text, names and numbers.
 *
 * The pages of the source and the beads of a document are not simple: they
 * point at other objects, and copying them would bring the source into the
 * output.
 */
function isPlainBeadValue(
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
      const resolved = resolveBeadValue(source, entry)
      if (!resolved || !isPlainBeadValue(source, resolved, depth + 1)) return false
    }
    return true
  }
  if (value instanceof PDFDict) {
    const type = value.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText()
    if (type === 'Page' || type === 'Pages' || type === 'Bead' || type === 'Thread') return false
    for (const [, entry] of value.entries()) {
      const resolved = resolveBeadValue(source, entry)
      if (!resolved || !isPlainBeadValue(source, resolved, depth + 1)) return false
    }
    return true
  }
  return false
}

/** The value a reference names, or the value itself. */
function resolveBeadValue(source: PDFDocument, value: PDFObject): PDFObject | null {
  try {
    return source.context.lookup(value) ?? null
  } catch {
    return null
  }
}
