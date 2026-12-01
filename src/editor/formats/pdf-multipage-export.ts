/**
 * Real PDF writer backed by pdf-lib. Pages are still rasterized from the
 * editor composite (that is the document's visual truth), but the resulting
 * file is a normal PDF: page objects, embedded JPEG/PNG images, rotation,
 * document metadata and a proper cross-reference table are written by pdf-lib.
 */
import { degrees, PDFDocument, type PDFImage } from 'pdf-lib'
import {
  applyPdfMetadata, MAX_PDF_PAGE_POINTS, writePdfXmpMetadata, type PdfMetadata,
} from './pdf-pages'

const MAX_EXPORT_PAGES = 256

export interface PdfPageSource {
  canvas: HTMLCanvasElement
  /** Optional page size in PDF points; defaults to canvas pixels at `ppi`. */
  width?: number
  height?: number
  /** Clockwise display rotation: 0, 90, 180 or 270. */
  rotation?: number
}

export interface PdfExportOptions {
  metadata?: PdfMetadata
  /** Per-page clockwise rotation; index matches the supplied page list. */
  rotations?: readonly number[]
  /** XMP packet written into the catalog of the document. */
  xmp?: string
}

function assertPageSize(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid PDF page dimensions')
  }
  if (width > MAX_PDF_PAGE_POINTS || height > MAX_PDF_PAGE_POINTS) {
    throw new Error('PDF page dimensions exceed supported limits')
  }
}

function normalizeRotation(value: number): number {
  if (!Number.isFinite(value)) throw new Error('PDF page rotation must be a finite number')
  const rotation = ((Math.round(value) % 360) + 360) % 360
  if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) {
    throw new Error('PDF page rotation must be a multiple of 90°')
  }
  return rotation
}

async function encodeCanvas(canvas: HTMLCanvasElement, quality: number): Promise<{ kind: 'jpg' | 'png'; bytes: Uint8Array }> {
  const opaque = document.createElement('canvas')
  opaque.width = canvas.width
  opaque.height = canvas.height
  const ctx = opaque.getContext('2d')
  if (!ctx) throw new Error('PDF export canvas unavailable')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, opaque.width, opaque.height)
  ctx.drawImage(canvas, 0, 0)

  const toBlob = (type: string, q?: number) => new Promise<Blob>((resolve, reject) => {
    opaque.toBlob(value => value ? resolve(value) : reject(new Error(`${type} encoding failed`)), type, q)
  })
  try {
    const blob = await toBlob('image/jpeg', Math.max(0.01, Math.min(1, quality)))
    if (blob.type !== 'image/jpeg') throw new Error('PDF export requires JPEG data')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 ||
        bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) {
      throw new Error('Invalid JPEG for PDF page')
    }
    return { kind: 'jpg', bytes }
  } catch {
    // Some runtimes expose canvas but cannot encode JPEG. PNG is larger, yet
    // it keeps PDF export working instead of failing the whole document.
    const blob = await toBlob('image/png')
    if (blob.type !== 'image/png') throw new Error('PDF export requires JPEG or PNG data')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
      throw new Error('Invalid PNG for PDF page')
    }
    return { kind: 'png', bytes }
  }
}

export function defaultPdfMetadata(metadata?: PdfMetadata): PdfMetadata {
  const now = new Date()
  return {
    ...metadata,
    creator: metadata?.creator ?? "Chay's Photo Studio",
    producer: metadata?.producer ?? "Chay's Photo Studio",
    creationDate: metadata?.creationDate ?? now,
    modificationDate: metadata?.modificationDate ?? now,
  }
}

export async function canvasPageSourcesToPdf(
  pages: readonly PdfPageSource[],
  ppi = 72,
  quality = 0.92,
  options?: PdfExportOptions,
): Promise<Blob> {
  if (!pages.length || pages.length > MAX_EXPORT_PAGES) {
    throw new Error(`PDF export requires 1–${MAX_EXPORT_PAGES} pages`)
  }
  if (!Number.isFinite(ppi) || ppi <= 0) throw new Error('Invalid PDF resolution')
  if (!Number.isFinite(quality) || quality <= 0 || quality > 1) throw new Error('Invalid PDF quality')
  if (options?.rotations && options.rotations.length !== pages.length) {
    throw new Error('PDF rotation list must match the page count')
  }

  const doc = await PDFDocument.create()
  for (const [index, source] of pages.entries()) {
    const canvas = source.canvas
    if (!canvas || !canvas.width || !canvas.height || canvas.width * canvas.height > 100_000_000) {
      throw new Error('Invalid PDF page dimensions')
    }
    const width = source.width ?? canvas.width * 72 / ppi
    const height = source.height ?? canvas.height * 72 / ppi
    assertPageSize(width, height)
    const encoded = await encodeCanvas(canvas, quality)
    const image: PDFImage = encoded.kind === 'jpg'
      ? await doc.embedJpg(encoded.bytes)
      : await doc.embedPng(encoded.bytes)
    const page = doc.addPage([width, height])
    page.drawImage(image, { x: 0, y: 0, width, height })
    const rotation = source.rotation ?? options?.rotations?.[index] ?? 0
    const normalized = normalizeRotation(rotation)
    if (normalized) page.setRotation(degrees(normalized))
  }
  applyPdfMetadata(doc, defaultPdfMetadata(options?.metadata))
  if (options?.xmp) writePdfXmpMetadata(doc, options.xmp)
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false })
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return new Blob([buffer], { type: 'application/pdf' })
}

/** Existing API: one canvas per page, each sized from the canvas at `ppi`. */
export async function canvasPagesToPdf(
  pages: readonly HTMLCanvasElement[],
  ppi = 72,
  quality = 0.92,
  options?: PdfExportOptions,
): Promise<Blob> {
  return canvasPageSourcesToPdf(pages.map(canvas => ({ canvas })), ppi, quality, options)
}
