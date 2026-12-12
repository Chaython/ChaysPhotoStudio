/**
 * Original content, appearances and attachments of an imported PDF.
 *
 * A stamp, a note or a markup annotation often carries a custom appearance: a
 * company logo, a scanned signature or a hand-drawn mark. The editor keeps the
 * original PDF bytes in memory after an import, so the appearance stream of an
 * annotation can be copied into the exported PDF instead of replacing it with
 * a generated placeholder.
 *
 * The same bytes hold the files of the document: the embedded files of the
 * attachment panel and the file of a paperclip annotation. Both are copied
 * into the export, so an imported document keeps its attachments.
 *
 * The bytes also hold the content of the pages. An untouched imported page is
 * written from that content instead of from its rendered image, so the text,
 * the vectors and the images of the page stay real PDF objects that can be
 * selected, searched, copied and edited.
 *
 * The annotation is found again by its page, its subtype and its rectangle,
 * all of which the import keeps in the layer metadata.
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObjectCopier,
  PDFPageLeaf,
  PDFPageTree,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'
import {
  keywordsOf, loadPdfDocument, mergePdfFormResources, pdfDestinationArray,
  type PdfMetadata,
} from './pdf-pages'
import {
  copyPdfStructureTree, pdfStructureParents, writePdfStructureTree,
} from './pdf-structure'
import {
  copyPdfThreads, writePdfThreads, type PdfThreadPage,
} from './pdf-threads'
import { copyPdfBeads, type PdfBeadPage } from './pdf-beads'
import { copyPdfPlainValue, resolvePdfValue } from './pdf-plain-values'
import { raisePdfVersion } from './pdf-version'
import { isCanonicalPdfAnnotationId, normalizePdfAnnotationId } from './pdf-annotation-identity'
import { copyPdfPortfolio } from './pdf-portfolio'
import { pdfCalculationOrder } from './pdf-form-order'
import { safePdfLinkUrl } from './pdf-native'
import {
  PDF_ANNOTATION_SOURCE_ENTRIES, PDF_ANNOTATION_SOURCE_LOOK_ENTRIES,
  pdfAnnotationFlags,
} from './pdf-annotation-entries'

/**
 * The details of an annotation of the source that an annotation of the export
 * stands for.
 */
export interface PdfSourceAnnotationDetails {
  /** The entries of the source that the export keeps. */
  entries: Array<[PDFName, PDFObject]>
  /**
   * The entries that describe how the source looks.
   *
   * The border, the opacity and the interior colour belong to the mark of the
   * annotation, so they are only copied while the mark is unchanged.
   */
  look: Array<[PDFName, PDFObject]>
  /** The flags of the source, or null when the source has none. */
  flags: number | null
  /** The appearance state of the source, when its appearance holds states. */
  appearanceState: string | null
  /**
   * The reference of the annotation of the source this annotation answers.
   *
   * A reply points at the annotation it answers. The pointer of the source
   * names an annotation of the source, so the export points at the annotation
   * it really wrote.
   */
  reply: string | null
}

/**
 * The pop-up window of an annotation of the source.
 */
export interface PdfSourcePopup {
  /** The copied dictionary of the window. */
  dict: PDFDict
  /** The reference of the window in the output document. */
  ref: PDFRef
}

/**
 * The faces of an annotation of the source.
 */
export interface PdfSourceAppearances {
  /** The face the reader shows. */
  normal: PDFRef | null
  /** The face the reader shows while the annotation is pressed. */
  down: PDFRef | null
  /** The face the reader shows while the pointer is over the annotation. */
  rollover: PDFRef | null
}

/** The color spaces a group may name without a resource of the page. */
const DEVICE_COLOR_SPACES = new Set(['DeviceGray', 'DeviceRGB', 'DeviceCMYK'])

/** Normalize a rectangle so the same annotation is found again. */
function annotationRectKey(rect: readonly number[]): string {
  if (rect.length !== 4) return ''
  const values = rect.slice(0, 4).map(value => Math.round(Number(value) * 1000) / 1000)
  if (values.some(value => !Number.isFinite(value))) return ''
  const [x0, y0, x1, y1] = values
  return [
    Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1),
  ].map(value => String(value)).join(',')
}

/** The key of an annotation: its page, its subtype and its rectangle. */
function annotationKey(pageNumber: number, subtype: string, rect: readonly number[]): string {
  const rectKey = annotationRectKey(rect)
  if (!rectKey) return ''
  return `${pageNumber}|${subtype}|${rectKey}`
}

/** The `/F` flags of an annotation, or zero when it has none. */
function annotationFlags(annotation: PDFDict): number {
  const value = annotation.lookupMaybe(PDFName.of('F'), PDFNumber)?.asNumber()
  return Number.isInteger(value) && (value ?? 0) > 0 ? value ?? 0 : 0
}

/** Annotation subtypes that PDF.js implements with a concrete class. */
const PDF_JS_CONCRETE_ANNOTATION_SUBTYPES = new Set([
  'Link', 'Text', 'Widget', 'Popup', 'FreeText', 'Line', 'Square', 'Circle',
  'PolyLine', 'Polygon', 'Caret', 'Ink', 'Highlight', 'Underline', 'Squiggly',
  'StrikeOut', 'Stamp', 'FileAttachment', 'RichMedia', 'Screen', 'Sound',
])

/** Text markup annotations whose PDF.js display state needs valid quad points. */
const PDF_JS_QUAD_POINT_ANNOTATION_SUBTYPES = new Set([
  'Highlight', 'Underline', 'StrikeOut', 'Squiggly',
])

/** True when the quad points of a text-markup annotation are usable by PDF.js. */
function hasPdfJsQuadPoints(annotation: PDFDict): boolean {
  const points = annotation.lookupMaybe(PDFName.of('QuadPoints'), PDFArray)
  if (!points || points.size() === 0 || points.size() % 8 !== 0) return false
  // PDF.js accepts only an array of PDF numbers. A numeric-looking string or
  // name is not a valid quad-point value and must not enter the display list.
  return points.asArray().every(value =>
    value instanceof PDFNumber && Number.isFinite(value.asNumber()))
}

/**
 * The flags PDF.js uses for an annotation.
 *
 * PDF.js clears the invisible flag (`/F 1`) for every concrete annotation
 * class. An unknown subtype keeps it and is therefore absent from the display
 * list. A popup may inherit the flags of its parent when its own flags keep it
 * out of the display list.
 */
function pdfJsAnnotationFlags(annotation: PDFDict, source: PDFDocument): number {
  const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? ''
  let flags = annotationFlags(annotation)
  if (PDF_JS_CONCRETE_ANNOTATION_SUBTYPES.has(subtype)) flags &= ~1
  const initiallyVisible = (flags & 1) === 0 && (flags & 32) === 0
  if (subtype !== 'Popup' || initiallyVisible) return flags

  const parentValue = annotation.get(PDFName.of('Parent'))
  const parent = parentValue ? resolvePdfValue(source, parentValue) : null
  if (!(parent instanceof PDFDict)) return flags

  // PDF.js follows a reply group's `/IRT` entry before it decides whether a
  // popup may inherit the parent's flags. A group without a valid reply target
  // leaves the popup outside the display list.
  const replyType = parent.lookupMaybe(PDFName.of('RT'), PDFName)?.decodeText()
  let flagParent = parent
  if (replyType === 'Group') {
    const replyValue = parent.get(PDFName.of('IRT'))
    const reply = replyValue ? resolvePdfValue(source, replyValue) : null
    if (!(reply instanceof PDFDict)) return flags
    flagParent = reply
  }

  const parentFlags = annotationFlags(flagParent)
  // PDF.js uses the raw parent flags for this decision. An absent `/F` is
  // treated like zero and therefore restores the popup to the display list.
  if ((parentFlags & 1) !== 0 || (parentFlags & 32) !== 0) return flags
  return parentFlags
}

/**
 * True when PDF.js includes an annotation in its display annotation list.
 *
 * PDF.js omits an unknown subtype with the invisible flag (`/F 1`), an
 * annotation hidden from the viewer (`/F 32`) and malformed text markup
 * without usable quad points. A hidden annotation (`/F 2`) remains in the
 * display list, so it still takes part in the local geometry ordinal even
 * though it is not painted. Widgets are the one exception to the no-view
 * rule: PDF.js keeps them in its display annotation list. The fallback
 * ordinal must use this exact universe.
 */
function isPdfJsDisplayAnnotation(annotation: PDFDict, source: PDFDocument): boolean {
  const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? ''
  if (PDF_JS_QUAD_POINT_ANNOTATION_SUBTYPES.has(subtype) && !hasPdfJsQuadPoints(annotation)) {
    return false
  }
  const flags = pdfJsAnnotationFlags(annotation, source)
  if ((flags & 1) !== 0) return false
  return subtype === 'Widget' || (flags & 32) === 0
}

/** True when PDF.js includes an annotation in the display list and paints it. */
function isPdfJsPaintedAnnotation(annotation: PDFDict, source: PDFDocument): boolean {
  if (!isPdfJsDisplayAnnotation(annotation, source)) return false
  return (pdfJsAnnotationFlags(annotation, source) & 2) === 0
}

/** The annotations of the source document, found by page, subtype and rectangle. */
/**
 * An annotation of the source document that the import recovered.
 *
 * The subtype and the rectangle are the ones of the source document, so the
 * annotation can be found again in the retained bytes.
 */
export interface RecoveredPdfAnnotation {
  /** True when the layer stands for a form control rather than an annotation. */
  form: boolean
  /** The subtype of the annotation, for example `Link` or `Text`. */
  subtype: string
  /** The rectangle of the annotation in the points of the source document. */
  rect: readonly number[]
  /** Stable identity of the source annotation, when the import retained one. */
  sourceId?: string
  /** Stable display ordinal within the annotation's subtype/rectangle tuple. */
  ordinal?: number
  /**
   * Fully qualified name of the source field of a form control.
   *
   * A legacy import may not retain the identity or the rectangle of a widget.
   * Its field name is the last piece of evidence that binds the control to the
   * source, so the export can still account for it.
   */
  fieldName?: string
  /** True when this entry is a durable deletion record. */
  tombstone?: boolean
  /** Identity strength of a deletion record. */
  identityState?: 'exact' | 'legacy-geometry' | 'missing' | 'malformed'
}

/** Read an entry of a dictionary without failing when it has another type. */
function safeDictDict(dict: PDFDict, key: string): PDFDict | undefined {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFDict)
  } catch {
    return undefined
  }
}

/** Read an entry of a dictionary without failing when it has another type. */
function safeDictArray(dict: PDFDict, key: string): PDFArray | undefined {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFArray)
  } catch {
    return undefined
  }
}

/** True when a matrix leaves everything where it is. */
function isIdentityMatrix(matrix: PDFArray): boolean {
  const values = [0, 1, 2, 3, 4, 5].map(index =>
    matrix.lookupMaybe(index, PDFNumber)?.asNumber())
  return values[0] === 1 && values[1] === 0 && values[2] === 0 &&
    values[3] === 1 && values[4] === 0 && values[5] === 0
}

/**
 * The appearance of an annotation that is painted on the page.
 *
 * The appearance stream is copied from the source document, and the matrix
 * puts its box onto the place of the annotation.
 */
export interface StaticPdfAppearance {
  /** The copied appearance stream of the source annotation. */
  appearance: PDFRef
  /** The matrix that puts the box of the appearance onto the page. */
  matrix: number[]
}

/**
 * An annotation of the source that is written back into the export.
 *
 * A multimedia annotation, a redaction or a printer mark has no editable form
 * in the editor, but the annotation itself can be kept: its dictionary, its
 * appearance, its dates and the media it points at travel into the export.
 */
export interface PdfCarriedAnnotation {
  /** The copied dictionary of the annotation. */
  dict: PDFDict
  /** The reference of the annotation in the output document. */
  ref: PDFRef
  /** The rectangle of the annotation in the points of the exported page. */
  rect: number[]
  /**
   * The reference of the annotation in the source document.
   *
   * The structure tree of the source names the annotation by this reference,
   * so the export can point at the annotation it really wrote.
   */
  sourceRef: string | null
  /**
   * The number the annotation uses to name its place in the structure.
   *
   * The number is the one of the source; the export gives the annotation a
   * number of its own when the structure tree of the source is copied.
   */
  structParent?: number
}

/**
 * True when an annotation is written back into the export as an annotation.
 *
 * A link paints nothing and a pop-up belongs to a note, so neither is carried
 * over. A widget belongs to a form field, so it keeps the way the editor
 * writes fields. Every other annotation that the import could not recover
 * stays an annotation of the exported page.
 */
function isCarriedAnnotation(annotation: PDFDict): boolean {
  const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
  if (!subtype) return false
  return subtype !== 'Link' && subtype !== 'Popup' && subtype !== 'Widget'
}

/**
 * The number an annotation uses to name its place in the structure.
 *
 * An annotation that belongs to an element of the structure names the entry of
 * the parent tree that holds the element. The number of the source is only
 * meaningful in the source, so the export gives the annotation a number of its
 * own.
 */
function annotationStructParent(annotation: PDFDict): number | undefined {
  const value = annotation.lookupMaybe(PDFName.of('StructParent'), PDFNumber)
  if (!value) return undefined
  const number = value.asNumber()
  if (!Number.isSafeInteger(number) || number < 0) return undefined
  return number
}

/** The dictionary a value names, whether it is given directly or by a reference. */
function resolvePdfDict(source: PDFDocument, value: PDFObject): PDFDict | null {
  try {
    const resolved = source.context.lookupMaybe(value, PDFDict)
    return resolved ?? null
  } catch {
    return null
  }
}

/** True when a dictionary is an action rather than a dictionary of events. */
function isPdfAction(source: PDFDocument, dict: PDFDict): boolean {
  return pdfActionType(source, dict) !== null
}

/** The kind of an action, when the dictionary is one. */
function pdfActionType(source: PDFDocument, dict: PDFDict): string | null {
  try {
    const type = source.context.lookupMaybe(dict.get(PDFName.of('S')), PDFName)
    return type ? type.decodeText() : null
  } catch {
    return null
  }
}

/** The area a source page shows, in the points of the source document. */
interface SourcePageBox {
  x0: number
  y0: number
  x1: number
  y1: number
  /** Rotation of the page in degrees: 0, 90, 180 or 270. */
  rotation: number
}

/** Read the four numbers of a rectangle. */
function pdfRectNumbers(array: PDFArray | undefined): number[] | null {
  if (!array || array.size() < 4) return null
  const values: number[] = []
  for (let index = 0; index < 4; index++) {
    let value: PDFNumber | undefined
    try {
      value = array.lookupMaybe(index, PDFNumber)
    } catch {
      return null
    }
    if (!value) return null
    const number = value.asNumber()
    if (!Number.isFinite(number)) return null
    values.push(number)
  }
  return values
}

/**
 * The matrix that maps the user space of a source page to the page of the
 * export.
 *
 * The source page may be rotated: the rotation is part of the matrix, so the
 * exported page shows the page the way the source did. The horizontal and the
 * vertical scale are separate, because the raster of the import is rounded to
 * whole pixels and the exported page is therefore a little smaller than the
 * source page.
 */
function pageContentMatrix(
  box: SourcePageBox,
  scaleX: number,
  scaleY: number,
): number[] {
  switch (box.rotation) {
    case 90:
      return [0, -scaleX, scaleY, 0, -box.y0 * scaleY, box.x1 * scaleX]
    case 180:
      return [-scaleX, 0, 0, -scaleY, box.x1 * scaleX, box.y1 * scaleY]
    case 270:
      return [0, scaleX, -scaleY, 0, box.y1 * scaleY, -box.x0 * scaleX]
    default:
      return [scaleX, 0, 0, scaleY, -box.x0 * scaleX, -box.y0 * scaleY]
  }
}

/**
 * The rectangle of a source page in the points of the exported page.
 *
 * The four corners of the rectangle are mapped with the matrix of the page,
 * so a rotated page keeps the place of its annotations.
 */
function mappedRect(matrix: readonly number[], rect: readonly number[]): number[] | null {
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
 * Read every page of a source without accepting a partial page tree.
 *
 * pdf-lib's page traversal silently skips a malformed child of `/Kids` and
 * trusts the `/Count` entries of the tree. A retained source with such a tree
 * cannot prove that every source page was indexed, so source-page reuse and
 * annotation recovery must fail closed instead of exporting a partial source.
 */
function strictSourcePages(source: PDFDocument): PDFPage[] {
  const pages = source.getPages()
  const visited = new Set<PDFDict>()
  let leaves = 0

  const visit = (node: PDFPageTree | PDFPageLeaf): number => {
    if (visited.has(node)) {
      throw new Error('PDF retained source page tree contains a cycle')
    }
    visited.add(node)
    if (!(node instanceof PDFPageTree)) {
      leaves++
      return 1
    }

    // The entries are read defensively: a tree that lies about its own shape
    // must produce the stable diagnosis of this module instead of the internal
    // failure of the PDF library.
    let kids: PDFArray | undefined
    try {
      kids = node.Kids()
    } catch {
      kids = undefined
    }
    let count: PDFNumber | undefined
    try {
      count = node.Count()
    } catch {
      count = undefined
    }
    const expected = count?.asNumber()
    if (!kids || !Number.isSafeInteger(expected) || (expected ?? -1) < 0) {
      throw new Error('PDF retained source page tree is incomplete')
    }
    let actual = 0
    for (let index = 0; index < kids.size(); index++) {
      const kid = source.context.lookup(kids.get(index))
      if (!(kid instanceof PDFPageTree) && !(kid instanceof PDFPageLeaf)) {
        throw new Error('PDF retained source page tree has an invalid child')
      }
      actual += visit(kid)
    }
    if (actual !== expected) {
      throw new Error('PDF retained source page tree has an inconsistent page count')
    }
    return actual
  }

  const count = visit(source.catalog.Pages())
  if (count !== pages.length || leaves !== pages.length) {
    throw new Error('PDF retained source page tree does not match its pages')
  }
  return pages
}

/** Read a required annotation subtype from an indexed annotation. */
function strictAnnotationSubtype(annotation: PDFDict): string {
  let subtype: PDFName | undefined
  try {
    subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)
  } catch {
    subtype = undefined
  }
  const text = subtype?.decodeText().trim() ?? ''
  if (!text || text.length > 64) {
    throw new Error('PDF retained source annotation has no valid subtype')
  }
  return text
}

/** Read the required rectangle from an indexed annotation. */
function strictAnnotationRect(annotation: PDFDict): number[] {
  let rect: PDFArray | undefined
  try {
    rect = annotation.lookupMaybe(PDFName.of('Rect'), PDFArray)
  } catch {
    rect = undefined
  }
  const values = rect && rect.size() === 4 ? pdfRectNumbers(rect) : null
  if (!values || values.length !== 4 ||
      values[2] <= values[0] || values[3] <= values[1]) {
    throw new Error('PDF retained source annotation has no valid rectangle')
  }
  return values
}

/**
 * The content, the annotations and the embedded files of an imported PDF.
 */
export class PdfSourceIndex {
  private readonly copiers = new WeakMap<PDFDocument, PDFObjectCopier>()
  private readonly source: PDFDocument
  /** Source annotations by page, subtype and geometry. */
  private readonly annotations: Map<string, PDFDict[]>
  /** Source annotations by their stable identity. */
  private readonly annotationsBySourceId: Map<string, PDFDict>
  private readonly annotationsByPage: Map<number, PDFDict[]>
  /** Every direct annotation of every source page. */
  private readonly allAnnotations: PDFDict[]
  private readonly pageResources: Map<number, PDFDict | null>
  /** The reference of every annotation of the source. */
  private readonly annotationRefs: WeakMap<PDFDict, PDFRef>
  /** The annotations of the export, by the reference of the source. */
  private readonly written = new WeakMap<PDFDocument, Map<string, PDFRef>>()
  /** The replies whose parent was not written yet. */
  private readonly pendingReplies = new WeakMap<
    PDFDocument, Array<{ annotation: PDFDict; sourceRef: string }>
  >()
  /** The actions of the annotations that wait for the pages of the export. */
  private readonly pendingActions = new WeakMap<
    PDFDocument, Array<{ annotation: PDFDict; source: PDFDict; keepScripts: boolean }>
  >()

  private constructor(
    source: PDFDocument,
    annotations: Map<string, PDFDict[]>,
    annotationsBySourceId: Map<string, PDFDict>,
    annotationsByPage: Map<number, PDFDict[]>,
    allAnnotations: PDFDict[],
    pageResources: Map<number, PDFDict | null>,
    annotationRefs: WeakMap<PDFDict, PDFRef>,
  ) {
    this.source = source
    this.annotations = annotations
    this.annotationsBySourceId = annotationsBySourceId
    this.annotationsByPage = annotationsByPage
    this.allAnnotations = allAnnotations
    this.pageResources = pageResources
    this.annotationRefs = annotationRefs
  }

  /** Read the annotations of the retained source bytes. */
  static async load(bytes?: Uint8Array): Promise<PdfSourceIndex | null> {
    if (!bytes || bytes.byteLength < 8) return null
    let source: PDFDocument
    try {
      source = await loadPdfDocument(bytes)
    } catch {
      // A damaged or encrypted source simply has no original appearances.
      return null
    }
    const annotations = new Map<string, PDFDict[]>()
    const annotationsBySourceId = new Map<string, PDFDict>()
    const annotationsByPage = new Map<number, PDFDict[]>()
    const allAnnotations: PDFDict[] = []
    const pageResources = new Map<number, PDFDict | null>()
    const annotationRefs = new WeakMap<PDFDict, PDFRef>()
    try {
      const pages = strictSourcePages(source)
      for (const [index, page] of pages.entries()) {
        // The resources of the page may be inherited from its parent, so the
        // inheritable entry is read instead of the one of the page itself.
        const resources = page.node.Resources() ?? null
        const rawAnnots = page.node.get(PDFName.of('Annots'))
        const list: PDFDict[] = []
        if (rawAnnots !== undefined) {
          const annots = source.context.lookup(rawAnnots)
          if (!(annots instanceof PDFArray)) {
            throw new Error('PDF retained source annotation list is malformed')
          }
          for (let entry = 0; entry < annots.size(); entry++) {
            const raw = annots.get(entry)
            const dict = raw instanceof PDFDict ? raw : source.context.lookup(raw)
            if (!(dict instanceof PDFDict)) {
              throw new Error('PDF retained source annotation entry is malformed')
            }
            const subtype = strictAnnotationSubtype(dict)
            const values = strictAnnotationRect(dict)
            list.push(dict)
            allAnnotations.push(dict)
            if (raw instanceof PDFRef) {
              annotationRefs.set(dict, raw)
              const sourceId = normalizePdfAnnotationId(raw.toString())
              if (sourceId && !annotationsBySourceId.has(sourceId)) {
                annotationsBySourceId.set(sourceId, dict)
              }
            }
            const key = annotationKey(index + 1, subtype, values)
            const candidates = annotations.get(key)
            if (candidates) candidates.push(dict)
            else annotations.set(key, [dict])
          }
        }
        annotationsByPage.set(index + 1, list)
        pageResources.set(index + 1, resources)
      }

      const resolve = (value: PDFObject): PDFDict | null => {
        try {
          return source.context.lookupMaybe(value, PDFDict) ?? null
        } catch {
          return null
        }
      }
      const popupOwner = (popup: PDFDict): PDFDict | null => {
        for (const candidate of allAnnotations) {
          if (candidate === popup) continue
          const raw = candidate.get(PDFName.of('Popup'))
          if (!raw) continue
          const resolved = resolve(raw)
          if (resolved === popup) return candidate
        }
        return null
      }
      /**
       * Find the annotation of the document that stands for another object.
       *
       * A writer may store the same annotation twice under two indirect
       * objects. The page and the relationship then name different objects
       * that carry the same kind and the same rectangle. The document still
       * describes one annotation, so the second object is accepted as its
       * twin.
       */
      const equivalentAnnotation = (candidate: PDFDict): PDFDict | null => {
        if (allAnnotations.includes(candidate)) return candidate
        let subtype = ''
        try {
          subtype = strictAnnotationSubtype(candidate)
        } catch {
          return null
        }
        const rect = pdfRectNumbers(candidate.lookupMaybe(PDFName.of('Rect'), PDFArray))
        if (!rect) return null
        const key = annotationRectKey(rect)
        for (const annotation of allAnnotations) {
          if (annotation === candidate) continue
          if (strictAnnotationSubtype(annotation) !== subtype) continue
          const other = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
          if (!other || annotationRectKey(other) !== key) continue
          return annotation
        }
        return null
      }

      for (const annotation of allAnnotations) {
        const subtype = strictAnnotationSubtype(annotation)
        const reply = annotation.get(PDFName.of('IRT'))
        if (reply !== undefined) {
          // A reply names the annotation it answers. The pointer has to resolve
          // to an annotation of the document, otherwise the thread of the
          // comments cannot be rebuilt.
          const parent = resolve(reply)
          if (!parent) {
            throw new Error('PDF retained source annotation has an unresolved reply')
          }
        }

        if (subtype === 'Popup') {
          const rawParent = annotation.get(PDFName.of('Parent'))
          let parent = rawParent ? resolve(rawParent) : null
          if (parent && strictAnnotationSubtype(parent) === 'Popup') {
            throw new Error('PDF retained source pop-up has an unresolved parent')
          }
          if (parent) parent = equivalentAnnotation(parent) ?? parent
          if (!parent) parent = popupOwner(annotation)
          if (!parent) {
            throw new Error('PDF retained source contains an orphan pop-up')
          }
          const rawPopup = parent.get(PDFName.of('Popup'))
          if (rawPopup) {
            const named = resolve(rawPopup)
            if (!named || strictAnnotationSubtype(named) !== 'Popup') {
              throw new Error('PDF retained source annotation has a malformed pop-up')
            }
            if (named !== annotation) {
              throw new Error('PDF retained source pop-up parents disagree')
            }
          }
          continue
        }

        const rawPopup = annotation.get(PDFName.of('Popup'))
        if (rawPopup) {
          const popup = resolve(rawPopup)
          if (!popup || strictAnnotationSubtype(popup) !== 'Popup') {
            throw new Error('PDF retained source annotation has a malformed pop-up')
          }
          const popupParent = popup.get(PDFName.of('Parent'))
          if (popupParent) {
            const resolved = resolve(popupParent)
            if (!resolved) {
              throw new Error('PDF retained source pop-up parents disagree')
            }
            if (resolved !== annotation && equivalentAnnotation(resolved) !== annotation) {
              throw new Error('PDF retained source pop-up parents disagree')
            }
          }
        }
      }
    } catch (error) {
      // A partially scanned page tree or annotation list cannot authorize
      // reuse of the source page: the missing objects might otherwise
      // disappear from the export. Preserve the specific diagnosis while
      // keeping the public failure stable.
      const message = error instanceof Error ? error.message : ''
      throw new Error(
        `PDF retained source could not be indexed safely${message ? `: ${message}` : ''}`,
      )
    }
    return new PdfSourceIndex(
      source, annotations, annotationsBySourceId, annotationsByPage, allAnnotations,
      pageResources, annotationRefs)
  }

  private copier(pdf: PDFDocument): PDFObjectCopier {
    let copier = this.copiers.get(pdf)
    if (!copier) {
      copier = PDFObjectCopier.for(this.source.context, pdf.context)
      this.copiers.set(pdf, copier)
    }
    return copier
  }

  /**
   * True when one source annotation has the exact semantics of a recovered
   * layer. The stable identity is only conclusive when its page, subtype,
   * form status and source rectangle all agree.
   */
  private annotationMatches(
    annotation: PDFDict,
    pageNumber: number,
    subtype: string,
    rect: readonly number[],
    form = subtype === 'Widget',
  ): boolean {
    const pageAnnotations = this.annotationsByPage.get(pageNumber) ?? []
    if (!pageAnnotations.includes(annotation)) return false
    const actualSubtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? ''
    if (actualSubtype !== subtype) return false
    // A Widget is a form control. The form bit is therefore independent of
    // the subtype string and must agree with it in both directions.
    if ((actualSubtype === 'Widget') !== form) return false
    const actualRect = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
    if (!actualRect || actualRect.length !== rect.length) return false
    // Exact identities use the numeric rectangle itself. The rounded key is
    // only a legacy lookup key and must not make a slightly different source
    // rectangle look like the same annotation.
    return actualRect.every((value, index) => value === rect[index])
  }

  /**
   * Find one annotation of the source by its stable identity when the import
   * retained one, and by its legacy page/subtype/rectangle tuple otherwise.
   */
  private annotation(
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): PDFDict | null {
    if (!Number.isFinite(pageNumber) || pageNumber < 1) return null
    const normalizedId = normalizePdfAnnotationId(sourceId)
    if (sourceId !== undefined && sourceId !== null) {
      if (!normalizedId || !isCanonicalPdfAnnotationId(normalizedId)) {
        throw new Error('PDF source annotation has a malformed stable identity')
      }
      const annotation = this.annotationsBySourceId.get(normalizedId)
      if (!annotation) {
        throw new Error('PDF source annotation identity cannot be resolved')
      }
      if (!rect) {
        throw new Error('PDF source annotation identity has no source rectangle')
      }
      if (!this.annotationMatches(annotation, pageNumber, subtype, rect)) {
        throw new Error('PDF source annotation identity disagrees with its subtype, form status or rectangle')
      }
      return annotation
    }
    if (!rect) return null
    const candidates = this.annotations.get(annotationKey(pageNumber, subtype, rect)) ?? []
    if (Number.isSafeInteger(ordinal) && (ordinal as number) >= 0) {
      // The import counts direct annotations in PDF.js' display list. Hidden
      // annotations stay in that list, while invisible and no-view objects do
      // not. Use the same universe so the local ordinal cannot select a
      // different source object.
      const displayCandidates = candidates.filter(annotation =>
        isPdfJsDisplayAnnotation(annotation, this.source))
      return displayCandidates[ordinal as number] ?? null
    }
    // Geometry alone is safe only when it identifies one source annotation.
    // A legacy tuple that matches several objects is ambiguous and fails closed.
    return candidates.length === 1 ? candidates[0] : null
  }

  /**
   * Copy the normal appearance of an annotation into the exported document.
   *
   * The appearance keeps its own resources, so a custom stamp, note icon or
   * markup survives the export. The generated appearance is used when the
   * source annotation has none.
   */
  appearance(
    pdf: PDFDocument,
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): PDFRef | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    return this.copyAppearance(pdf, annotation, pageNumber)
  }

  /**
   * The flags (`/F`) of an annotation of the source.
   *
   * The flags decide whether an annotation is shown, printed or locked. The
   * export keeps the flags of a widget, so an invisible or locked control of
   * the source behaves the same way in the export.
   */
  annotationFlags(
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): number | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    const flags = annotation.lookupMaybe(PDFName.of('F'), PDFNumber)
    if (!flags) return null
    const value = flags.asNumber()
    return Number.isInteger(value) && value >= 0 ? value : null
  }

  /**
   * A text entry of an annotation of the source.
   *
   * PDF.js does not report the title of every annotation, so the title and the
   * comment can be read from the retained bytes when they are missing.
   */
  annotationText(
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    key: 'T' | 'Contents',
    sourceId?: string | null,
    ordinal?: number | null,
  ): string | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    const value = annotation.lookupMaybe(PDFName.of(key), PDFString, PDFHexString)
    if (!value) return null
    try {
      const text = value.decodeText()
      return text.trim() ? text.slice(0, 5000) : null
    } catch {
      return null
    }
  }

  /**
   * The highlighting mode (`/H`) of an annotation of the source.
   *
   * The mode is the visual effect a reader uses while the annotation is
   * pressed: none, inverted, outlined, pushed or toggled. It is read from the
   * retained bytes because PDF.js does not report it.
   */
  annotationHighlightingMode(
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): string | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    const mode = annotation.lookupMaybe(PDFName.of('H'), PDFName)?.decodeText()
    return mode === 'N' || mode === 'I' || mode === 'O' || mode === 'P' || mode === 'T'
      ? mode
      : null
  }

  /** The highlighting mode (`/H`) of a widget of the source. */
  widgetHighlightingMode(
    pageNumber: number,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): string | null {
    return this.annotationHighlightingMode(pageNumber, 'Widget', rect, sourceId, ordinal)
  }

  /**
   * The action of a widget of the source, copied into the export.
   *
   * A widget may run an action of its own when the reader clicks it, even when
   * the field of the widget has none. The action is copied with the same rules
   * as the action of a field: a jump points at a page of the export, a web
   * address keeps an ordinary scheme and a script is only copied when the
   * export keeps scripts.
   *
   * The widget is found by its page and its rectangle, the way the import found
   * it.
   */
  widgetFieldAction(
    pdf: PDFDocument,
    pageNumber: number,
    rect: readonly number[] | null,
    pages: ReadonlyMap<number, PDFPage>,
    keepScripts: boolean,
    sourceId?: string | null,
    ordinal?: number | null,
  ): PDFObject | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, 'Widget', rect, sourceId, ordinal)
    if (!annotation) return null
    const action = annotation.get(PDFName.of('A'))
    if (!action) return null
    return this.copyAction(pdf, action, pages, keepScripts)
  }

  /**
   * The action of a field of the source.
   *
   * A field runs an action when the reader activates it: a web address, a jump
   * to another page or a named action. The action is copied into the export, so
   * the control of the export behaves like the control of the source. A script
   * is only copied when the export is allowed to keep scripts, and a jump to a
   * page that is not part of the export is left out.
   *
   * The field is found by its fully qualified name, which is the name the
   * import recovered for the widget.
   */
  fieldAction(
    pdf: PDFDocument,
    fieldName: string,
    pages: ReadonlyMap<number, PDFPage>,
    keepScripts: boolean,
  ): PDFObject | null {
    const field = this.fieldByName(fieldName)
    if (!field) return null
    const action = field.get(PDFName.of('A'))
    if (!action) return null
    return this.copyAction(pdf, action, pages, keepScripts)
  }

  /**
   * Keep the signing rules of a signature field of the source.
   *
   * A signature field may name the fields that are locked when it is signed
   * (`/Lock`) and the constraints a new signature must satisfy (`/SV`). The
   * export writes the signature field again without the old signature, so the
   * rules still apply when a recipient signs it.
   *
   * The lock names fields by their fully qualified name. Names that the export
   * did not register again are left out, because a lock cannot name a field
   * that is not there.
   */
  copySignatureDetails(
    pdf: PDFDocument,
    fieldName: string,
    target: PDFDict,
    exportedFields: ReadonlySet<string>,
  ): number {
    const field = this.fieldByName(fieldName)
    if (!field) return 0
    let written = 0
    const lock = field.lookupMaybe(PDFName.of('Lock'), PDFDict)
    if (lock) {
      const action = lock.lookupMaybe(PDFName.of('Action'), PDFName)?.decodeText()
      if (action === 'All' || action === 'Include' || action === 'Exclude') {
        const copied = pdf.context.obj({ Action: PDFName.of(action) })
        const fields = lock.lookupMaybe(PDFName.of('Fields'), PDFArray)
        let named = action === 'All'
        if (fields && action !== 'All') {
          const names: PDFObject[] = []
          for (const entry of fields.asArray().slice(0, 4096)) {
            const value = this.source.context.lookupMaybe(entry, PDFString, PDFHexString)
            if (!value) continue
            let name = ''
            try { name = value.decodeText() } catch { continue }
            if (exportedFields.has(name)) names.push(PDFHexString.fromText(name))
          }
          if (names.length) {
            copied.set(PDFName.of('Fields'), pdf.context.obj(names))
            named = true
          }
        }
        // Include and Exclude require a Fields array. A lock whose fields were
        // not registered again is left out instead of naming nothing.
        if (named) {
          const permissions = lock.lookupMaybe(PDFName.of('P'), PDFNumber)?.asNumber()
          if (permissions !== undefined && Number.isInteger(permissions) && permissions >= 0) {
            copied.set(PDFName.of('P'), PDFNumber.of(permissions))
            // The access permissions of a signature lock belong to PDF 2.0.
            raisePdfVersion(pdf, '2.0')
          }
          target.set(PDFName.of('Lock'), pdf.context.register(copied))
          written++
        }
      }
    }
    const seed = field.get(PDFName.of('SV'))
    if (seed) {
      const copied = this.copier(pdf).copy(seed)
      if (copied instanceof PDFDict) {
        target.set(PDFName.of('SV'), pdf.context.register(copied))
        written++
      } else if (copied instanceof PDFRef) {
        target.set(PDFName.of('SV'), copied)
        written++
      }
    }
    return written
  }

  /**
   * The field of the source with a fully qualified name.
   *
   * The name of a field is built from the partial names (`/T`) of the field and
   * of its parents, joined with a dot, which is the name PDF.js reports and the
   * import keeps in the metadata of the layer.
   *
   * A field that holds widgets of its own is found before its widgets, because
   * the action of a field lives on the field and a widget may hold an action
   * of its own.
   */
  private fieldByName(fieldName: string): PDFDict | null {
    const wanted = fieldName.trim()
    if (!wanted) return null
    const form = this.source.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
    const fields = form?.lookupMaybe(PDFName.of('Fields'), PDFArray)
    if (!fields) return null
    let found: PDFDict | null = null
    const walk = (entries: PDFArray, prefix: string, depth: number): void => {
      if (found || depth > 16) return
      for (let index = 0; index < entries.size() && !found; index++) {
        const dict = this.source.context.lookupMaybe(entries.get(index), PDFDict)
        if (!dict) continue
        const partial = dict.lookupMaybe(PDFName.of('T'), PDFString, PDFHexString)
        let text = ''
        try { text = partial?.decodeText() ?? '' } catch { text = '' }
        const full = prefix ? (text ? `${prefix}.${text}` : prefix) : text
        if (full === wanted) {
          found = dict
          return
        }
        const kids = dict.lookupMaybe(PDFName.of('Kids'), PDFArray)
        if (kids && kids.size() > 0) walk(kids, full, depth + 1)
      }
    }
    walk(fields, '', 0)
    return found
  }

  /**
   * The appearances of an annotation of the source.
   *
   * An annotation may show a different face while the reader presses it or
   * holds the pointer over it. Those faces are copied as well, so the
   * annotation of the export reacts like the annotation of the source.
   */
  appearances(
    pdf: PDFDocument,
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): PdfSourceAppearances | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    const appearance = annotation.lookupMaybe(PDFName.of('AP'), PDFDict)
    if (!appearance) return null
    const copy = (name: string): PDFRef | null => {
      const stream = appearance.lookup(PDFName.of(name))
      if (!stream) return null
      return this.copyAppearanceStream(pdf, annotation, pageNumber, stream)
    }
    const normal = copy('N')
    const down = copy('D')
    const rollover = copy('R')
    if (!normal && !down && !rollover) return null
    return { normal, down, rollover }
  }

  /**
   * The number of marks an annotation of the source holds.
   *
   * An ink annotation holds a stroke for every line the pen drew, and a text
   * markup holds a quad for every line of text it covers. The appearance of
   * such an annotation covers all of them, so it only fits one of the marks
   * when the annotation holds a single one.
   */
  appearanceParts(
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): number {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return 1
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return 1
    if (subtype === 'Ink') {
      const list = annotation.lookupMaybe(PDFName.of('InkList'), PDFArray)
      return list && list.size() > 1 ? list.size() : 1
    }
    const quads = annotation.lookupMaybe(PDFName.of('QuadPoints'), PDFArray)
    if (quads && quads.size() >= 16 && quads.size() % 8 === 0) return quads.size() / 8
    return 1
  }

  /**
   * The reference of the annotation of the source that an annotation of the
   * export stands for.
   *
   * The structure tree of the source names its annotations by their
   * reference, so the export needs to know which annotation of the source an
   * annotation of the export belongs to.
   */
  annotationRef(
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): string | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    return this.annotationRefs.get(annotation)?.toString() ?? null
  }

  /**
   * Remember the annotation of the export that stands for an annotation of the
   * source.
   *
   * The export writes its own annotation for every annotation the import
   * recovered, so the structure tree of the source would name a copy of the
   * annotation of the source instead of the annotation that is really on the
   * page. The map holds the annotation of the export for the reference of the
   * source.
   */
  writtenAnnotation(
    pdf: PDFDocument,
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    ref: PDFRef,
    sourceId?: string | null,
    ordinal?: number | null,
  ): void {
    const key = this.annotationRef(pageNumber, subtype, rect, sourceId, ordinal)
    if (!key) return
    this.rememberWritten(pdf, key, ref)
  }

  /**
   * Remember the annotation of the export that stands for an annotation of the
   * source, when the reference of the source is known.
   */
  private rememberWritten(pdf: PDFDocument, sourceRef: string, ref: PDFRef): void {
    let written = this.written.get(pdf)
    if (!written) {
      written = new Map()
      this.written.set(pdf, written)
    }
    written.set(sourceRef, ref)
  }

  /**
   * The details of the annotation of the source that an annotation of the
   * export stands for.
   *
   * The editor models the mark of an annotation, not every entry of it. The
   * subject, the state, the reply information and the rich content of the
   * source are copied into the export, so an imported comment keeps its
   * details. The values are copied, so the entries of the export never point
   * at the objects of the source.
   */
  annotationDetails(
    pdf: PDFDocument,
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): PdfSourceAnnotationDetails | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    const copier = this.copier(pdf)
    const entries: Array<[PDFName, PDFObject]> = []
    const look: Array<[PDFName, PDFObject]> = []
    for (const [key, value] of annotation.entries()) {
      const name = key.decodeText()
      if (PDF_ANNOTATION_SOURCE_ENTRIES.has(name)) {
        entries.push([key, copier.copy(value)])
      } else if (PDF_ANNOTATION_SOURCE_LOOK_ENTRIES.has(name)) {
        look.push([key, copier.copy(value)])
      }
    }
    // The flags of the source are kept when they change how the annotation
    // behaves, not when they decide whether it is shown.
    const flags = annotation.lookupMaybe(PDFName.of('F'), PDFNumber)
    // The appearance state only exists when the appearance of the source holds
    // a dictionary of states.
    let appearanceState: string | null = null
    const normal = safeDictDict(annotation, 'AP')?.get(PDFName.of('N'))
    const normalDict = normal ? this.source.context.lookup(normal) : null
    if (normalDict instanceof PDFDict) {
      const state = annotation.lookupMaybe(PDFName.of('AS'), PDFName)
      if (state) appearanceState = state.decodeText()
    }
    return {
      entries,
      look,
      flags: flags ? pdfAnnotationFlags(flags.asNumber()) : null,
      appearanceState,
      reply: this.replyOf(annotation),
    }
  }

  /**
   * The justification of the text in a free-text annotation of the source.
   *
   * The number tells how the text stands in its box: 0 is left, 1 is centered
   * and 2 is right.
   */
  justification(
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): number | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    const value = annotation.lookupMaybe(PDFName.of('Q'), PDFNumber)
    if (!value) return null
    const number = value.asNumber()
    return Number.isInteger(number) && number >= 0 && number <= 2 ? number : null
  }

  /**
   * The callout line of a free-text annotation, mapped onto the export page.
   *
   * The line points at a place on the page, so its points are mapped with the
   * matrix of the page. A line without a usable place is skipped.
   */
  callout(
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    width: number,
    height: number,
    sourceId?: string | null,
    ordinal?: number | null,
  ): number[] | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    const raw = annotation.lookupMaybe(PDFName.of('CL'), PDFArray)
    if (!raw || raw.size() < 4 || raw.size() % 2) return null
    const transform = this.pageTransform(pageNumber, width, height)
    if (!transform) return null
    const [a, b, c, d, e, f] = transform.matrix
    const mapped: number[] = []
    for (let index = 0; index + 1 < raw.size(); index += 2) {
      const x = raw.lookupMaybe(index, PDFNumber)
      const y = raw.lookupMaybe(index + 1, PDFNumber)
      if (!x || !y) return null
      const px = x.asNumber(), py = y.asNumber()
      if (!Number.isFinite(px) || !Number.isFinite(py)) return null
      mapped.push(a * px + c * py + e, b * px + d * py + f)
    }
    return mapped.length ? mapped : null
  }

  /**
   * The fully qualified name of the source field of a form control.
   *
   * The name of a field is the chain of the partial names (`/T`) of the widget
   * and of its ancestors, joined the way a reader joins them.
   */
  private fieldNameOf(annotation: PDFDict): string | null {
    const parts: string[] = []
    const seen = new Set<PDFDict>()
    let current: PDFDict | undefined = annotation
    for (let depth = 0; current && depth < 32; depth++) {
      if (seen.has(current)) break
      seen.add(current)
      const partial = current.lookupMaybe(PDFName.of('T'), PDFString, PDFHexString)
      if (partial) {
        try {
          const text = partial.decodeText()
          if (text) parts.unshift(text)
        } catch {
          // A name that cannot be decoded binds nothing.
        }
      }
      let parent: PDFDict | undefined
      try {
        parent = current.lookupMaybe(PDFName.of('Parent'), PDFDict)
      } catch {
        parent = undefined
      }
      current = parent
    }
    return parts.length ? parts.join('.') : null
  }

  /**
   * Find the recovered entry that accounts for a source widget by its name.
   *
   * The exact identity and the geometry of a widget are stronger evidence. A
   * legacy import that kept neither can still be accounted for when the fully
   * qualified name of the field matches, because the export writes the field
   * of that name again.
   */
  private widgetEntryByName(
    pool: readonly { sourceId?: string; ordinal?: number; fieldName?: string }[],
    widget: PDFDict,
  ): number {
    const name = this.fieldNameOf(widget)
    if (!name) return -1
    const candidates = pool.filter(entry =>
      !normalizePdfAnnotationId(entry.sourceId) &&
      entry.ordinal === undefined &&
      entry.fieldName === name)
    return candidates.length ? pool.indexOf(candidates[0]) : -1
  }

  /**
   * The reference of the annotation of the source that an annotation answers.
   *
   * A reply points at the annotation it answers. The pointer is a reference to
   * an annotation of the source, so the export can point at the annotation it
   * really wrote.
   */
  private replyOf(annotation: PDFDict): string | null {
    const reply = annotation.get(PDFName.of('IRT'))
    if (reply === undefined) return null
    if (!(reply instanceof PDFRef)) {
      throw new Error('PDF source annotation has a malformed reply relationship')
    }
    return reply.toString()
  }

  /**
   * The annotation of the export that stands for an annotation of the source.
   *
   * The map is filled while the export writes its annotations, so a reply can
   * point at the annotation it answers.
   */
  writtenRef(pdf: PDFDocument, sourceRef: string): PDFRef | null {
    return this.written.get(pdf)?.get(sourceRef) ?? null
  }

  /**
   * Remember a reply whose parent was not written yet.
   *
   * The reply is completed when every page of the export exists, so a reply
   * that answers an annotation of a later page still finds its parent.
   */
  deferReply(pdf: PDFDocument, annotation: PDFDict, sourceRef: string): void {
    let pending = this.pendingReplies.get(pdf)
    if (!pending) {
      pending = []
      this.pendingReplies.set(pdf, pending)
    }
    pending.push({ annotation, sourceRef })
  }

  /**
   * Point the replies that waited at the annotations they answer.
   *
   * Returns the number of replies that found their parent.
   */
  resolveReplies(pdf: PDFDocument): number {
    const pending = this.pendingReplies.get(pdf)
    if (!pending?.length) return 0
    this.pendingReplies.delete(pdf)
    let resolved = 0
    const unresolved: string[] = []
    for (const reply of pending) {
      const parent = this.writtenRef(pdf, reply.sourceRef)
      if (!parent) {
        unresolved.push(reply.sourceRef)
        continue
      }
      reply.annotation.set(PDFName.of('IRT'), parent)
      resolved++
    }
    if (unresolved.length) {
      throw new Error(
        `PDF source annotation reply cannot be resolved (${unresolved.length} unresolved)`,
      )
    }
    return resolved
  }

  /**
   * Keep the actions of an annotation of the source.
   *
   * A comment can have an action: a link that opens a page or a file when the
   * comment is clicked. The action is copied into the export once every page of
   * the export exists, because a jump points at a page of the source that has
   * to be rebuilt against the pages of the export.
   */
  keepAnnotationActions(
    pdf: PDFDocument,
    annotation: PDFDict,
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    keepScripts: boolean,
    sourceId?: string | null,
    ordinal?: number | null,
  ): void {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return
    const source = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!source) return
    if (!source.get(PDFName.of('A')) && !source.get(PDFName.of('AA'))) return
    let pending = this.pendingActions.get(pdf)
    if (!pending) {
      pending = []
      this.pendingActions.set(pdf, pending)
    }
    pending.push({ annotation, source, keepScripts })
  }

  /**
   * Copy the actions of the annotations of the source into the export.
   *
   * Every page of the export exists now, so a jump of an action points at a
   * page of the export. Returns the number of actions that were copied.
   */
  resolveActions(
    pdf: PDFDocument,
    pages: ReadonlyMap<number, PDFPage>,
  ): number {
    const pending = this.pendingActions.get(pdf)
    if (!pending?.length) return 0
    this.pendingActions.delete(pdf)
    let resolved = 0
    for (const entry of pending) {
      const action = entry.source.get(PDFName.of('A'))
      if (action) {
        const copied = this.copyAction(pdf, action, pages, entry.keepScripts)
        if (copied) {
          entry.annotation.set(PDFName.of('A'), copied)
          resolved++
        }
      }
      const additional = entry.source.get(PDFName.of('AA'))
      if (additional) {
        const copied = this.copyAction(pdf, additional, pages, entry.keepScripts)
        if (copied) {
          entry.annotation.set(PDFName.of('AA'), copied)
          resolved++
        }
      }
    }
    return resolved
  }

  /**
   * The pop-up window that belongs to an annotation of the source.
   *
   * A note names its window in its own `/Popup` entry. Some writers only let
   * the window point at the note, so the annotations of the page are searched
   * as well.
   */
  private popupOf(annotation: PDFDict): PDFDict | null {
    const raw = annotation.get(PDFName.of('Popup'))
    if (raw) {
      const popup = resolvePdfDict(this.source, raw)
      if (!popup || popup.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() !== 'Popup') {
        throw new Error('PDF source annotation has a malformed pop-up')
      }
      return popup
    }
    for (const candidate of this.allAnnotations) {
      if (candidate === annotation) continue
      const subtype = candidate.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
      if (subtype !== 'Popup') continue
      const parent = candidate.get(PDFName.of('Parent'))
      if (!parent) continue
      if (resolvePdfDict(this.source, parent) === annotation) return candidate
    }
    return null
  }

  /**
   * The annotation of the document that stands for another object.
   *
   * A writer may store the same annotation twice under two indirect objects.
   * The page and the relationship then name different objects that carry the
   * same kind and the same rectangle. The document still describes one
   * annotation, so the second object is accepted as its twin.
   */
  private equivalentAnnotation(candidate: PDFDict): PDFDict | null {
    if (this.allAnnotations.includes(candidate)) return candidate
    let subtype = ''
    try {
      subtype = candidate.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? ''
    } catch {
      return null
    }
    if (!subtype) return null
    const rect = pdfRectNumbers(candidate.lookupMaybe(PDFName.of('Rect'), PDFArray))
    if (!rect) return null
    const key = annotationRectKey(rect)
    for (const annotation of this.allAnnotations) {
      if (annotation === candidate) continue
      if (annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() !== subtype) continue
      const other = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
      if (!other || annotationRectKey(other) !== key) continue
      return annotation
    }
    return null
  }

  /** The annotation that owns a pop-up window. */
  private popupParentOf(popup: PDFDict): PDFDict | null {
    const rawParent = popup.get(PDFName.of('Parent'))
    if (rawParent) {
      const parent = resolvePdfDict(this.source, rawParent)
      if (parent) {
        const known = this.equivalentAnnotation(parent)
        if (known) return known
      }
    }
    for (const candidate of this.allAnnotations) {
      if (candidate === popup) continue
      const raw = candidate.get(PDFName.of('Popup'))
      if (!raw) continue
      if (resolvePdfDict(this.source, raw) === popup) return candidate
    }
    return null
  }

  /**
   * True when one recovered entry accounts for a source annotation.
   *
   * The stable identity is conclusive. A geometry fallback is conclusive only
   * when it identifies one recovered object in the same subtype/rectangle
   * tuple, just like the ordinary annotation matching rules.
   */
  private recoveredCoversAnnotation(
    pageNumber: number,
    annotation: PDFDict,
    recovered: readonly RecoveredPdfAnnotation[],
  ): boolean {
    const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? ''
    const rect = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
    if (!subtype || !rect) return false
    const sourceId = normalizePdfAnnotationId(
      this.annotationRefs.get(annotation)?.toString())
    const ordinal = this.displayOrdinalsOf(pageNumber).get(annotation)
    const candidates = recovered.filter(entry => {
      if (entry.tombstone) return false
      const entrySubtype = entry.form ? 'Widget' : entry.subtype
      return entrySubtype === subtype
    })
    // An entry that names an exact source object has to name this one, with
    // the same geometry. A legacy entry that names no object may still be
    // matched by its place on the page.
    const exact = candidates.filter(entry => normalizePdfAnnotationId(entry.sourceId))
    if (exact.length) {
      const key = annotationRectKey(rect)
      return exact.some(entry =>
        normalizePdfAnnotationId(entry.sourceId) === sourceId &&
        entry.rect.length === 4 && annotationRectKey(entry.rect) === key)
    }
    const key = annotationRectKey(rect)
    const geometry = candidates.filter(entry =>
      !normalizePdfAnnotationId(entry.sourceId) &&
      entry.rect.length === 4 && annotationRectKey(entry.rect) === key)
    if (ordinal !== undefined && geometry.some(entry => entry.ordinal === ordinal)) return true
    return geometry.length === 1 && geometry[0].ordinal === undefined
  }

  /**
   * Fail when a pop-up of a page has no recoverable parent.
   *
   * A pop-up is not a mark of its own. It is the comment window of another
   * annotation, so exporting it without that parent would leave a dangling
   * relationship. The editor writes pop-ups with recovered note annotations,
   * therefore every other parent kind is rejected as unrecoverable.
   */
  private assertPopupCompleteness(
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
  ): void {
    const handledTombstones = this.resolveTombstones(pageNumber, recovered)
    for (const popup of this.annotationsByPage.get(pageNumber) ?? []) {
      if (popup.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() !== 'Popup') {
        continue
      }
      const parent = this.popupParentOf(popup)
      if (!parent) {
        throw new Error(`PDF source pop-up on page ${pageNumber} has no resolved parent`)
      }
      if (handledTombstones.has(parent)) continue
      const parentSubtype = parent.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
      if (parentSubtype !== 'Text') {
        throw new Error(
          `PDF source pop-up on page ${pageNumber} has an unrecoverable parent`,
        )
      }
      if (!this.recoveredCoversAnnotation(pageNumber, parent, recovered)) {
        throw new Error(
          `PDF source pop-up on page ${pageNumber} has an unrecovered parent`,
        )
      }
    }
  }

  /**
   * The pop-up window of an annotation of the source.
   *
   * A note keeps its comment in a pop-up window. The window is an annotation of
   * its own, so it is copied into the export with the note it belongs to. The
   * window keeps its own appearance, so the comment of the source looks the
   * way the reader showed it.
   */
  popup(
    pdf: PDFDocument,
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    width: number,
    height: number,
    sourceId?: string | null,
    ordinal?: number | null,
  ): PdfSourcePopup | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    const popup = this.popupOf(annotation)
    if (!popup) return null
    const transform = this.pageTransform(pageNumber, width, height)
    if (!transform) {
      throw new Error('PDF source pop-up cannot be placed without a valid page transform')
    }
    const sourceRect = pdfRectNumbers(popup.lookupMaybe(PDFName.of('Rect'), PDFArray))
    const target = sourceRect ? mappedRect(transform.matrix, sourceRect) : null
    if (!target) {
      throw new Error('PDF source pop-up cannot be placed on the exported page')
    }
    const copier = this.copier(pdf)
    const copied = pdf.context.obj({})
    for (const [key, value] of popup.entries()) {
      const name = key.toString()
      // The page and the note of the source are not copied: the window belongs
      // to the note and the page of the export now. The number of the marked
      // content of the source is not copied either, because the structure tree
      // of the export does not know it.
      if (name === '/P' || name === '/Parent' || name === '/StructParent' ||
          name === '/IRT') continue
      copied.set(key, copier.copy(value))
    }
    copied.set(PDFName.of('Rect'), pdf.context.obj(target))
    // A window without resources draws nothing. The page of the source usually
    // carries them, so the missing entry is filled in.
    const appearance = copied.lookupMaybe(PDFName.of('AP'), PDFDict)
    const normal = appearance?.get(PDFName.of('N'))
    const stream = normal ? pdf.context.lookup(normal) : null
    if (stream instanceof PDFStream && !stream.dict.get(PDFName.of('Resources'))) {
      const resources = this.pageResources.get(pageNumber) ?? null
      if (resources) {
        const copiedResources = copier.copy(resources)
        if (copiedResources instanceof PDFDict) {
          const merged = pdf.context.obj({})
          for (const [key, value] of copiedResources.entries()) merged.set(key, value)
          stream.dict.set(PDFName.of('Resources'), merged)
        }
      }
    }
    return { dict: copied, ref: pdf.context.register(copied) }
  }

  /**
   * Copy the normal appearance of an annotation into the exported document.
   *
   * The appearance keeps its own resources, so a custom stamp, note icon or
   * markup survives the export.
   */
  private copyAppearance(
    pdf: PDFDocument,
    annotation: PDFDict,
    pageNumber: number,
  ): PDFRef | null {
    const appearance = annotation.lookupMaybe(PDFName.of('AP'), PDFDict)
    const normal = appearance?.lookup(PDFName.of('N'))
    if (!normal) return null
    return this.copyAppearanceStream(pdf, annotation, pageNumber, normal)
  }

  /**
   * Copy one appearance stream of an annotation into the exported document.
   *
   * The stream keeps its own resources, so a custom stamp, note icon or markup
   * survives the export. A stream without resources draws nothing, so the
   * resources of the annotation, of its page or of the form of the source are
   * added to it.
   */
  private copyAppearanceStream(
    pdf: PDFDocument,
    annotation: PDFDict,
    pageNumber: number,
    stream: PDFObject,
  ): PDFRef | null {
    const copier = this.copier(pdf)
    const copied = copier.copy(stream)
    let ref: PDFRef | null = null
    if (copied instanceof PDFRef) ref = copied
    else if (copied instanceof PDFStream) ref = pdf.context.register(copied)
    if (!ref) return null
    // An appearance stream without resources draws nothing, and one with
    // incomplete resources cannot find every face it uses. The annotation, its
    // page and the form fill the gaps. Entries the appearance brings itself
    // always win, so a resource name is never replaced by another document's
    // resource with the same name.
    const copiedStream = pdf.context.lookup(ref)
    if (copiedStream instanceof PDFStream) {
      const formResources = this.formDefaultResources()
      const annotationResources = annotation.lookupMaybe(PDFName.of('Resources'), PDFDict)
      const pageResources = annotationResources ??
        this.pageResources.get(pageNumber) ?? null
      // A widget draws its text with the default resources of the form, and
      // another annotation inherits the resources of its page. The first source
      // of resources wins, because the names of a document are shared.
      const widget = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)
        ?.decodeText() === 'Widget'
      const first = widget ? formResources : pageResources
      const second = widget ? pageResources : formResources
      if (first || second) {
        const existing = copiedStream.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? null
        const merged = existing ?? pdf.context.obj({})
        let added = 0
        const merge = (resources: PDFDict | null): void => {
          if (!resources) return
          added += this.mergeFormResources(pdf, merged, resources)
          // A category the shared merge does not know is copied as a whole.
          for (const [key, value] of resources.entries()) {
            if (merged.has(key)) continue
            merged.set(key, copier.copy(value))
            added++
          }
        }
        merge(first)
        merge(second)
        if (added || merged.keys().length) {
          copiedStream.dict.set(PDFName.of('Resources'), merged)
        }
      }
    }
    return ref
  }

  /**
   * The default resources of the form of the source document.
   *
   * The default resources of a form hold the faces, the images and the graphics
   * states its widgets use. A widget appearance often has no resources of its
   * own and uses these instead.
   */
  private formDefaultResources(): PDFDict | null {
    const acroForm = safeDictDict(this.source.catalog, 'AcroForm')
    if (!acroForm) return null
    return safeDictDict(acroForm, 'DR') ?? null
  }

  /**
   * Add the resources of the form of the source that the target does not have.
   *
   * The entries of the target win, because they belong to the document that is
   * written. Only the missing names are added, so a face of the page is never
   * replaced by a face of the form.
   */
  private mergeFormResources(
    pdf: PDFDocument,
    target: PDFDict,
    source: PDFDict | null,
  ): number {
    return mergePdfFormResources(pdf.context, target, source, this.copier(pdf))
  }

  /**
   * Copy the default resources of the form of the source into the export.
   *
   * A viewer that regenerates the appearance of a field reads the faces and the
   * images it needs from the default resources of the form, so they have to
   * travel with the export. The entries of the export win, because the fields
   * of the export use them.
   */
  formResources(pdf: PDFDocument): number {
    const source = this.formDefaultResources()
    if (!source) return 0
    const acroForm = safeDictDict(pdf.catalog, 'AcroForm')
    if (!acroForm) return 0
    let target = safeDictDict(acroForm, 'DR')
    if (!target) {
      target = pdf.context.obj({})
      acroForm.set(PDFName.of('DR'), target)
    }
    return this.mergeFormResources(pdf, target, source)
  }

  /**
   * Copy the document-wide text defaults of the form of the source.
   *
   * The interactive form dictionary may hold a default appearance (`/DA`) and
   * a default quadding (`/Q`) for every field with variable text. The fields
   * of the export keep their own appearance, but the document-wide defaults
   * still belong to the form, so a reader uses them for a field that has none.
   */
  formDefaults(pdf: PDFDocument): number {
    const source = safeDictDict(this.source.catalog, 'AcroForm')
    if (!source) return 0
    const target = safeDictDict(pdf.catalog, 'AcroForm') ?? pdf.getForm().acroForm.dict
    let copied = 0
    const appearance = source.lookupMaybe(PDFName.of('DA'), PDFString, PDFHexString)
    if (appearance) {
      target.set(PDFName.of('DA'), appearance.clone())
      copied++
    }
    const quadding = source.lookupMaybe(PDFName.of('Q'), PDFNumber)?.asNumber()
    if (quadding === 0 || quadding === 1 || quadding === 2) {
      target.set(PDFName.of('Q'), PDFNumber.of(quadding))
      copied++
    }
    return copied
  }

  /**
   * Copy the flags of the form of the source into the export.
   *
   * The signature flags tell a reader that the document holds signatures, and
   * the flags of the export are kept, so a signature field the export added
   * itself still counts.
   *
   * The need-appearance flag is not copied. The export writes the appearance of
   * every field itself, and a reader that builds the appearances again would
   * replace the look of the imported controls with plain ones. It would also
   * paint the mark of a control that already shows in the picture of a page a
   * second time.
   */
  formFlags(pdf: PDFDocument): number {
    const source = safeDictDict(this.source.catalog, 'AcroForm')
    const flags = source?.lookupMaybe(PDFName.of('SigFlags'), PDFNumber) ?? null
    const acroForm = safeDictDict(pdf.catalog, 'AcroForm')
    // The export builds the appearances itself, so the reader must not be asked
    // to build them again.
    if (acroForm) acroForm.delete(PDFName.of('NeedAppearances'))
    if (!flags) return 0
    let copied = 0
    const value = flags.asNumber()
    if (Number.isFinite(value) && value >= 0) {
      // The form of the export may not exist yet, but the flags of the source
      // say that the document holds signatures.
      const form = acroForm ?? pdf.getForm().acroForm.dict
      const current = form.lookupMaybe(PDFName.of('SigFlags'), PDFNumber)?.asNumber() ?? 0
      form.set(PDFName.of('SigFlags'), PDFNumber.of(current | value))
      copied++
    }
    return copied
  }

  /**
   * Copy the file of an attachment annotation into the exported document.
   *
   * The file specification points at the embedded file, so the file itself is
   * copied as well. The same file specification is used when the embedded
   * files of the document are copied, so a file is never stored twice.
   */
  fileSpec(
    pdf: PDFDocument,
    pageNumber: number,
    subtype: string,
    rect: readonly number[] | null,
    sourceId?: string | null,
    ordinal?: number | null,
  ): PDFRef | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotation(pageNumber, subtype, rect, sourceId, ordinal)
    if (!annotation) return null
    const spec = annotation.get(PDFName.of('FS'))
    if (!spec) return null
    const copied = this.copier(pdf).copy(spec)
    if (copied instanceof PDFRef) return copied
    const dict = copied instanceof PDFDict ? copied : null
    return dict ? pdf.context.register(dict) : null
  }

  /**
   * The annotations of an imported page.
   *
   * The list tells the export whether a page can be written from the original
   * content of the source: a page whose annotations were not all recovered
   * keeps its image, because the image is the only complete picture of the
   * source page.
   */
  annotationsOf(pageNumber: number): readonly PDFDict[] {
    return this.annotationsByPage.get(pageNumber) ?? []
  }

  /**
   * Copy the optional content of the source document into the export.
   *
   * A document with layers draws its layers into the pages and remembers which
   * of them are shown. The groups and their state are copied, so a page that is
   * written from the original content shows the same layers as the source, and
   * a viewer still finds the layers of the source in its layers panel.
   */
  optionalContent(pdf: PDFDocument): boolean {
    const properties = safeDictDict(this.source.catalog, 'OCProperties')
    if (!properties) return false
    const groups = safeDictArray(properties, 'OCGs')
    if (!groups || groups.size() === 0) return false
    const copied = this.copier(pdf).copy(properties)
    if (!(copied instanceof PDFDict)) return false
    pdf.catalog.set(PDFName.of('OCProperties'), pdf.context.register(copied))
    return true
  }

  /**
   * The annotations of an imported page that appear on the page.
   *
   * A hidden annotation is not drawn, and a popup is the window of a note
   * instead of a mark on the page, so neither of them can be lost when the
   * page is written from the original content.
   */
  visibleAnnotationsOf(pageNumber: number): readonly PDFDict[] {
    return this.annotationsOf(pageNumber).filter(annotation => {
      const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
      if (subtype === 'Popup') return false
      return isPdfJsPaintedAnnotation(annotation, this.source)
    })
  }

  /**
   * The local geometry ordinal of every annotation in PDF.js' display list.
   *
   * The ordinal belongs to one subtype/rectangle tuple. The list follows the
   * source `/Annots` order; PDF.js moves widgets and popups as groups, but the
   * relative order inside either group is unchanged.
   */
  private displayOrdinalsOf(pageNumber: number): Map<PDFDict, number> {
    const result = new Map<PDFDict, number>()
    const occurrences = new Map<string, number>()
    for (const annotation of this.annotationsByPage.get(pageNumber) ?? []) {
      if (!isPdfJsDisplayAnnotation(annotation, this.source)) continue
      const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? ''
      const rect = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
      if (!rect) continue
      const key = `${subtype}|${annotationRectKey(rect)}`
      const ordinal = occurrences.get(key) ?? 0
      occurrences.set(key, ordinal + 1)
      result.set(annotation, ordinal)
    }
    return result
  }

  /**
   * The visible widgets of an imported page.
   *
   * A hidden widget is not part of the picture of the page, so it needs no
   * field in the export. Every other widget carries the appearance of its
   * control, so the page needs a real field for it before its content can be
   * written.
   */
  widgetsOf(pageNumber: number): readonly PDFDict[] {
    return this.visibleAnnotationsOf(pageNumber).filter(annotation =>
      annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'Widget')
  }

  /**
   * Resolve one durable deletion record to its source annotation.
   *
   * Exact identities never fall back to geometry. A legacy-geometry record is
   * accepted only when its subtype/rectangle tuple names one source object.
   */
  private resolveTombstone(
    pageNumber: number,
    entry: RecoveredPdfAnnotation,
  ): PDFDict | null {
    if (entry.identityState === 'malformed' || entry.identityState === 'missing') return null
    const sourceId = normalizePdfAnnotationId(entry.sourceId)
    if (entry.sourceId !== undefined) {
      if (!sourceId || !isCanonicalPdfAnnotationId(sourceId)) return null
      const annotation = this.annotationsBySourceId.get(sourceId)
      if (!annotation) return null
      const rect = entry.rect
      if (!rect || rect.length !== 4 ||
          !rect.every(value => typeof value === 'number' && Number.isFinite(value)) ||
          rect[2] <= rect[0] || rect[3] <= rect[1]) return null
      const subtype = entry.form ? 'Widget' : entry.subtype
      return this.annotationMatches(annotation, pageNumber, subtype, rect, entry.form)
        ? annotation
        : null
    }

    const rect = entry.rect
    if (!rect || rect.length !== 4 ||
        !rect.every(value => typeof value === 'number' && Number.isFinite(value)) ||
        rect[2] <= rect[0] || rect[3] <= rect[1]) return null
    const subtype = entry.form ? 'Widget' : entry.subtype
    const candidates = this.annotations.get(
      annotationKey(pageNumber, subtype, rect)) ?? []
    if (Number.isSafeInteger(entry.ordinal) && (entry.ordinal as number) >= 0) {
      const displayCandidates = candidates.filter(annotation =>
        isPdfJsDisplayAnnotation(annotation, this.source))
      return displayCandidates[entry.ordinal as number] ?? null
    }
    if (entry.identityState !== 'legacy-geometry') return null
    return candidates.length === 1 ? candidates[0] : null
  }

  /** Validate every live recovered identity before geometry can be used. */
  private resolveRecoveredIdentities(
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
  ): void {
    for (const entry of recovered) {
      if (entry.tombstone) continue
      if (entry.identityState === 'malformed' ||
          (entry.sourceId && !isCanonicalPdfAnnotationId(entry.sourceId))) {
        throw new Error(
          `PDF recovered annotation on page ${pageNumber} has an invalid source identity`,
        )
      }
      // A record without an exact identity is allowed only when it makes no
      // exact claim against the retained bytes. The source index can still
      // carry an otherwise unhandled annotation; an exact identity, however,
      // must resolve below or the export fails closed.
      if (entry.identityState === 'missing') continue
      const rect = entry.rect
      if (!rect || rect.length !== 4 ||
          !rect.every(value => typeof value === 'number' && Number.isFinite(value)) ||
          rect[2] <= rect[0] || rect[3] <= rect[1]) {
        throw new Error(
          `PDF recovered annotation on page ${pageNumber} has invalid source geometry`,
        )
      }
      const subtype = entry.form ? 'Widget' : entry.subtype
      if (entry.sourceId) {
        const annotation = this.annotationsBySourceId.get(entry.sourceId)
        if (!annotation ||
            !this.annotationMatches(annotation, pageNumber, subtype, rect, entry.form)) {
          throw new Error(
            `PDF recovered annotation identity on page ${pageNumber} disagrees with its subtype, form status or rectangle`,
          )
        }
        continue
      }
      const candidates = this.annotations.get(
        annotationKey(pageNumber, subtype, rect)) ?? []
      if (Number.isSafeInteger(entry.ordinal) && (entry.ordinal as number) >= 0) {
        const displayCandidates = candidates.filter(annotation =>
          isPdfJsDisplayAnnotation(annotation, this.source))
        if (!displayCandidates[entry.ordinal as number]) {
          throw new Error(
            `PDF recovered annotation identity on page ${pageNumber} cannot be resolved exactly`,
          )
        }
        continue
      }
      if (entry.identityState !== 'legacy-geometry' || candidates.length !== 1) {
        throw new Error(
          `PDF recovered annotation identity on page ${pageNumber} cannot be resolved exactly`,
        )
      }
    }
  }

  /** Resolve every deletion record and fail when one cannot be accounted for. */
  private resolveTombstones(
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
  ): Set<PDFDict> {
    this.resolveRecoveredIdentities(pageNumber, recovered)
    const resolved = new Set<PDFDict>()
    for (const entry of recovered) {
      if (!entry.tombstone) continue
      const annotation = this.resolveTombstone(pageNumber, entry)
      if (!annotation) {
        throw new Error(
          `PDF source annotation tombstone on page ${pageNumber} cannot be resolved exactly`,
        )
      }
      resolved.add(annotation)
    }
    return resolved
  }

  /**
   * The annotations of a page that the import did not recover.
   *
   * The content of a page does not hold its annotations, so an annotation that
   * the editor cannot write back would vanish from a page that is written from
   * the original content. The list tells the export which annotations have to
   * keep their appearance on the page.
   *
   * The recovered annotations are recognized by their subtype and by their
   * rectangle in the points of the source document, which the import keeps in
   * the layer metadata. Every recovered annotation covers one source
   * annotation, so two annotations that share a rectangle do not hide each
   * other.
   */
  unplacedAnnotations(
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
  ): readonly PDFDict[] {
    // A stable source identity is matched before geometry. Two annotations may
    // share a rectangle, and one annotation may become several recovered
    // marks; neither case may make one object hide another. Durable deletion
    // records are resolved separately so an unresolved record can never be
    // mistaken for an unrecovered source annotation.
    const handledTombstones = this.resolveTombstones(pageNumber, recovered)
    const liveRecovered = recovered.filter(entry => !entry.tombstone)
    const widgets = liveRecovered.filter(entry => entry.form).map(entry => ({
      ...entry, rect: annotationRectKey(entry.rect),
    }))
    const annotations = liveRecovered.filter(entry => !entry.form).map(entry => ({
      ...entry, rect: annotationRectKey(entry.rect),
    }))
    const unplaced: PDFDict[] = []
    const displayOrdinals = this.displayOrdinalsOf(pageNumber)
    for (const annotation of this.visibleAnnotationsOf(pageNumber)) {
      if (handledTombstones.has(annotation)) continue
      const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
      const rect = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
      // An annotation without a rectangle cannot be placed on the page.
      if (!rect) {
        if (subtype !== 'Widget') unplaced.push(annotation)
        continue
      }
      const key = annotationRectKey(rect)
      const ordinal = displayOrdinals.get(annotation) ?? 0
      const sourceId = normalizePdfAnnotationId(
        this.annotationRefs.get(annotation)?.toString())
      const pool = subtype === 'Widget' ? widgets : annotations
      let index = sourceId
        ? pool.findIndex(entry => normalizePdfAnnotationId(entry.sourceId) === sourceId &&
          (subtype === 'Widget' || !entry.subtype || entry.subtype === subtype))
        : -1
      if (index < 0) {
        // The stable identity of the source is preferred. When the recovered
        // object has no indirect-object identity, its local geometry ordinal
        // is the safe fallback. A plain geometry match is accepted only when
        // the tuple identifies one recovered object.
        const candidates = pool.filter(entry =>
          !normalizePdfAnnotationId(entry.sourceId) &&
          entry.rect === key &&
          (subtype === 'Widget' || !entry.subtype || entry.subtype === subtype))
        const ordinalCandidate = candidates.find(entry => entry.ordinal === ordinal)
        index = ordinalCandidate ? pool.indexOf(ordinalCandidate) : -1
        if (index < 0 && candidates.length === 1 && candidates[0].ordinal === undefined) {
          index = pool.indexOf(candidates[0])
        }
      }
      if (index < 0 && subtype === 'Widget') {
        // A legacy import that kept neither the identity nor the rectangle of a
        // widget is still accounted for when the name of its field matches.
        index = this.widgetEntryByName(pool, annotation)
      }
      if (index < 0) {
        unplaced.push(annotation)
        continue
      }
      pool.splice(index, 1)
    }
    return unplaced
  }

  /**
   * True when every visible widget of the page keeps its look.
   *
   * The appearance of a form control lives in its widget annotation. A widget
   * that the import recovered becomes a real field or keeps the appearance of
   * the imported control. A widget that the import could not recover, such as
   * a signed signature, keeps its look when its own appearance can be copied
   * onto the page, so the page does not have to fall back to its picture.
   */
  coveredWidgets(
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
  ): boolean {
    const handledTombstones = this.resolveTombstones(pageNumber, recovered)
    const pool = recovered.filter(entry => !entry.tombstone && entry.form).map(entry => ({
      ...entry, rect: annotationRectKey(entry.rect),
    }))
    const displayOrdinals = this.displayOrdinalsOf(pageNumber)
    for (const widget of this.widgetsOf(pageNumber)) {
      if (handledTombstones.has(widget)) continue
      const rect = pdfRectNumbers(widget.lookupMaybe(PDFName.of('Rect'), PDFArray))
      // A widget without a rectangle cannot be placed on the page.
      if (!rect) return false
      const key = annotationRectKey(rect)
      const ordinal = displayOrdinals.get(widget) ?? 0
      const sourceId = normalizePdfAnnotationId(
        this.annotationRefs.get(widget)?.toString())
      let index = sourceId
        ? pool.findIndex(entry => normalizePdfAnnotationId(entry.sourceId) === sourceId)
        : -1
      if (index < 0) {
        const candidates = pool.filter(entry =>
          !normalizePdfAnnotationId(entry.sourceId) && entry.rect === key)
        const ordinalCandidate = candidates.find(entry => entry.ordinal === ordinal)
        index = ordinalCandidate ? pool.indexOf(ordinalCandidate) : -1
        if (index < 0 && candidates.length === 1 && candidates[0].ordinal === undefined) {
          index = pool.indexOf(candidates[0])
        }
      }
      if (index < 0) {
        index = this.widgetEntryByName(pool, widget)
      }
      if (index < 0) {
        // A form control is semantic state, not only a painted appearance. An
        // unrecovered widget therefore cannot be declared safe merely because
        // its appearance stream could be copied.
        return false
      }
      pool.splice(index, 1)
    }
    return true
  }

  /**
   * True when every annotation that the import did not recover can keep its
   * look on the page.
   *
   * An annotation without an appearance stream has nothing that could be
   * drawn, so the page has to keep its image. A link paints nothing, so a link
   * that was not recovered costs a click and not a mark. An annotation that is
   * written back as an annotation of its own keeps its own appearance.
   */
  canPlaceAnnotations(
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
  ): boolean {
    return this.unplacedAnnotations(pageNumber, recovered)
      .every(annotation => {
        const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? ''
        // A link and a pop-up carry semantics that cannot be recreated from
        // the page raster. They must be recovered explicitly; silently
        // treating them as harmless would lose their destination or reply.
        if (subtype === 'Link' || subtype === 'Popup') return false
        if (isCarriedAnnotation(annotation)) {
          const rect = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
          return !!rect && rect.length === 4 && rect[2] > rect[0] && rect[3] > rect[1]
        }
        return this.appearanceBox(annotation) !== null
      })
  }

  /**
   * The box of the normal appearance of an annotation.
   *
   * The box is only returned when the appearance can be drawn at the place of
   * its annotation: an appearance with a transform of its own is painted in a
   * space this writer cannot place.
   */
  private appearanceBox(annotation: PDFDict): number[] | null {
    const stream = this.appearanceStream(annotation)
    if (!stream) return null
    const matrix = stream.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray)
    if (matrix && !isIdentityMatrix(matrix)) return null
    const box = stream.dict.lookupMaybe(PDFName.of('BBox'), PDFArray)
    if (!box || box.size() < 4) return null
    const values = [0, 1, 2, 3].map(index => box.lookupMaybe(index, PDFNumber)?.asNumber())
    if (values.some(value => value === undefined || !Number.isFinite(value))) return null
    if (values[2] === values[0] || values[3] === values[1]) return null
    return values as number[]
  }

  /** The stream of the normal appearance of an annotation. */
  private appearanceStream(annotation: PDFDict): PDFStream | null {
    const appearance = annotation.lookupMaybe(PDFName.of('AP'), PDFDict)
    const normal = appearance?.lookup(PDFName.of('N'))
    if (normal instanceof PDFStream) return normal
    if (normal instanceof PDFRef) {
      return this.source.context.lookupMaybe(normal, PDFStream) ?? null
    }
    return null
  }

  /** The area a source page shows, in the points of the source document. */
  private pageBox(page: PDFPage): SourcePageBox | null {
    const media = pdfRectNumbers(page.node.MediaBox())
    if (!media) return null
    const crop = pdfRectNumbers(page.node.CropBox())
    const box = crop ?? media
    const x0 = Math.max(media[0], box[0])
    const y0 = Math.max(media[1], box[1])
    const x1 = Math.min(media[2], box[2])
    const y1 = Math.min(media[3], box[3])
    if (!(x1 > x0 && y1 > y0)) return null
    const rotate = page.node.Rotate()?.asNumber() ?? 0
    const rotation = ((Math.round(rotate / 90) * 90) % 360 + 360) % 360
    return { x0, y0, x1, y1, rotation }
  }

  /** The decoded content streams of a source page, joined into one stream. */
  private decodeContents(page: PDFPage): Uint8Array | null {
    const raw = page.node.get(PDFName.of('Contents'))
    if (!raw) return null
    const contents = this.source.context.lookup(raw)
    const streams: PDFStream[] = []
    if (contents instanceof PDFArray) {
      for (let index = 0; index < contents.size(); index++) {
        const stream = this.source.context.lookupMaybe(contents.get(index), PDFStream)
        if (stream) streams.push(stream)
      }
    } else if (contents instanceof PDFStream) {
      streams.push(contents)
    }
    if (!streams.length) return null
    const parts: Uint8Array[] = []
    for (const stream of streams) {
      let bytes: Uint8Array
      try {
        bytes = stream instanceof PDFRawStream
          ? decodePDFRawStream(stream).decode()
          : stream.getContents()
      } catch {
        // A stream with an unsupported filter cannot be copied.
        return null
      }
      parts.push(bytes, Uint8Array.of(10))
    }
    let length = 0
    for (const part of parts) length += part.length
    const joined = new Uint8Array(length)
    let offset = 0
    for (const part of parts) {
      joined.set(part, offset)
      offset += part.length
    }
    return joined
  }

  /**
   * Copy the content of an imported page into the exported document.
   *
   * The content of the page becomes a form XObject, so the text, the vectors
   * and the images of the page stay real PDF objects: they can be selected,
   * searched, copied and edited instead of being a picture of the page. The
   * resources of the page travel with it, so the embedded fonts and images
   * are part of the export.
   *
   * The width and the height are the size of the exported page in points.
   * The rotation of the source page is baked into the matrix of the form, so
   * the exported page shows the page the way the source did.
   */
  pageContent(
    pdf: PDFDocument,
    pageNumber: number,
    width: number,
    height: number,
  ): PDFRef | null {
    const transform = this.pageTransform(pageNumber, width, height)
    if (!transform) return null
    const page = this.source.getPages()[pageNumber - 1]
    if (!page) return null
    const contents = this.decodeContents(page)
    if (!contents || !contents.length) return null
    const dict = {
      Type: 'XObject',
      Subtype: 'Form',
      FormType: 1,
      BBox: [transform.box.x0, transform.box.y0, transform.box.x1, transform.box.y1],
      Matrix: transform.matrix,
    }
    let resources: PDFDict | null = null
    try {
      resources = page.node.Resources() ?? null
    } catch {
      resources = null
    }
    const stream = pdf.context.flateStream(contents, dict)
    if (resources) {
      stream.dict.set(PDFName.of('Resources'), this.copier(pdf).copy(resources))
    }
    return pdf.context.register(stream)
  }

  /**
   * The matrix that maps the user space of a source page onto a page of the
   * export.
   *
   * The rotation of the source page is part of the matrix, and the horizontal
   * and the vertical scale are separate, because the raster of the import is
   * rounded to whole pixels and the exported page is therefore a little
   * smaller than the source page.
   */
  private pageTransform(
    pageNumber: number,
    width: number,
    height: number,
  ): { box: SourcePageBox; matrix: number[] } | null {
    if (!Number.isFinite(width) || !Number.isFinite(height) ||
        width <= 0 || height <= 0) return null
    const page = this.source.getPages()[pageNumber - 1]
    if (!page) return null
    let box: SourcePageBox | null = null
    try {
      box = this.pageBox(page)
    } catch {
      return null
    }
    if (!box) return null
    const viewWidth = box.x1 - box.x0
    const viewHeight = box.y1 - box.y0
    const rotated = box.rotation === 90 || box.rotation === 270
    const scaleX = (rotated ? height : width) / viewWidth
    const scaleY = (rotated ? width : height) / viewHeight
    if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY) ||
        scaleX <= 0 || scaleY <= 0) return null
    return { box, matrix: pageContentMatrix(box, scaleX, scaleY) }
  }

  /**
   * The appearances of the annotations of a page that the import did not
   * recover.
   *
   * The content of a page does not hold its annotations, so an annotation that
   * the editor cannot write back would vanish from a page that is written from
   * the original content. The appearance of every such annotation is copied
   * instead, and a matrix that puts the box of the appearance onto the place
   * of the annotation is returned, so the mark stays where the source showed
   * it. An annotation that is written back as an annotation of its own keeps
   * its appearance, so it is not drawn a second time here.
   */
  staticAppearances(
    pdf: PDFDocument,
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
    width: number,
    height: number,
  ): StaticPdfAppearance[] {
    const transform = this.pageTransform(pageNumber, width, height)
    if (!transform) return []
    const matrix = transform.matrix
    const result: StaticPdfAppearance[] = []
    for (const annotation of this.unplacedAnnotations(pageNumber, recovered)) {
      if (isCarriedAnnotation(annotation)) continue
      const rect = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
      if (!rect) continue
      const appearanceBox = this.appearanceBox(annotation)
      if (!appearanceBox) continue
      const appearance = this.copyAppearance(pdf, annotation, pageNumber)
      if (!appearance) continue
      const target = mappedRect(matrix, rect)
      if (!target) continue
      const targetWidth = target[2] - target[0]
      const targetHeight = target[3] - target[1]
      if (!(targetWidth > 0 && targetHeight > 0)) continue
      // The box of the appearance is put onto the rectangle of the annotation,
      // which is how a viewer draws an appearance.
      const widthScale = targetWidth / (appearanceBox[2] - appearanceBox[0])
      const heightScale = targetHeight / (appearanceBox[3] - appearanceBox[1])
      const offsetX = target[0] - appearanceBox[0] * widthScale
      const offsetY = target[1] - appearanceBox[1] * heightScale
      if (!Number.isFinite(widthScale) || !Number.isFinite(heightScale) ||
          !Number.isFinite(offsetX) || !Number.isFinite(offsetY)) continue
      result.push({
        appearance,
        matrix: [widthScale, 0, 0, heightScale, offsetX, offsetY],
      })
    }
    return result
  }

  /**
   * The annotations of a page that the editor cannot edit but can carry over.
   *
   * A multimedia annotation, a redaction or a printer mark has no editable
   * form in the editor, but the annotation itself can be written into the
   * export: the dictionary of the source is copied and its rectangle is moved
   * onto the page of the export. The annotation keeps its own appearance, its
   * action, its dates and the media it points at.
   *
   * The scripts of an annotation only run inside a reader, so they are written
   * back when the caller asks for the scripts of the document.
   *
   * A jump of the annotation is rebuilt against the pages of the export, so it
   * points at a page of the export and not at a page of the source.
   */
  carriedAnnotations(
    pdf: PDFDocument,
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
    width: number,
    height: number,
    pages: ReadonlyMap<number, PDFPage>,
    keepScripts = false,
  ): PdfCarriedAnnotation[] {
    this.assertPopupCompleteness(pageNumber, recovered)
    const transform = this.pageTransform(pageNumber, width, height)
    const unplaced = this.unplacedAnnotations(pageNumber, recovered)
    if (!transform) {
      if (unplaced.length) {
        throw new Error(
          `PDF source annotations on page ${pageNumber} cannot be placed without a valid page transform`,
        )
      }
      return []
    }
    const copier = this.copier(pdf)
    const carried: PdfCarriedAnnotation[] = []
    for (const annotation of unplaced) {
      const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() ?? ''
      if (subtype === 'Link' || subtype === 'Popup' || subtype === 'Widget') {
        throw new Error(
          `PDF source ${subtype || 'annotation'} on page ${pageNumber} was not recovered and cannot be carried safely`,
        )
      }
      if (!isCarriedAnnotation(annotation)) continue
      const rect = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
      if (!rect) {
        throw new Error(
          `PDF source annotation on page ${pageNumber} has no valid rectangle and cannot be carried safely`,
        )
      }
      const target = mappedRect(transform.matrix, rect)
      if (!target) {
        throw new Error(
          `PDF source annotation on page ${pageNumber} cannot be placed on the exported page`,
        )
      }
      const copied = pdf.context.obj({})
      for (const [key, value] of annotation.entries()) {
        const name = key.toString()
        // The page of the source is not copied: the annotation belongs to the
        // page of the export now. The number of the marked content of the
        // source is not copied either, because the structure tree of the
        // export does not know it.
        if (name === '/P' || name === '/StructParent' || name === '/IRT') continue
        if (name === '/A' || name === '/AA') {
          // The action of the annotation may run a script, so it is copied
          // without its scripts unless the caller asks for them.
          const action = this.copyAction(pdf, value, pages, keepScripts)
          if (action) copied.set(key, action)
          continue
        }
        copied.set(key, copier.copy(value))
      }
      copied.set(PDFName.of('Rect'), pdf.context.obj(target))
      const sourceRef = this.annotationRefs.get(annotation)?.toString() ?? null
      const reply = this.replyOf(annotation)
      const ref = pdf.context.register(copied)
      // The annotation of the export stands for the annotation of the source,
      // so a reply that answers it finds its parent.
      if (sourceRef) this.rememberWritten(pdf, sourceRef, ref)
      if (reply) this.deferReply(pdf, copied, reply)
      carried.push({
        dict: copied,
        ref,
        rect: target,
        sourceRef,
        structParent: annotationStructParent(annotation),
      })
    }
    return carried
  }

  /**
   * Copy the action of an annotation into the export.
   *
   * An action may chain other actions through `/Next`. A JavaScript action is
   * left out and the chain that follows it takes its place, so the action after
   * it still runs. The script itself never reaches the export.
   *
   * A jump to a page is rebuilt: the page of the source is replaced by the page
   * of the export and the coordinates of the destination are moved with it. A
   * jump to a page that is not part of the export is left out, so the export
   * never points at a page it does not have and the page of the source never
   * travels into the export.
   *
   * The additional actions of an annotation are a dictionary of events, and
   * every event holds an action.
   */
  private copyAction(
    pdf: PDFDocument,
    value: PDFObject,
    pages: ReadonlyMap<number, PDFPage>,
    keepScripts: boolean,
    depth = 0,
  ): PDFObject | null {
    if (depth > 16) return null
    const copier = this.copier(pdf)
    // The additional actions of an annotation: a dictionary of events.
    if (value instanceof PDFRef || value instanceof PDFDict) {
      const dict = resolvePdfDict(this.source, value)
      if (dict && !isPdfAction(this.source, dict)) {
        const events = pdf.context.obj({})
        for (const [key, entry] of dict.entries()) {
          const copied = this.copyAction(pdf, entry, pages, keepScripts, depth + 1)
          if (copied) events.set(key, copied)
        }
        return events.keys().length ? pdf.context.register(events) : null
      }
    }
    if (value instanceof PDFArray) {
      const list: PDFObject[] = []
      for (const entry of value.asArray()) {
        const copied = this.copyAction(pdf, entry, pages, keepScripts, depth + 1)
        if (copied) list.push(copied)
      }
      return list.length ? pdf.context.obj(list) : null
    }
    const dict = resolvePdfDict(this.source, value)
    if (!dict) return null
    const type = pdfActionType(this.source, dict)
    const rawNext = dict.get(PDFName.of('Next'))
    const next = rawNext
      ? this.copyAction(pdf, rawNext, pages, keepScripts, depth + 1)
      : null
    // A script runs inside the reader, so it is only copied when the caller
    // asks for the scripts of the document.
    if (type === 'JavaScript' && !keepScripts) return next
    // A web address is only copied when its scheme is an ordinary one, so a
    // document cannot reach outside the reader through it.
    if (type === 'URI') {
      const uri = dict.lookupMaybe(PDFName.of('URI'), PDFString)
      if (!safePdfLinkUrl(uri?.decodeText() ?? '')) return next
    }
    const action = pdf.context.obj({})
    for (const [key, entry] of dict.entries()) {
      const name = key.toString()
      if (name === '/Next') continue
      // The destination of a jump is rebuilt below, so it is not copied here:
      // it would drag the page of the source into the export.
      if (name === '/D' && type === 'GoTo') continue
      action.set(key, copier.copy(entry))
    }
    if (type === 'GoTo') {
      const destination = this.remapActionDestination(pdf, dict, pages)
      // A jump to a page that is not part of the export is left out.
      if (!destination) return next
      action.set(PDFName.of('D'), destination)
    }
    if (next) action.set(PDFName.of('Next'), next)
    return pdf.context.register(action)
  }

  /**
   * Rebuild the destination of a jump of an annotation.
   *
   * The destination names a page of the source, so the page of the export is
   * written instead and the coordinates of the destination are moved with it.
   * A named destination is resolved first, so the jump keeps working even when
   * the name is not written back into the export.
   */
  private remapActionDestination(
    pdf: PDFDocument,
    action: PDFDict,
    pages: ReadonlyMap<number, PDFPage>,
  ): PDFObject | null {
    const raw = action.get(PDFName.of('D'))
    if (!raw) return null
    const array = pdfDestinationArray(this.source, raw)
    if (array) return this.remapDestination(pdf, array, pages)
    // A destination that names no page keeps its name: the export writes the
    // named destinations of the source back, so the name may still find its
    // page.
    const value = raw instanceof PDFRef ? this.source.context.lookup(raw) : raw
    if (value instanceof PDFName) return PDFName.of(value.decodeText())
    if (value instanceof PDFString) return PDFString.of(value.decodeText())
    return null
  }

  /**
   * Copy the embedded files of the document into the exported document.
   *
   * The files are listed in the catalog under `/Names /EmbeddedFiles`, which is
   * where a viewer shows the attachments of a PDF. The names of the tree are
   * kept, and every file specification is copied with its file.
   *
   * The media of a multimedia annotation belongs to the document as well, so it
   * is listed with the files when the source does not list it already.
   */
  embeddedFiles(pdf: PDFDocument): number {
    const entries: Array<[string, PDFObject]> = []
    const names = this.source.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
    const tree = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
    if (tree) {
      const collect = (node: PDFDict, depth: number): void => {
        if (depth > 16 || entries.length >= 512) return
        const list = node.lookupMaybe(PDFName.of('Names'), PDFArray)
        if (list) {
          for (let index = 0; index + 1 < list.size() && entries.length < 512; index += 2) {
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
          const kid = this.source.context.lookupMaybe(kids.get(index), PDFDict)
          if (kid) collect(kid, depth + 1)
        }
      }
      collect(tree, 0)
    }
    this.collectMediaAssets(entries)
    if (!entries.length) return 0
    // The names of a name tree are sorted, so the files are listed in the order
    // of their names.
    entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    const copier = this.copier(pdf)
    const list: PDFObject[] = []
    for (const [name, value] of entries) {
      const copied = copier.copy(value)
      list.push(PDFString.of(name), copied)
    }
    const root = pdf.context.obj({ Names: pdf.context.obj(list) })
    const catalogNames = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
    if (catalogNames) {
      catalogNames.set(PDFName.of('EmbeddedFiles'), pdf.context.register(root))
    } else {
      pdf.catalog.set(PDFName.of('Names'), pdf.context.obj({
        EmbeddedFiles: pdf.context.register(root),
      }))
    }
    return entries.length
  }

  /**
   * The files of the multimedia annotations of the source.
   *
   * A multimedia annotation holds its media in a list of assets. The files are
   * part of the document, so they are listed with the embedded files and a
   * reader finds them in its attachment panel.
   */
  private collectMediaAssets(entries: Array<[string, PDFObject]>): void {
    const names = new Set(entries.map(entry => entry[0]))
    for (const annotations of this.annotationsByPage.values()) {
      for (const annotation of annotations) {
        const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
        if (subtype !== 'RichMedia') continue
        const content = safeDictDict(annotation, 'RichMediaContent')
        const assets = content ? safeDictDict(content, 'Assets') : null
        const list = assets ? safeDictArray(assets, 'Names') : null
        if (!list) continue
        for (let index = 0; index + 1 < list.size() && entries.length < 512; index += 2) {
          const name = list.get(index)
          const value = list.get(index + 1)
          if (!(name instanceof PDFString) && !(name instanceof PDFHexString)) continue
          const text = name.decodeText().replace(/[\u0000-\u001f\u007f]/g, '').trim()
          if (!text || text.length > 512 || names.has(text)) continue
          names.add(text)
          entries.push([text, value])
        }
      }
    }
  }

  /**
   * Copy the additional actions of the source document into the export.
   *
   * The catalog of a document may carry actions that run when the document is
   * closed, saved or printed. They are scripts that run inside the reader, so
   * they are only copied when the caller asks for them.
   *
   * A jump of such an action is rebuilt, so it points at a page of the export
   * and never at a page of the source.
   */
  documentActions(
    pdf: PDFDocument,
    pages: ReadonlyMap<number, PDFPage>,
  ): boolean {
    const actions = this.source.catalog.lookupMaybe(PDFName.of('AA'), PDFDict)
    if (!actions) return false
    const copied = this.copyAction(pdf, actions, pages, true)
    if (!copied) return false
    pdf.catalog.set(PDFName.of('AA'), copied)
    return true
  }

  /**
   * Copy the document-level JavaScript of the source into the export.
   *
   * The scripts of a document live in the name tree of the catalog, where a
   * reader finds them. They run inside the reader, so they are only copied
   * when the caller asks for them.
   *
   * A script may chain other actions through `/Next`, and a jump of such a
   * chain is rebuilt, so it points at a page of the export.
   */
  documentScripts(
    pdf: PDFDocument,
    pages: ReadonlyMap<number, PDFPage>,
  ): number {
    const names = this.source.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
    const tree = names?.lookupMaybe(PDFName.of('JavaScript'), PDFDict)
    if (!tree) return 0
    const entries: Array<[string, PDFObject]> = []
    const collect = (node: PDFDict, depth: number): void => {
      if (depth > 16 || entries.length >= 512) return
      const list = node.lookupMaybe(PDFName.of('Names'), PDFArray)
      if (list) {
        for (let index = 0; index + 1 < list.size() && entries.length < 512; index += 2) {
          const name = list.get(index)
          const value = list.get(index + 1)
          if (!(name instanceof PDFString) && !(name instanceof PDFHexString)) continue
          const text = name.decodeText().replace(/[\u0000-\u001f\u007f]/g, '').trim()
          if (!text || text.length > 512) continue
          const action = this.copyAction(pdf, value, pages, true)
          if (!action) continue
          entries.push([text, action])
        }
      }
      const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray)
      if (!kids) return
      for (let index = 0; index < Math.min(kids.size(), 64); index++) {
        const kid = this.source.context.lookupMaybe(kids.get(index), PDFDict)
        if (kid) collect(kid, depth + 1)
      }
    }
    collect(tree, 0)
    if (!entries.length) return 0
    const list: PDFObject[] = []
    for (const [name, value] of entries) {
      list.push(PDFString.of(name), value)
    }
    const root = pdf.context.obj({ Names: pdf.context.obj(list) })
    const catalogNames = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
    if (catalogNames) {
      catalogNames.set(PDFName.of('JavaScript'), pdf.context.register(root))
    } else {
      pdf.catalog.set(PDFName.of('Names'), pdf.context.obj({
        JavaScript: pdf.context.register(root),
      }))
    }
    return entries.length
  }

  /**
   * Copy the output intents of the source document into the export.
   *
   * An output intent names the color profile a document was prepared for, so a
   * reader shows the colors of the source the way the author intended. A PDF/A
   * file needs one, so the export keeps it as well.
   */
  outputIntents(pdf: PDFDocument): number {
    const intents = this.source.catalog.lookupMaybe(PDFName.of('OutputIntents'), PDFArray)
    if (!intents || intents.size() === 0) return 0
    const copier = this.copier(pdf)
    const list: PDFObject[] = []
    for (let index = 0; index < intents.size(); index++) {
      const copied = copier.copy(intents.get(index))
      if (copied) list.push(copied)
    }
    if (!list.length) return 0
    pdf.catalog.set(PDFName.of('OutputIntents'), pdf.context.obj(list))
    return list.length
  }

  /**
   * Copy the associated files of the source document into the export.
   *
   * A document may name the files that belong to it, such as the model behind
   * a three-dimensional annotation or the sheet behind a table. They live in
   * the catalog under `/AF`, and every file travels with its own content.
   *
   * A file that the document also lists among its attachments is the same
   * object in the export, so it is never stored twice.
   */
  associatedFiles(pdf: PDFDocument): number {
    const raw = this.source.catalog.get(PDFName.of('AF'))
    if (!raw) return 0
    const value = resolvePdfValue(this.source, raw)
    const specs: PDFObject[] = []
    if (value instanceof PDFArray) {
      for (const entry of value.asArray()) {
        if (specs.length >= 256) break
        const spec = resolvePdfValue(this.source, entry)
        if (spec instanceof PDFDict) specs.push(entry)
      }
    } else if (value instanceof PDFDict) {
      specs.push(raw)
    }
    if (!specs.length) return 0
    const copier = this.copier(pdf)
    const list = specs.map(spec => copier.copy(spec))
    pdf.catalog.set(PDFName.of('AF'), pdf.context.obj(list))
    return list.length
  }

  /**
   * Copy the open action of the source document into the export.
   *
   * The open action tells a viewer where the document opens. Only a jump to a
   * page is carried over: a script or a file would run or open something the
   * export must not bring along. The page of the destination is remapped to
   * the page of the export, and its coordinates are moved with it.
   */
  openAction(
    pdf: PDFDocument,
    pages: ReadonlyMap<number, PDFPage>,
  ): boolean {
    const raw = this.source.catalog.get(PDFName.of('OpenAction'))
    if (!raw) return false
    const copier = this.copier(pdf)
    const action = raw instanceof PDFRef ? this.source.context.lookup(raw) : raw
    // A named destination: the export writes the named destinations of the
    // source back, so the name still finds its page.
    if (action instanceof PDFName || action instanceof PDFString) {
      pdf.catalog.set(PDFName.of('OpenAction'), copier.copy(action))
      return true
    }
    if (action instanceof PDFArray) {
      const destination = this.remapDestination(pdf, action, pages)
      if (!destination) return false
      pdf.catalog.set(PDFName.of('OpenAction'), destination)
      return true
    }
    if (action instanceof PDFDict) {
      // Only a jump to a page is safe to carry over.
      if (action.get(PDFName.of('S'))?.toString() !== '/GoTo') return false
      const rawDestination = action.get(PDFName.of('D'))
      const array = rawDestination instanceof PDFRef
        ? this.source.context.lookupMaybe(rawDestination, PDFArray)
        : rawDestination
      if (!(array instanceof PDFArray)) return false
      const destination = this.remapDestination(pdf, array, pages)
      if (!destination) return false
      const copied = copier.copy(action)
      if (!(copied instanceof PDFDict)) return false
      copied.set(PDFName.of('D'), destination)
      pdf.catalog.set(PDFName.of('OpenAction'), copied)
      return true
    }
    return false
  }

  /**
   * Rebuild a destination of the source document for the exported document.
   *
   * The destination names a page of the source, so the page of the export is
   * written instead. The coordinates of the destination live in the user space
   * of the source page, so they are mapped onto the exported page with the
   * matrix of the page.
   */
  private remapDestination(
    pdf: PDFDocument,
    array: PDFArray,
    pages: ReadonlyMap<number, PDFPage>,
  ): PDFArray | null {
    if (array.size() < 1) return null
    const first = array.get(0)
    let pageNumber: number | null = null
    if (first instanceof PDFRef) {
      pageNumber = this.pageNumberOf(first)
    } else if (first instanceof PDFNumber) {
      const value = first.asNumber()
      // A number in a destination is the index of a page of the document.
      pageNumber = Number.isSafeInteger(value) && value >= 0 ? value + 1 : null
    }
    if (pageNumber === null) return null
    const target = pages.get(pageNumber)
    if (!target) return null
    const copier = this.copier(pdf)
    const rest = array.asArray().slice(1)
    const transform = this.pageTransform(pageNumber, target.getWidth(), target.getHeight())
    if (transform) this.remapDestinationCoordinates(pdf, rest, transform.matrix)
    return pdf.context.obj([
      target.ref,
      ...rest.map(value => copier.copy(value)),
    ])
  }

  /**
   * Move the coordinates of a destination onto the exported page.
   *
   * The coordinates live in the user space of the source page, so they are
   * mapped with the matrix of the page. Every kind of destination has its own
   * coordinates: `/XYZ` names a point of the page, `/FitH` and `/FitV` name
   * one coordinate and `/FitR` names a rectangle.
   */
  private remapDestinationCoordinates(
    pdf: PDFDocument,
    rest: PDFObject[],
    matrix: readonly number[],
  ): void {
    const type = rest[0] instanceof PDFName ? rest[0].decodeText() : null
    if (!type) return
    const [a, b, c, d, e, f] = matrix
    const point = (x: number, y: number): [number, number] => [
      a * x + c * y + e, b * x + d * y + f,
    ]
    const number = (value: PDFObject | undefined): number | null =>
      value instanceof PDFNumber && Number.isFinite(value.asNumber()) ? value.asNumber() : null
    if (type === 'XYZ') {
      // A destination of the form /XYZ names the point of the page that is put
      // in the top left corner of the view.
      const x = number(rest[1])
      const y = number(rest[2])
      if (x === null || y === null) return
      const [mappedX, mappedY] = point(x, y)
      rest[1] = pdf.context.obj(mappedX)
      rest[2] = pdf.context.obj(mappedY)
      return
    }
    if (type === 'FitH') {
      const y = number(rest[1])
      if (y === null) return
      rest[1] = pdf.context.obj(point(0, y)[1])
      return
    }
    if (type === 'FitV') {
      const x = number(rest[1])
      if (x === null) return
      rest[1] = pdf.context.obj(point(x, 0)[0])
      return
    }
    if (type === 'FitR') {
      const values = [rest[1], rest[2], rest[3], rest[4]].map(number)
      if (values.some(value => value === null)) return
      const [left, bottom, right, top] = values as number[]
      const [x0, y0] = point(left, bottom)
      const [x1, y1] = point(right, top)
      rest[1] = pdf.context.obj(Math.min(x0, x1))
      rest[2] = pdf.context.obj(Math.min(y0, y1))
      rest[3] = pdf.context.obj(Math.max(x0, x1))
      rest[4] = pdf.context.obj(Math.max(y0, y1))
    }
  }

  /** The number of the page of the source document that a reference names. */
  private pageNumberOf(ref: PDFRef): number | null {
    const key = ref.toString()
    for (const [index, page] of this.source.getPages().entries()) {
      if (page.ref.toString() === key) return index + 1
    }
    return null
  }

  /**
   * Copy the extras of a source page into the exported page.
   *
   * The transition, the display duration and the thumbnail describe how a page
   * is shown. They are copied into the page of the export, so a presentation
   * keeps its effects and a viewer still finds the picture of the page.
   */
  pageExtras(
    pdf: PDFDocument,
    pageNumber: number,
    target: PDFPage,
  ): { transitions: number; thumbnails: number } {
    const page = this.source.getPages()[pageNumber - 1]
    if (!page) return { transitions: 0, thumbnails: 0 }
    let transitions = 0
    let thumbnails = 0
    const copier = this.copier(pdf)
    const transition = page.node.get(PDFName.of('Trans'))
    if (transition) {
      const value = transition instanceof PDFRef
        ? this.source.context.lookup(transition)
        : transition
      if (value instanceof PDFArray || value instanceof PDFDict) {
        target.node.set(PDFName.of('Trans'), copier.copy(value))
        transitions++
      }
    }
    const duration = page.node.get(PDFName.of('Dur'))
    if (duration) {
      const value = duration instanceof PDFRef
        ? this.source.context.lookup(duration)
        : duration
      if (value instanceof PDFNumber) {
        target.node.set(PDFName.of('Dur'), copier.copy(value))
        transitions++
      }
    }
    const thumbnail = page.node.get(PDFName.of('Thumb'))
    if (thumbnail) {
      const value = thumbnail instanceof PDFRef
        ? this.source.context.lookup(thumbnail)
        : thumbnail
      if (value instanceof PDFStream) {
        target.node.set(PDFName.of('Thumb'), copier.copy(value))
        thumbnails++
      } else if (value instanceof PDFDict) {
        // The thumbnail may also be the picture itself, written as a
        // dictionary of an image.
        const copied = copyPdfPlainValue(pdf, this.source, value)
        if (copied) {
          target.node.set(PDFName.of('Thumb'), copied)
          thumbnails++
        }
      }
    }
    return { transitions, thumbnails }
  }

  /**
   * Copy the settings of a source page into the exported page.
   *
   * A page carries more than its content: it says how it is shown (the tabs of
   * the user interface, the preferred zoom, the viewport), when it was changed
   * and what the program that wrote it kept in its private data. Those
   * settings are copied into the page of the export, so the page of the export
   * is described the same way as the page of the source.
   *
   * The private data is application specific, so only the plain values of it
   * are copied: a value that points at a page of the source is left out,
   * because copying it would bring the source into the export.
   */
  pageSettings(pdf: PDFDocument, pageNumber: number, target: PDFPage): number {
    const page = this.source.getPages()[pageNumber - 1]
    if (!page) return 0
    let copied = 0
    const copier = this.copier(pdf)
    // The entries that hold a name, a number or a text.
    for (const name of ['Tabs', 'LastModified', 'PZ', 'TemplateInstantiated']) {
      const value = page.node.get(PDFName.of(name))
      if (!value) continue
      const resolved = value instanceof PDFRef
        ? this.source.context.lookup(value)
        : value
      if (resolved instanceof PDFName || resolved instanceof PDFNumber ||
          resolved instanceof PDFString || resolved instanceof PDFHexString) {
        target.node.set(PDFName.of(name), copier.copy(resolved))
        copied++
      }
    }
    // The entries that hold the plain data of the program that wrote the
    // document: the private data, the viewport, the separation information and
    // the steps of a presentation.
    for (const name of ['PieceInfo', 'VP', 'SeparationInfo', 'BoxColorInfo', 'PresSteps']) {
      const value = page.node.get(PDFName.of(name))
      if (!value) continue
      const setting = copyPdfPlainValue(pdf, this.source, value)
      if (setting) {
        target.node.set(PDFName.of(name), setting)
        copied++
      }
    }
    copied += this.copyPageGroup(pdf, page, target)
    copied += this.copyPageMetadata(pdf, page, target)
    copied += this.copyPageAssociatedFiles(pdf, page, target)
    copied += this.copyPageBoxes(pageNumber, target)
    return copied
  }

  /**
   * Copy the boxes of a source page into the exported page.
   *
   * The area a page shows is the cut box of the source, so the media box of
   * the export is that area. The other boxes of the source say where the bleed,
   * the trim and the art of the page are, and a printer needs them, so they are
   * moved onto the page of the export with the matrix of the page.
   */
  private copyPageBoxes(pageNumber: number, target: PDFPage): number {
    const page = this.source.getPages()[pageNumber - 1]
    if (!page) return 0
    const transform = this.pageTransform(pageNumber, target.getWidth(), target.getHeight())
    if (!transform) return 0
    let copied = 0
    for (const name of ['BleedBox', 'TrimBox', 'ArtBox']) {
      const raw = page.node.get(PDFName.of(name))
      const value = raw instanceof PDFRef ? this.source.context.lookup(raw) : raw
      if (!(value instanceof PDFArray)) continue
      const rect = pdfRectNumbers(value)
      if (!rect) continue
      const mapped = mappedRect(transform.matrix, rect)
      if (!mapped) continue
      target.node.set(PDFName.of(name), target.doc.context.obj(mapped))
      copied++
    }
    return copied
  }

  /**
   * Copy the additional actions of a source page into the exported page.
   *
   * The actions of a page are scripts that run inside the reader when the page
   * is opened, closed or printed. They are only copied when the caller asks
   * for them, because a script runs without asking the reader first.
   *
   * A jump of such an action is rebuilt, so it points at a page of the export
   * and never at a page of the source.
   */
  pageActions(
    pdf: PDFDocument,
    pageNumber: number,
    target: PDFPage,
    pages: ReadonlyMap<number, PDFPage>,
  ): boolean {
    const page = this.source.getPages()[pageNumber - 1]
    if (!page) return false
    const actions = page.node.get(PDFName.of('AA'))
    if (!actions) return false
    const value = actions instanceof PDFRef ? this.source.context.lookup(actions) : actions
    if (!(value instanceof PDFDict)) return false
    const copied = this.copyAction(pdf, value, pages, true)
    if (!copied) return false
    target.node.set(PDFName.of('AA'), copied)
    return true
  }

  /**
   * Copy the transparency group of a source page into the exported page.
   *
   * The group says how the content of the page blends with what is behind it.
   * The color space of the group may name a color space of the resources of the
   * page, so that color space travels with the group.
   */
  private copyPageGroup(pdf: PDFDocument, page: PDFPage, target: PDFPage): number {
    const group = page.node.get(PDFName.of('Group'))
    if (!group) return 0
    const value = group instanceof PDFRef ? this.source.context.lookup(group) : group
    if (!(value instanceof PDFDict)) return 0
    const copied = copyPdfPlainValue(pdf, this.source, value)
    if (!(copied instanceof PDFDict)) return 0
    // The color space of the group is a device color space or the name of one
    // of the resources of the page.
    const space = copied.get(PDFName.of('CS'))
    if (space instanceof PDFName) {
      const name = space.decodeText()
      if (!DEVICE_COLOR_SPACES.has(name)) {
        const resource = this.pageColorSpace(page, name)
        if (!resource) {
          // A color space that cannot be found would leave the group
          // unreadable, so it is left out and the group keeps its default.
          copied.delete(PDFName.of('CS'))
        } else {
          this.addPageColorSpace(pdf, target, name, resource)
        }
      }
    }
    target.node.set(PDFName.of('Group'), copied)
    return 1
  }

  /** The color space of the resources of a source page. */
  private pageColorSpace(page: PDFPage, name: string): PDFObject | null {
    const resources = page.node.Resources()
    if (!resources) return null
    const spaces = resources.lookupMaybe(PDFName.of('ColorSpace'), PDFDict)
    if (!spaces) return null
    const value = spaces.get(PDFName.of(name))
    if (!value) return null
    return resolvePdfValue(this.source, value)
  }

  /** Make a color space of a source page available to the exported page. */
  private addPageColorSpace(
    pdf: PDFDocument,
    target: PDFPage,
    name: string,
    value: PDFObject,
  ): void {
    let resources = target.node.Resources()
    if (!resources) {
      resources = pdf.context.obj({})
      target.node.set(PDFName.of('Resources'), resources)
    }
    let spaces = resources.lookupMaybe(PDFName.of('ColorSpace'), PDFDict)
    if (!spaces) {
      spaces = pdf.context.obj({})
      resources.set(PDFName.of('ColorSpace'), spaces)
    }
    if (spaces.has(PDFName.of(name))) return
    spaces.set(PDFName.of(name), this.copier(pdf).copy(value))
  }

  /**
   * Copy the XMP packet of a source page into the exported page.
   *
   * A page may carry its own packet with the properties of the page, such as
   * the name of the template it was made from.
   */
  private copyPageMetadata(pdf: PDFDocument, page: PDFPage, target: PDFPage): number {
    const packet = page.node.get(PDFName.of('Metadata'))
    if (!packet) return 0
    const value = packet instanceof PDFRef ? this.source.context.lookup(packet) : packet
    if (!(value instanceof PDFStream)) return 0
    const copier = this.copier(pdf)
    const copied = copier.copy(value)
    target.node.set(PDFName.of('Metadata'),
      copied instanceof PDFStream ? pdf.context.register(copied) : copied)
    return 1
  }

  /**
   * Copy the files that belong to a source page into the exported page.
   *
   * A page may name the files that belong to it, such as the model behind a
   * three-dimensional annotation. They live in the page under `/AF`, and every
   * file travels with its own content.
   */
  private copyPageAssociatedFiles(pdf: PDFDocument, page: PDFPage, target: PDFPage): number {
    const raw = page.node.get(PDFName.of('AF'))
    if (!raw) return 0
    const value = resolvePdfValue(this.source, raw)
    const specs: PDFObject[] = []
    if (value instanceof PDFArray) {
      for (const entry of value.asArray()) {
        if (specs.length >= 256) break
        const spec = resolvePdfValue(this.source, entry)
        if (spec instanceof PDFDict) specs.push(entry)
      }
    } else if (value instanceof PDFDict) {
      specs.push(raw)
    }
    if (!specs.length) return 0
    const copier = this.copier(pdf)
    target.node.set(PDFName.of('AF'), pdf.context.obj(specs.map(spec => copier.copy(spec))))
    return specs.length
  }

  /**
   * The calculation order of the form of the source document.
   *
   * A form may name the order in which its fields are calculated when the
   * document is opened or when a value changes. The names of the fields are
   * read from the source, so the export can point the order at the fields it
   * registers again.
   */
  calculationOrder(): string[] {
    return pdfCalculationOrder(this.source)
  }

  /**
   * The document information of the source document.
   *
   * A PDF carries a title, an author, a subject, keywords and the name of the
   * program that created it. The export keeps them, so an imported document
   * does not lose its identity on the way out. The producer is not copied: the
   * export is a new file, so the program that wrote it stays the producer.
   */
  documentInfo(): PdfMetadata {
    const info: PdfMetadata = {}
    // A malformed information dictionary must not break the export, so every
    // value is read on its own.
    const read = <T>(read: () => T): T | undefined => {
      try {
        return read()
      } catch {
        return undefined
      }
    }
    const title = read(() => this.source.getTitle())
    if (title) info.title = title
    const author = read(() => this.source.getAuthor())
    if (author) info.author = author
    const subject = read(() => this.source.getSubject())
    if (subject) info.subject = subject
    const keywords = read(() => keywordsOf(this.source))
    if (keywords?.length) info.keywords = keywords
    const creator = read(() => this.source.getCreator())
    if (creator) info.creator = creator
    const created = read(() => this.source.getCreationDate())
    if (created) info.creationDate = created
    return info
  }

  /**
   * Copy the extensions of the source document into the export.
   *
   * A document may name the extensions it uses, for example the extension of a
   * producer that stores its own data in the file. The list belongs to the
   * document, so it is copied into the export.
   *
   * The entries are copied as plain values: a value that points at an object of
   * the source is left out, because copying it would bring the source into the
   * export.
   */
  extensions(pdf: PDFDocument): number {
    const list = this.source.catalog.lookupMaybe(PDFName.of('Extensions'), PDFArray)
    if (!list || list.size() < 1 || list.size() > 64) return 0
    const value = copyPdfPlainValue(pdf, this.source, list)
    if (!value) return 0
    pdf.catalog.set(PDFName.of('Extensions'), value)
    return 1
  }

  /**
   * Copy the legal notice and the private data of the source document into the
   * export.
   *
   * A document may say who owns it in its legal notice, and it may carry data
   * for the program that wrote it. Both are part of the document, so they are
   * copied into the export.
   *
   * The private data is application specific, so only the plain values of it
   * are copied: a value that points at a page of the source is left out,
   * because copying it would bring the source into the export.
   */
  documentDetails(pdf: PDFDocument): number {
    let copied = 0
    const legal = this.source.catalog.lookupMaybe(PDFName.of('Legal'), PDFString, PDFHexString)
    if (legal) {
      pdf.catalog.set(PDFName.of('Legal'), this.copier(pdf).copy(legal))
      copied++
    }
    const piece = this.source.catalog.lookupMaybe(PDFName.of('PieceInfo'), PDFDict)
    if (piece) {
      const value = copyPdfPlainValue(pdf, this.source, piece)
      if (value) {
        pdf.catalog.set(PDFName.of('PieceInfo'), value)
        copied++
      }
    }
    return copied
  }

  /**
   * Copy the XMP packet of the source document into the export.
   *
   * The packet holds the properties of the document in the form that the
   * modern tools read. The export writes a packet of its own when it has
   * properties to write, so the packet of the source is only copied when there
   * is nothing to write.
   */
  xmp(pdf: PDFDocument): boolean {
    const packet = this.source.catalog.get(PDFName.of('Metadata'))
    if (!packet) return false
    const copier = this.copier(pdf)
    const copied = copier.copy(packet)
    pdf.catalog.set(PDFName.of('Metadata'),
      copied instanceof PDFStream ? pdf.context.register(copied) : copied)
    return true
  }

  /**
   * Copy the version of the source document into the export.
   *
   * The catalog names the version of PDF the document was written for. The
   * export keeps it, and a document that uses a feature of a newer version
   * needs the newer version, so the higher of the two wins.
   */
  version(pdf: PDFDocument): boolean {
    const version = this.source.catalog.lookupMaybe(PDFName.of('Version'), PDFString, PDFHexString)
    if (!version) return false
    let text: string
    try {
      text = version.decodeText()
    } catch {
      return false
    }
    return raisePdfVersion(pdf, text)
  }

  /**
   * Copy the web-capture information of the source document into the export.
   *
   * A document that was made by capturing a web page keeps the faces and the
   * colors of that page in its catalog. The information is copied into the
   * export, so a reader that shows it finds the same faces and colors.
   */
  webCapture(pdf: PDFDocument): boolean {
    const info = this.source.catalog.lookupMaybe(PDFName.of('SpiderInfo'), PDFDict)
    if (!info) return false
    const copied = copyPdfPlainValue(pdf, this.source, info)
    if (!(copied instanceof PDFDict)) return false
    pdf.catalog.set(PDFName.of('SpiderInfo'), copied)
    return true
  }

  /**
   * Copy the portfolio of the source document into the export.
   *
   * A portfolio is a collection of files that a document carries, such as the
   * sheets of a spreadsheet. It lives in the catalog under `/Collection`, and
   * the files of the collection travel with their own content.
   */
  portfolio(pdf: PDFDocument): boolean {
    const collection = this.source.catalog.lookupMaybe(PDFName.of('Collection'), PDFDict)
    if (!collection) return false
    const copied = copyPdfPortfolio(pdf, this.source, collection, this.copier(pdf))
    if (!copied) return false
    pdf.catalog.set(PDFName.of('Collection'), copied)
    return true
  }

  /**
   * Copy the viewer settings of the source document into the export.
   *
   * The page layout, the page mode, the viewer preferences, the language and
   * the page labels describe how a document is read. They are copied into the
   * exported document; the page labels are remapped to the exported pages, and
   * a page mode is only kept when the export carries what it shows.
   *
   * The base URI of the document is copied as well: a relative link of the
   * source only finds its target when the base URI is there.
   */
  viewerSettings(
    pdf: PDFDocument,
    pages: ReadonlyMap<number, number>,
    content: { outline: boolean; attachments: boolean; layers: boolean },
  ): number {
    let copied = 0
    const copier = this.copier(pdf)
    const preferences = this.source.catalog.lookupMaybe(PDFName.of('ViewerPreferences'), PDFDict)
    if (preferences) {
      pdf.catalog.set(PDFName.of('ViewerPreferences'), copier.copy(preferences))
      copied++
    }
    const language = this.source.catalog.lookupMaybe(PDFName.of('Lang'), PDFString, PDFHexString)
    if (language) {
      pdf.catalog.set(PDFName.of('Lang'), copier.copy(language))
      copied++
    }
    const base = this.source.catalog.lookupMaybe(PDFName.of('URI'), PDFDict)
    if (base) {
      pdf.catalog.set(PDFName.of('URI'), copier.copy(base))
      copied++
    }
    const layout = this.source.catalog.lookupMaybe(PDFName.of('PageLayout'), PDFName)
    if (layout) {
      pdf.catalog.set(PDFName.of('PageLayout'), copier.copy(layout))
      copied++
    }
    const mode = this.source.catalog.lookupMaybe(PDFName.of('PageMode'), PDFName)
    if (mode) {
      const name = mode.decodeText()
      const keeps = name === 'UseNone' || name === 'UseThumbs' || name === 'FullScreen' ||
        (name === 'UseOutlines' && content.outline) ||
        (name === 'UseAttachments' && content.attachments) ||
        (name === 'UseOC' && content.layers)
      if (keeps) {
        pdf.catalog.set(PDFName.of('PageMode'), copier.copy(mode))
        copied++
      }
    }
    copied += this.copyPageLabels(pdf, pages)
    return copied
  }

  /**
   * Copy the page labels of the source document into the export.
   *
   * A label tells a viewer how to number a page: "i", "ii", "A-1" and so on.
   * The labels are read from the number tree of the source and written for
   * the pages of the export, so the numbering of the document survives.
   */
  private copyPageLabels(pdf: PDFDocument, pages: ReadonlyMap<number, number>): number {
    const tree = this.source.catalog.lookupMaybe(PDFName.of('PageLabels'), PDFDict)
    if (!tree || !pages.size) return 0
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
        const kid = this.source.context.lookupMaybe(kids.get(index), PDFDict)
        if (kid) collect(kid, depth + 1)
      }
    }
    collect(tree, 0)
    if (!entries.length) return 0
    entries.sort((a, b) => a[0] - b[0])
    const copier = this.copier(pdf)
    const nums: PDFObject[] = []
    for (const [sourcePage, outputPage] of pages) {
      // A label applies from its page until the next label starts.
      let label: PDFDict | null = null
      for (const [start, value] of entries) {
        if (start > sourcePage - 1) break
        label = value
      }
      if (!label) continue
      nums.push(PDFNumber.of(outputPage), copier.copy(label))
    }
    if (!nums.length) return 0
    pdf.catalog.set(PDFName.of('PageLabels'), pdf.context.obj({
      Nums: pdf.context.obj(nums),
    }))
    return 1
  }

  /**
   * Copy the logical structure tree of the source document into the export.
   *
   * A tagged PDF holds the meaning of its content: the headings, the
   * paragraphs, the tables and the figures. The tree is copied with the
   * elements of the pages that are written from the original content of the
   * source, so a reader that shows the structure of a document still finds the
   * same outline in the export.
   *
   * The page of an element is remapped to the page of the export, and the
   * marked content of the source keeps its number: the content of the page is
   * copied byte for byte, so the marked content operators are still there.
   *
   * An annotation that was carried over is put back into the structure: the
   * element of the source that owns it is found in the parent tree of the
   * source, and the annotation names the entry of the parent tree of the
   * export that holds the copy of that element.
   */
  structureTree(
    pdf: PDFDocument,
    pages: ReadonlyMap<number, PDFPage>,
    content: ReadonlyMap<number, PDFRef>,
    carried: readonly PdfCarriedAnnotation[] = [],
  ): { elements: number; pages: number; annotations: number } {
    const root = safeDictDict(this.source.catalog, 'StructTreeRoot')
    if (!root) return { elements: 0, pages: 0, annotations: 0 }
    // An annotation that was carried over is a new object of the output, so
    // the structure tree names it by the reference of the output.
    const objects = new Map<string, PDFRef>()
    for (const annotation of carried) {
      if (!annotation.sourceRef) continue
      objects.set(annotation.sourceRef, annotation.ref)
    }
    // The same holds for the annotations the export wrote for the annotations
    // the import recovered.
    for (const [key, ref] of this.written.get(pdf) ?? []) objects.set(key, ref)
    const copy = copyPdfStructureTree(pdf, this.source, root, {
      pages,
      // The content of a page of the export is the form that holds the
      // original content of the page of the source.
      content: pageNumber => content.get(pageNumber) ?? null,
      // The same copier is used for the content of the pages, so an object
      // that is named twice is one object in the output as well.
      copier: this.copier(pdf),
      objects,
    })
    if (!copy.elements.length) return { elements: 0, pages: 0, annotations: 0 }
    const parentPages = new Map<number, PDFPage>()
    const parentTree = new Map<number, Map<number, PDFRef>>()
    let key = 0
    for (const pageNumber of [...copy.pages].sort((a, b) => a - b)) {
      const page = pages.get(pageNumber)
      const map = copy.parentTree.get(pageNumber)
      if (!page || !map) continue
      parentPages.set(key, page)
      parentTree.set(key, map)
      key++
    }
    // The annotations that were carried over are put back into the structure.
    const annotationTree = new Map<number, PDFRef>()
    const parents = pdfStructureParents(this.source)
    for (const annotation of carried) {
      if (annotation.structParent === undefined) continue
      const element = parents.get(annotation.structParent)
      if (!element) continue
      const copiedElement = copy.refs.get(element.toString())
      if (!copiedElement) continue
      annotationTree.set(key, copiedElement)
      annotation.dict.set(PDFName.of('StructParent'), pdf.context.obj(key))
      key++
    }
    writePdfStructureTree(pdf, {
      elements: copy.elements,
      roles: copy.roles,
      ids: copy.ids,
      parentTree,
      annotationTree,
    }, parentPages)
    return { elements: copy.count, pages: copy.pages.size, annotations: annotationTree.size }
  }

  /**
   * Copy the article threads of the document into the exported document.
   *
   * A thread is an article that runs through the pages of a document. Every
   * bead of the thread points at the page and the place on the page it belongs
   * to, so a bead whose page is not in the export is left out and the place of
   * the other beads is moved onto the page of the export.
   */
  threads(pdf: PDFDocument, pages: ReadonlyMap<number, PDFPage>): {
    threads: number
    bySource: Map<PDFDict, PDFRef>
  } {
    const entries = new Map<number, PdfThreadPage>()
    for (const [number, page] of pages) {
      // The page of the export shows the page of the source at the size of the
      // export, so the place of a bead is moved with the page.
      const transform = this.pageTransform(number, page.getWidth(), page.getHeight())
      entries.set(number, { page, matrix: transform?.matrix ?? null })
    }
    const copy = copyPdfThreads(pdf, this.source, entries)
    return {
      threads: writePdfThreads(pdf, copy.refs),
      bySource: copy.bySource,
    }
  }

  /**
   * Copy the article beads of the pages of the document into the export.
   *
   * A document of PDF 1.3 to PDF 1.6 keeps its articles in its pages: every
   * page lists its beads under `/B`, and every bead points at the bead that
   * follows it. A bead whose page is not in the export is left out, and the
   * place of the other beads is moved onto the page of the export.
   */
  beads(
    pdf: PDFDocument,
    pages: ReadonlyMap<number, PDFPage>,
    threads: ReadonlyMap<PDFDict, PDFRef>,
  ): number {
    const entries = new Map<number, PdfBeadPage>()
    for (const [number, page] of pages) {
      const transform = this.pageTransform(number, page.getWidth(), page.getHeight())
      entries.set(number, { page, matrix: transform?.matrix ?? null })
    }
    return copyPdfBeads(pdf, this.source, entries, threads)
  }
}
