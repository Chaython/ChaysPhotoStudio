/**
 * Document information of an imported PDF.
 *
 * A PDF keeps its title, its author, its subject, its keywords and the names
 * of the programs that wrote it in the information dictionary of the file.
 * These values are read when the document is imported, so the File Info panel
 * shows them, the user can change them and an export writes them back into
 * the exported document.
 */
import type { EditableImageMetadata, ImageMetadata, ImageMetadataField } from '../types'
import { buildWritableXmp } from './metadata-write'
import type { PdfMetadata } from './pdf-pages'

/** The information dictionary of a PDF. */
export interface PdfDocumentInfo {
  title?: string
  author?: string
  subject?: string
  keywords?: string[]
  /** The program that created the document. */
  creator?: string
  /** The program that wrote the file. */
  producer?: string
  /** The creation date of the document, as the file writes it. */
  creationDate?: string
  /** The modification date of the document, as the file writes it. */
  modificationDate?: string
}

/** Split the keywords of a document on the separators a writer may use. */
function splitKeywords(raw: string): string[] {
  return raw.split(/\s*[,;]\s*/).map(value => value.trim()).filter(Boolean)
}

/**
 * The information dictionary of a PDF, as a reader reports it.
 *
 * The reader hands out the values of the information dictionary as plain
 * strings; a missing or malformed value is simply left out.
 */
export function pdfDocumentInfo(info: unknown): PdfDocumentInfo {
  if (!info || typeof info !== 'object') return {}
  const source = info as Record<string, unknown>
  const read = (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined
    const text = value.trim()
    return text || undefined
  }
  const keywords = read(source.Keywords)
  return {
    title: read(source.Title),
    author: read(source.Author),
    subject: read(source.Subject),
    keywords: keywords ? splitKeywords(keywords) : undefined,
    creator: read(source.Creator),
    producer: read(source.Producer),
    creationDate: read(source.CreationDate),
    modificationDate: read(source.ModDate),
  }
}

/**
 * The File Info fields of the document information of a PDF.
 *
 * The labels carry a PDF prefix, so the values are not mistaken for the
 * fields of an image. The tags are the ones the File Info panel writes to an
 * XMP packet, so the values stay editable when the panel rebuilds them.
 */
export function pdfDocumentInfoFields(info: PdfDocumentInfo): ImageMetadataField[] {
  const fields: ImageMetadataField[] = []
  const add = (tag: string, label: string, value?: string) => {
    if (!value) return
    fields.push({ group: 'PDF', tag, label, value })
  }
  add('dc:title', 'PDF Title', info.title)
  add('dc:creator', 'PDF Author', info.author)
  add('dc:description', 'PDF Subject', info.subject)
  add('dc:subject', 'PDF Keywords', info.keywords?.join(', '))
  add('photoshop:Credit', 'PDF Creator', info.creator)
  add('pdf:Producer', 'PDF Producer', info.producer)
  add('pdf:CreationDate', 'PDF Creation Date', info.creationDate)
  add('pdf:ModDate', 'PDF Modified Date', info.modificationDate)
  return fields
}

/**
 * Merge the document information of a PDF into the File Info of a document.
 *
 * A value the document already carries wins: the XMP packet of a file is
 * closer to the source than the information dictionary of an older writer.
 * The fields are added to the list, so nothing that was read before is lost.
 */
export function mergePdfDocumentInfo(
  metadata: ImageMetadata | undefined,
  info: PdfDocumentInfo | undefined,
): ImageMetadata | undefined {
  if (!info) return metadata
  const fields = pdfDocumentInfoFields(info)
  if (!fields.length) return metadata
  const merged: ImageMetadata = metadata
    ? { ...metadata, fields: [...metadata.fields] }
    : {
      fileName: '',
      mimeType: 'application/pdf',
      fileSize: 0,
      format: 'PDF',
      fields: [],
    }
  merged.fields.push(...fields)
  const editable: EditableImageMetadata = { ...(merged.editable ?? {}) }
  if (!editable.title && info.title) editable.title = info.title
  if (!editable.author && info.author) editable.author = info.author
  if (!editable.description && info.subject) editable.description = info.subject
  if (!editable.keywords?.length && info.keywords?.length) editable.keywords = [...info.keywords]
  // The creator of a PDF is the program that made the document, which is the
  // closest thing the File Info panel has to a credit.
  if (!editable.credit && info.creator) editable.credit = info.creator
  merged.editable = editable
  return merged
}

/**
 * The XMP packet of an exported PDF.
 *
 * The information dictionary of a PDF is the classic place for the properties
 * of a document. Modern tools read the XMP packet of the catalog instead, so
 * an export carries both: the packet is built from the File Info of the
 * document, with the values of the export on top, so the two never disagree.
 */
export function pdfXmpPacket(
  fileInfo: ImageMetadata | undefined,
  metadata?: PdfMetadata,
): string | undefined {
  const editable: EditableImageMetadata = { ...(fileInfo?.editable ?? {}) }
  if (metadata?.title !== undefined) editable.title = metadata.title
  if (metadata?.subject !== undefined) editable.description = metadata.subject
  if (metadata?.author !== undefined) editable.author = metadata.author
  if (metadata?.keywords !== undefined) editable.keywords = [...metadata.keywords]
  return buildWritableXmp({
    fileName: fileInfo?.fileName ?? '',
    mimeType: fileInfo?.mimeType ?? 'application/pdf',
    fileSize: fileInfo?.fileSize ?? 0,
    format: fileInfo?.format ?? 'PDF',
    fields: fileInfo?.fields ?? [],
    editable,
  })
}
