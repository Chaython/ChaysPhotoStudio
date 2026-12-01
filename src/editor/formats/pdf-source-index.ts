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
  PDFObjectCopier,
  PDFRef,
  PDFStream,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { loadPdfDocument } from './pdf-pages'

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
}
