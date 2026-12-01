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
  PDFNull,
  PDFNumber,
  PDFObjectCopier,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'
import { keywordsOf, loadPdfDocument, type PdfMetadata } from './pdf-pages'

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
}

/** The largest number of a marked content that fits in a parent tree entry. */
const STRUCTURE_MCID_LIMIT = 4096

/** Read an entry of a dictionary without failing when it has another type. */
function safeDictArray(dict: PDFDict, key: string): PDFArray | undefined {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFArray)
  } catch {
    return undefined
  }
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
function safeDictName(dict: PDFDict, key: string): PDFName | undefined {
  try {
    return dict.lookupMaybe(PDFName.of(key), PDFName)
  } catch {
    return undefined
  }
}

/**
 * The state of a copy of the logical structure tree of the source document.
 *
 * A tagged PDF holds the meaning of its content: the headings, the paragraphs,
 * the tables and the figures. The tree is copied with the elements of the
 * pages that are written from the original content of the source, so a reader
 * that shows the structure of a document still finds the same outline in the
 * export.
 */
interface StructureCopyState {
  /** The pages of the export, by the number of the page of the source. */
  pages: ReadonlyMap<number, PDFPage>
  /** The copied content of the pages, by the number of the page of the source. */
  content: ReadonlyMap<number, PDFRef>
  /** The number of the page of the source, by the reference of the page. */
  pageNumbers: Map<string, number>
  /** The page of the source, by the dictionary of the page. */
  pageObjects: Map<PDFDict, number>
  /** The page of the source, by the reference of its content stream. */
  contentStreams: Map<string, number>
  /** The copied structure elements, by the reference of the source. */
  elements: Map<string, PDFRef>
  /** The structure element of every marked content of every page. */
  parentTree: Map<number, Map<number, PDFRef>>
  /** The pages that carry a copied structure element. */
  structuredPages: Set<number>
  /** The number of copied structure elements. */
  count: number
  /** True when a marked content number is too large for the parent tree. */
  overflow: boolean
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
    const value = array.lookupMaybe(index, PDFNumber)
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
 * The content, the annotations and the embedded files of an imported PDF.
 */
export class PdfSourceIndex {
  private readonly copiers = new WeakMap<PDFDocument, PDFObjectCopier>()
  private readonly source: PDFDocument
  private readonly annotations: Map<string, PDFDict>
  private readonly annotationsByPage: Map<number, PDFDict[]>
  private readonly pageResources: Map<number, PDFDict | null>

  private constructor(
    source: PDFDocument,
    annotations: Map<string, PDFDict>,
    annotationsByPage: Map<number, PDFDict[]>,
    pageResources: Map<number, PDFDict | null>,
  ) {
    this.source = source
    this.annotations = annotations
    this.annotationsByPage = annotationsByPage
    this.pageResources = pageResources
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
    const annotations = new Map<string, PDFDict>()
    const annotationsByPage = new Map<number, PDFDict[]>()
    const pageResources = new Map<number, PDFDict | null>()
    try {
      const pages = source.getPages()
      for (const [index, page] of pages.entries()) {
        // The resources of the page may be inherited from its parent, so the
        // inheritable entry is read instead of the one of the page itself.
        const resources = page.node.Resources() ?? null
        const annots = page.node.Annots()
        const list: PDFDict[] = []
        if (annots) {
          for (let entry = 0; entry < annots.size(); entry++) {
            const raw = annots.get(entry)
            const dict = raw instanceof PDFDict ? raw : source.context.lookup(raw)
            if (!(dict instanceof PDFDict)) continue
            list.push(dict)
            const subtype = dict.lookupMaybe(PDFName.of('Subtype'), PDFName)
            const rect = dict.lookupMaybe(PDFName.of('Rect'), PDFArray)
            if (!subtype || !rect) continue
            const values = rect.asArray().map(value => Number(value.toString()))
            if (values.length !== 4) continue
            const key = annotationKey(index + 1, subtype.decodeText(), values)
            if (!key || annotations.has(key)) continue
            annotations.set(key, dict)
          }
        }
        annotationsByPage.set(index + 1, list)
        pageResources.set(index + 1, resources)
      }
    } catch {
      // A malformed annotation list must not break the export.
    }
    return new PdfSourceIndex(source, annotations, annotationsByPage, pageResources)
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
  ): PDFRef | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotations.get(annotationKey(pageNumber, subtype, rect))
    if (!annotation) return null
    return this.copyAppearance(pdf, annotation, pageNumber)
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
    const copier = this.copier(pdf)
    const copied = copier.copy(normal)
    let ref: PDFRef | null = null
    if (copied instanceof PDFRef) ref = copied
    else if (copied instanceof PDFStream) ref = pdf.context.register(copied)
    if (!ref) return null
    // An appearance stream without resources draws nothing. The annotation or
    // its page usually carries them, so the missing entry is filled in.
    const copiedStream = pdf.context.lookup(ref)
    if (copiedStream instanceof PDFStream &&
        !copiedStream.dict.get(PDFName.of('Resources'))) {
      const resources = annotation.lookup(PDFName.of('Resources')) ??
        this.pageResources.get(pageNumber) ?? null
      if (resources) {
        copiedStream.dict.set(PDFName.of('Resources'), copier.copy(resources))
      }
    }
    return ref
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
  ): PDFRef | null {
    if (!rect || !Number.isFinite(pageNumber) || pageNumber < 1) return null
    const annotation = this.annotations.get(annotationKey(pageNumber, subtype, rect))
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
   * True when the source document has optional content groups.
   *
   * The layers of the source are drawn by the content of its pages, and the
   * export writes its own layers. A document with optional content therefore
   * keeps its page images, so the state of the source layers is not mixed with
   * the layers of the export.
   */
  hasOptionalContent(): boolean {
    const properties = this.source.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
    if (!properties) return false
    const groups = properties.lookupMaybe(PDFName.of('OCGs'), PDFArray)
    return !!groups && groups.size() > 0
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
      const flags = annotation.lookupMaybe(PDFName.of('F'), PDFNumber)?.asNumber() ?? 0
      // /F 2 hides the annotation, /F 32 hides it from the viewer.
      return (flags & 2) === 0 && (flags & 32) === 0
    })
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
    // A widget is a form control, so it is matched with a recovered control.
    const widgets = recovered
      .filter(entry => entry.form)
      .map(entry => annotationRectKey(entry.rect))
    const annotations = recovered
      .filter(entry => !entry.form)
      .map(entry => ({ subtype: entry.subtype, rect: annotationRectKey(entry.rect) }))
    const unplaced: PDFDict[] = []
    for (const annotation of this.visibleAnnotationsOf(pageNumber)) {
      const subtype = annotation.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
      const rect = pdfRectNumbers(annotation.lookupMaybe(PDFName.of('Rect'), PDFArray))
      // An annotation without a rectangle cannot be placed on the page.
      if (!rect) {
        if (subtype !== 'Widget') unplaced.push(annotation)
        continue
      }
      const key = annotationRectKey(rect)
      if (subtype === 'Widget') {
        const index = widgets.indexOf(key)
        if (index < 0) {
          unplaced.push(annotation)
          continue
        }
        widgets.splice(index, 1)
        continue
      }
      // The subtype of the source annotation is the exact mark of a recovered
      // layer. A layer without a subtype only matches by its rectangle.
      let index = annotations.findIndex(entry => entry.subtype === subtype && entry.rect === key)
      if (index < 0) {
        index = annotations.findIndex(entry => !entry.subtype && entry.rect === key)
      }
      if (index < 0) {
        unplaced.push(annotation)
        continue
      }
      annotations.splice(index, 1)
    }
    return unplaced
  }

  /**
   * True when every visible widget of the page has a recovered control.
   *
   * The appearance of a form control lives in its widget annotation, so a
   * widget without a recovered control would lose its look with the page
   * image.
   */
  coveredWidgets(
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
  ): boolean {
    const pool = recovered
      .filter(entry => entry.form)
      .map(entry => annotationRectKey(entry.rect))
    for (const widget of this.widgetsOf(pageNumber)) {
      const rect = pdfRectNumbers(widget.lookupMaybe(PDFName.of('Rect'), PDFArray))
      if (!rect) return false
      const key = annotationRectKey(rect)
      const index = pool.indexOf(key)
      if (index < 0) return false
      pool.splice(index, 1)
    }
    return true
  }

  /**
   * True when every annotation that the import did not recover can keep its
   * look on the page.
   *
   * An annotation without an appearance stream has nothing that could be
   * drawn, so the page has to keep its image.
   */
  canPlaceAnnotations(
    pageNumber: number,
    recovered: readonly RecoveredPdfAnnotation[],
  ): boolean {
    return this.unplacedAnnotations(pageNumber, recovered)
      .every(annotation => this.appearanceBox(annotation) !== null)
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
   * it.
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
   * Copy the embedded files of the document into the exported document.
   *
   * The files are listed in the catalog under `/Names /EmbeddedFiles`, which is
   * where a viewer shows the attachments of a PDF. The names of the tree are
   * kept, and every file specification is copied with its file.
   */
  embeddedFiles(pdf: PDFDocument): number {
    const names = this.source.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
    const tree = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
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
    if (!entries.length) return 0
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
    if (transform) {
      // A destination of the form /XYZ names the point of the page that is put
      // in the top left corner of the view.
      const left = rest[1]
      const top = rest[2]
      if (left instanceof PDFNumber && top instanceof PDFNumber) {
        const [a, b, c, d, e, f] = transform.matrix
        const x = left.asNumber()
        const y = top.asNumber()
        rest[1] = pdf.context.obj(a * x + c * y + e)
        rest[2] = pdf.context.obj(b * x + d * y + f)
      }
    }
    return pdf.context.obj([
      target.ref,
      ...rest.map(value => copier.copy(value)),
    ])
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
      }
    }
    return { transitions, thumbnails }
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
   * Copy the viewer settings of the source document into the export.
   *
   * The page layout, the page mode, the viewer preferences, the language and
   * the page labels describe how a document is read. They are copied into the
   * exported document; the page labels are remapped to the exported pages, and
   * a page mode is only kept when the export carries what it shows.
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
   */
  structureTree(
    pdf: PDFDocument,
    pages: ReadonlyMap<number, PDFPage>,
    content: ReadonlyMap<number, PDFRef>,
  ): { elements: number; pages: number } {
    const root = safeDictDict(this.source.catalog, 'StructTreeRoot')
    if (!root) return { elements: 0, pages: 0 }
    const kids = safeDictArray(root, 'K')
    if (!kids || kids.size() === 0) return { elements: 0, pages: 0 }
    const state: StructureCopyState = {
      pages,
      content,
      pageNumbers: new Map(),
      pageObjects: new Map(),
      contentStreams: new Map(),
      elements: new Map(),
      parentTree: new Map(),
      structuredPages: new Set(),
      count: 0,
      overflow: false,
    }
    for (const [index, page] of this.source.getPages().entries()) {
      state.pageNumbers.set(page.ref.toString(), index + 1)
      state.pageObjects.set(page.node, index + 1)
      const contents = page.node.get(PDFName.of('Contents'))
      if (contents instanceof PDFRef) {
        state.contentStreams.set(contents.toString(), index + 1)
      } else if (contents instanceof PDFArray) {
        for (const entry of contents.asArray()) {
          if (entry instanceof PDFRef) state.contentStreams.set(entry.toString(), index + 1)
        }
      }
    }
    const copied: PDFObject[] = []
    for (let index = 0; index < kids.size(); index++) {
      const element = this.copyStructureElement(pdf, kids.get(index), null, null, state)
      if (element) copied.push(element)
    }
    if (!copied.length) return { elements: 0, pages: 0 }
    const destRoot = pdf.context.obj({
      Type: 'StructTreeRoot',
      K: pdf.context.obj(copied),
    })
    // The role map names the roles that the source uses for its own.
    const roleMap = safeDictDict(root, 'RoleMap')
    if (roleMap) destRoot.set(PDFName.of('RoleMap'), this.copier(pdf).copy(roleMap))
    // The tree of the identifiers of the elements is copied as well.
    const idTree = safeDictDict(root, 'IDTree')
    if (idTree) {
      const entries: Array<[string, PDFObject]> = []
      this.collectStructureIds(pdf, idTree, state, entries, 0)
      if (entries.length) {
        const list: PDFObject[] = []
        let first = ''
        let last = ''
        for (const [key, value] of entries) {
          if (!first) first = key
          last = key
          list.push(PDFString.of(key), value)
        }
        destRoot.set(PDFName.of('IDTree'), pdf.context.obj({
          Limits: pdf.context.obj([PDFString.of(first), PDFString.of(last)]),
          Names: pdf.context.obj(list),
        }))
      }
    }
    const parentTree = this.writeStructureParentTree(pdf, state)
    if (parentTree) destRoot.set(PDFName.of('ParentTree'), parentTree)
    pdf.catalog.set(PDFName.of('StructTreeRoot'), pdf.context.register(destRoot))
    pdf.catalog.set(PDFName.of('MarkInfo'), pdf.context.obj({ Marked: true }))
    return { elements: state.count, pages: state.structuredPages.size }
  }

  /**
   * Copy one element of the structure tree.
   *
   * The page of an element is its own entry or the one of its parent, and an
   * element of a page that is not written from the original content of the
   * source is left out: the export shows a picture of that page, and a picture
   * has no marked content to tag.
   */
  private copyStructureElement(
    pdf: PDFDocument,
    source: PDFObject,
    inheritedPage: number | null,
    parent: PDFRef | null,
    state: StructureCopyState,
  ): PDFRef | null {
    let element: PDFDict | null = null
    let key: string | null = null
    if (source instanceof PDFRef) {
      key = source.toString()
      const known = state.elements.get(key)
      if (known) return known
      const resolved = this.source.context.lookup(source)
      if (resolved instanceof PDFDict) element = resolved
    } else if (source instanceof PDFDict) {
      element = source
    }
    if (!element) return null
    return this.copyStructureDict(pdf, element, inheritedPage, parent, state, key)
  }

  /** Copy the dictionary of one element of the structure tree. */
  private copyStructureDict(
    pdf: PDFDocument,
    element: PDFDict,
    inheritedPage: number | null,
    parent: PDFRef | null,
    state: StructureCopyState,
    key: string | null,
  ): PDFRef | null {
    let page = inheritedPage
    const rawPage = element.get(PDFName.of('Pg'))
    if (rawPage) {
      const number = this.structurePageNumber(rawPage, state)
      if (number === null) return null
      page = number
    }
    if (page !== null && !state.content.has(page)) return null
    const dest = pdf.context.obj({})
    const ref = pdf.context.register(dest)
    if (key) state.elements.set(key, ref)
    state.count++
    if (page !== null) state.structuredPages.add(page)
    const subtype = element.get(PDFName.of('S'))
    if (subtype instanceof PDFName) {
      dest.set(PDFName.of('S'), PDFName.of(subtype.decodeText()))
    }
    // The text of an element is copied as it is.
    for (const name of ['T', 'Lang', 'Alt', 'ActualText', 'E', 'ID', 'Name', 'C', 'R']) {
      const value = element.get(PDFName.of(name))
      if (value) dest.set(PDFName.of(name), this.copier(pdf).copy(value))
    }
    // The attributes and the reference of an element are dictionaries of the
    // source, so they are copied with everything they point at.
    for (const name of ['A', 'Ref']) {
      const value = element.get(PDFName.of(name))
      if (value) dest.set(PDFName.of(name), this.copier(pdf).copy(value))
    }
    if (parent) dest.set(PDFName.of('P'), parent)
    const target = page === null ? undefined : state.pages.get(page)
    if (target) dest.set(PDFName.of('Pg'), target.ref)
    const kids = this.copyStructureKids(pdf, element, page, ref, state)
    if (kids) dest.set(PDFName.of('K'), kids)
    return ref
  }

  /**
   * Copy the content of an element: its children and its marked content.
   *
   * The shape of the entry is kept: a list stays a list and a single entry
   * stays a single entry.
   */
  private copyStructureKids(
    pdf: PDFDocument,
    element: PDFDict,
    page: number | null,
    parent: PDFRef,
    state: StructureCopyState,
  ): PDFObject | null {
    const raw = element.get(PDFName.of('K'))
    if (!raw) return null
    if (raw instanceof PDFArray) {
      const list: PDFObject[] = []
      for (const kid of raw.asArray()) {
        const copied = this.copyStructureKid(pdf, kid, page, parent, state)
        if (copied) list.push(copied)
      }
      return list.length ? pdf.context.obj(list) : null
    }
    return this.copyStructureKid(pdf, raw, page, parent, state)
  }

  /** Copy one entry of the content of an element. */
  private copyStructureKid(
    pdf: PDFDocument,
    kid: PDFObject,
    page: number | null,
    parent: PDFRef,
    state: StructureCopyState,
  ): PDFObject | null {
    // A number is the number of a marked content of the page.
    if (kid instanceof PDFNumber) {
      if (page === null) return null
      const mcid = kid.asNumber()
      if (!Number.isSafeInteger(mcid) || mcid < 0) return null
      if (mcid > STRUCTURE_MCID_LIMIT) {
        state.overflow = true
        return null
      }
      let map = state.parentTree.get(page)
      if (!map) {
        map = new Map()
        state.parentTree.set(page, map)
      }
      map.set(mcid, parent)
      return kid
    }
    if (kid instanceof PDFRef) {
      const resolved = this.source.context.lookup(kid)
      if (resolved instanceof PDFDict) {
        // A child of the tree.
        if (this.isStructureElement(resolved)) {
          return this.copyStructureElement(pdf, kid, page, parent, state)
        }
        // A reference to an object of the page, such as a figure.
        return this.copyStructureObject(pdf, kid, resolved, page, state)
      }
      if (resolved instanceof PDFStream) {
        // The content stream of the page: the copy of the content keeps the
        // marked content of the source, so the stream points at the copy.
        const owner = state.contentStreams.get(kid.toString())
        if (owner === undefined || owner !== page) return null
        return state.content.get(page) ?? null
      }
      return this.copier(pdf).copy(kid)
    }
    if (kid instanceof PDFDict) {
      if (this.isStructureElement(kid)) {
        return this.copyStructureElement(pdf, kid, page, parent, state)
      }
      return this.copyStructureObject(pdf, kid, kid, page, state)
    }
    if (kid instanceof PDFArray) {
      const list: PDFObject[] = []
      for (const entry of kid.asArray()) {
        const copied = this.copyStructureKid(pdf, entry, page, parent, state)
        if (copied) list.push(copied)
      }
      return list.length ? pdf.context.obj(list) : null
    }
    return null
  }

  /**
   * Copy a reference to an object of the page, such as the figure of an
   * element.
   *
   * The reference holds the page and the object itself. The page is remapped
   * to the page of the export, and the object is copied from the source: the
   * resources of the page travel with the content, so the copy is the same
   * object that the page shows.
   */
  private copyStructureObject(
    pdf: PDFDocument,
    key: PDFObject,
    dict: PDFDict,
    page: number | null,
    state: StructureCopyState,
  ): PDFObject | null {
    const type = safeDictName(dict, 'Type')?.decodeText()
    if (type !== 'OBJR') return this.copier(pdf).copy(key)
    const dest = pdf.context.obj({ Type: 'OBJR' })
    const rawPage = dict.get(PDFName.of('Pg'))
    const number = rawPage ? this.structurePageNumber(rawPage, state) : page
    const target = number === null ? undefined : state.pages.get(number)
    if (target) dest.set(PDFName.of('Pg'), target.ref)
    const object = dict.get(PDFName.of('Obj'))
    if (object) dest.set(PDFName.of('Obj'), this.copier(pdf).copy(object))
    return dest
  }

  /** True when a dictionary of the source is an element of the structure tree. */
  private isStructureElement(dict: PDFDict): boolean {
    if (dict.get(PDFName.of('S'))) return true
    return safeDictName(dict, 'Type')?.decodeText() === 'StructElem'
  }

  /** The number of the page of the source that a page reference names. */
  private structurePageNumber(raw: PDFObject, state: StructureCopyState): number | null {
    if (raw instanceof PDFRef) return state.pageNumbers.get(raw.toString()) ?? null
    if (raw instanceof PDFDict) return state.pageObjects.get(raw) ?? null
    return null
  }

  /**
   * Collect the identifiers of the elements of the structure tree.
   *
   * The identifiers live in a tree of names, which points at the elements of
   * the structure. Every entry is collected into one list, so the copy is a
   * single node of names.
   */
  private collectStructureIds(
    pdf: PDFDocument,
    node: PDFDict,
    state: StructureCopyState,
    entries: Array<[string, PDFObject]>,
    depth: number,
  ): void {
    if (depth > 16 || entries.length >= 512) return
    const names = safeDictArray(node, 'Names')
    if (names) {
      for (let index = 0; index + 1 < names.size() && entries.length < 512; index += 2) {
        const key = names.get(index)
        if (!(key instanceof PDFString) && !(key instanceof PDFHexString)) continue
        const copied = this.copyStructureTreeValue(pdf, names.get(index + 1), state)
        if (copied) entries.push([key.decodeText(), copied])
      }
    }
    const kids = safeDictArray(node, 'Kids')
    if (!kids) return
    for (let index = 0; index < Math.min(kids.size(), 64); index++) {
      const kid = this.source.context.lookupMaybe(kids.get(index), PDFDict)
      if (kid) this.collectStructureIds(pdf, kid, state, entries, depth + 1)
    }
  }

  /** Copy the value of an identifier of the structure tree. */
  private copyStructureTreeValue(
    pdf: PDFDocument,
    value: PDFObject,
    state: StructureCopyState,
  ): PDFObject | null {
    if (value instanceof PDFRef) {
      const known = state.elements.get(value.toString())
      if (known) return known
      const resolved = this.source.context.lookup(value)
      if (resolved instanceof PDFDict && this.isStructureElement(resolved)) {
        return this.copyStructureElement(pdf, value, null, null, state)
      }
    }
    return this.copier(pdf).copy(value)
  }

  /**
   * Write the parent tree of the structure.
   *
   * The parent tree tells a viewer which element of the structure holds a
   * marked content of a page. The number of the marked content is the place of
   * its element in the list of the page, and the page carries the number of
   * its own list.
   */
  private writeStructureParentTree(
    pdf: PDFDocument,
    state: StructureCopyState,
  ): PDFRef | null {
    if (state.overflow || !state.parentTree.size) return null
    const nums: PDFObject[] = []
    const pages = [...state.parentTree.keys()].sort((a, b) => a - b)
    for (const [index, pageNumber] of pages.entries()) {
      const map = state.parentTree.get(pageNumber)
      const target = state.pages.get(pageNumber)
      if (!map || !target) continue
      // The number tells a viewer which entry of the parent tree belongs to
      // the page.
      target.node.set(PDFName.of('StructParents'), pdf.context.obj(index))
      let last = 0
      for (const mcid of map.keys()) last = Math.max(last, mcid)
      const array = pdf.context.obj([])
      for (let mcid = 0; mcid <= last; mcid++) {
        array.push(map.get(mcid) ?? PDFNull)
      }
      nums.push(pdf.context.obj(index), pdf.context.register(array))
    }
    if (!nums.length) return null
    return pdf.context.register(pdf.context.obj({ Nums: pdf.context.obj(nums) }))
  }
}
