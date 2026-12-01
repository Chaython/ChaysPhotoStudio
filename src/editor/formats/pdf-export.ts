import { canvasPagesToPdf, canvasPageSourcesToPdf, type PdfExportOptions } from './pdf-multipage-export'
import type { PdfMetadata } from './pdf-pages'
import type { ImageMetadata } from '../types'
export { canvasPagesToPdf, canvasPageSourcesToPdf } from './pdf-multipage-export'
export type { PdfExportOptions, PdfPageSource } from './pdf-multipage-export'
export {
  documentToVectorPdf,
  isStructuredTextLayer,
  isVectorShapeLayer,
  pdfBlendModeFor,
  shapePathData,
} from './pdf-vector-export'
export type {
  PdfBlendModeName,
  PdfSignatureFieldOptions,
  VectorPdfOptions,
  VectorPdfResult,
} from './pdf-vector-export'
export type { PdfFontLoader, PdfFontRole, PdfFontStyle } from './pdf-fonts'
export type { PdfMetadata } from './pdf-pages'

/** How the File Info of a document becomes the metadata of a PDF export. */
export interface PdfDocumentMetadataOptions {
  /**
   * Keep the creation date of the imported document.
   *
   * The creation date of an export is normally the time of the file on disk,
   * but an imported PDF already carries the date it was created, and that date
   * belongs in the exported document.
   */
  keepSourceCreationDate?: boolean
}

/** Map editable File Info into standard PDF Info-dictionary fields. */
export function pdfMetadataForDocument(
  fallbackTitle: string,
  metadata?: ImageMetadata,
  options?: PdfDocumentMetadataOptions,
): PdfMetadata {
  const editable = metadata?.editable
  const field = (...labels: string[]) => metadata?.fields?.find(entry =>
    labels.some(label => entry.label.toLowerCase() === label.toLowerCase()))?.value?.trim() || undefined
  const title = editable?.title?.trim() || field('title', 'document title') || fallbackTitle || undefined
  const author = editable?.author?.trim() || field('author', 'artist', 'creator') || undefined
  const subject = editable?.description?.trim() || editable?.headline?.trim() ||
    field('description', 'caption', 'image description') || undefined
  const keywords = editable?.keywords?.map(value => value.trim()).filter(Boolean)
  const lastModified = metadata?.lastModified ? new Date(metadata.lastModified) : null
  return {
    title,
    author,
    subject,
    keywords: keywords?.length ? keywords : undefined,
    creator: editable?.credit?.trim() || "Chay's Photo Studio",
    producer: "Chay's Photo Studio",
    creationDate: options?.keepSourceCreationDate
      ? undefined
      : (lastModified && Number.isFinite(lastModified.getTime()) ? lastModified : undefined),
    modificationDate: new Date(),
  }
}

/** Flat single-page PDF export; retained for existing callers. */
export function canvasToPdf(
  canvas: HTMLCanvasElement,
  ppi = 72,
  quality = 0.92,
  options?: PdfExportOptions,
): Promise<Blob> {
  return canvasPagesToPdf([canvas], ppi, quality, options)
}
