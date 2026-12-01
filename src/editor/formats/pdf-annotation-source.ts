/**
 * Original annotation appearances of an imported PDF.
 *
 * A stamp, a note or a markup annotation often carries a custom appearance: a
 * company logo, a scanned signature or a hand-drawn mark. The editor keeps the
 * original PDF bytes in memory after an import, so the appearance stream of an
 * annotation can be copied into the exported PDF instead of replacing it with
 * a generated placeholder.
 *
 * The annotation is found again by its page, its subtype and its rectangle,
 * all of which the import keeps in the layer metadata.
 */
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFObjectCopier,
  PDFRef,
  PDFStream,
  type PDFDocument,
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
 * The annotations of an imported PDF, indexed by page, subtype and rectangle.
 */
export class PdfSourceAnnotationIndex {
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
  static async load(bytes?: Uint8Array): Promise<PdfSourceAnnotationIndex | null> {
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
    return new PdfSourceAnnotationIndex(source, annotations)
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
}
