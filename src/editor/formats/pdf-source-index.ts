/**
 * Original appearances and attachments of an imported PDF.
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
  PDFRef,
  PDFStream,
  PDFString,
  type PDFDocument,
  type PDFObject,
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

/** One annotation of the source document and the resources of its page. */
interface SourceAnnotation {
  annotation: PDFDict
  /** Resources of the page, used when the appearance has none of its own. */
  pageResources: PDFDict | null
}

/**
 * The annotations and the embedded files of an imported PDF.
 */
export class PdfSourceIndex {
  private readonly copiers = new WeakMap<PDFDocument, PDFObjectCopier>()
  private readonly source: PDFDocument
  private readonly annotations: Map<string, SourceAnnotation>

  private constructor(
    source: PDFDocument,
    annotations: Map<string, SourceAnnotation>,
  ) {
    this.source = source
    this.annotations = annotations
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
    const annotations = new Map<string, SourceAnnotation>()
    try {
      const pages = source.getPages()
      for (const [index, page] of pages.entries()) {
        const pageResources = page.node.normalizedEntries().Resources ?? null
        const annots = page.node.Annots()
        if (!annots) continue
        for (let entry = 0; entry < annots.size(); entry++) {
          const raw = annots.get(entry)
          const dict = raw instanceof PDFDict ? raw : source.context.lookup(raw)
          if (!(dict instanceof PDFDict)) continue
          const subtype = dict.lookupMaybe(PDFName.of('Subtype'), PDFName)
          const rect = dict.lookupMaybe(PDFName.of('Rect'), PDFArray)
          if (!subtype || !rect) continue
          const values = rect.asArray().map(value => Number(value.toString()))
          if (values.length !== 4) continue
          const key = annotationKey(index + 1, subtype.decodeText(), values)
          if (!key || annotations.has(key)) continue
          annotations.set(key, { annotation: dict, pageResources })
        }
      }
    } catch {
      // A malformed annotation list must not break the export.
    }
    return new PdfSourceIndex(source, annotations)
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
    const entry = this.annotations.get(annotationKey(pageNumber, subtype, rect))
    if (!entry) return null
    const appearance = entry.annotation.lookupMaybe(PDFName.of('AP'), PDFDict)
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
      const resources = entry.annotation.lookup(PDFName.of('Resources')) ??
        entry.pageResources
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
    const entry = this.annotations.get(annotationKey(pageNumber, subtype, rect))
    if (!entry) return null
    const spec = entry.annotation.get(PDFName.of('FS'))
    if (!spec) return null
    const copied = this.copier(pdf).copy(spec)
    if (copied instanceof PDFRef) return copied
    const dict = copied instanceof PDFDict ? copied : null
    return dict ? pdf.context.register(dict) : null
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
}
