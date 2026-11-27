import { createCanvas, ctx2d } from '../utils/canvas'

/** Maximum recovered PDF image side and total source pixels per image. */
export const MAX_PDF_RECOVERED_IMAGE_EDGE = 8192
export const MAX_PDF_RECOVERED_IMAGE_PIXELS = 16_000_000

interface PdfJsImageData {
  width?: unknown
  height?: unknown
  kind?: unknown
  data?: unknown
  bitmap?: unknown
}

export interface PdfImagePixelSize {
  width: number
  height: number
  pixels: number
}

export interface PdfImagePixels extends PdfImagePixelSize {
  rgba: Uint8ClampedArray
}

/** Validate the shape and size of a PDF.js image object before allocating. */
export function pdfImagePixelSize(data: unknown): PdfImagePixelSize | null {
  if (!data || typeof data !== 'object') return null
  const { width, height } = data as PdfJsImageData
  if (typeof width !== 'number' || typeof height !== 'number' ||
      !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 ||
      width > MAX_PDF_RECOVERED_IMAGE_EDGE || height > MAX_PDF_RECOVERED_IMAGE_EDGE) {
    return null
  }
  const pixels = width * height
  if (!Number.isSafeInteger(pixels) || pixels > MAX_PDF_RECOVERED_IMAGE_PIXELS) return null
  return { width, height, pixels }
}

/**
 * Expand PDF.js packed RGB/RGBA/1-bit image data into RGBA bytes. Pure so the
 * conversion can be validated without a DOM; the canvas wrapper below applies
 * the result. Returns null for masks and unsupported kinds.
 */
export function pdfImagePixels(data: unknown): PdfImagePixels | null {
  const size = pdfImagePixelSize(data)
  if (!size) return null
  const source = data as PdfJsImageData
  const raw = source.data
  const kind = source.kind
  if (!raw || typeof (raw as ArrayLike<number>).length !== 'number') return null
  const bytes = raw as ArrayLike<number>
  const rgba = new Uint8ClampedArray(size.width * size.height * 4)

  if (kind === 2) { // ImageKind.RGB_24BPP
    const needed = size.width * size.height * 3
    if (bytes.length < needed) return null
    for (let i = 0, j = 0; i < needed; i += 3, j += 4) {
      rgba[j] = Number(bytes[i]) & 255
      rgba[j + 1] = Number(bytes[i + 1]) & 255
      rgba[j + 2] = Number(bytes[i + 2]) & 255
      rgba[j + 3] = 255
    }
  } else if (kind === 3) { // ImageKind.RGBA_32BPP
    const needed = size.width * size.height * 4
    if (bytes.length < needed) return null
    for (let i = 0; i < needed; i++) rgba[i] = Number(bytes[i]) & 255
  } else if (kind === 1) { // ImageKind.GRAYSCALE_1BPP
    const rowBytes = (size.width + 7) >> 3
    if (bytes.length < rowBytes * size.height) return null
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        const bit = (Number(bytes[y * rowBytes + (x >> 3)]) >> (7 - (x & 7))) & 1
        const value = bit ? 255 : 0
        const j = (y * size.width + x) * 4
        rgba[j] = value
        rgba[j + 1] = value
        rgba[j + 2] = value
        rgba[j + 3] = 255
      }
    }
  } else {
    return null
  }

  return { ...size, rgba }
}

/**
 * Convert a PDF.js image object (`kind` + packed bytes, or an ImageBitmap) into
 * a canvas that the smart-object renderer can transform. Returns null for
 * malformed, oversized, mask-only or unsupported data so the authoritative PDF
 * page raster remains the only visual reference for those images.
 */
export function pdfImageCanvas(data: unknown): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const size = pdfImagePixelSize(data)
  if (!size) return null
  const source = data as PdfJsImageData
  let canvas: HTMLCanvasElement
  let ctx: CanvasRenderingContext2D
  try {
    canvas = createCanvas(size.width, size.height)
    ctx = ctx2d(canvas)
  } catch {
    return null
  }

  // Browser PDF.js builds often hand back a decoded ImageBitmap.
  if (source.bitmap && typeof source.bitmap === 'object') {
    try {
      ctx.drawImage(source.bitmap as CanvasImageSource, 0, 0, size.width, size.height)
      return canvas
    } catch {
      // Fall through to packed image data when available.
    }
  }

  const pixels = pdfImagePixels(data)
  if (!pixels) return null
  try {
    const image = ctx.createImageData(pixels.width, pixels.height)
    image.data.set(pixels.rgba)
    ctx.putImageData(image, 0, 0)
    return canvas
  } catch {
    return null
  }
}

/**
 * Crop one tile out of a PDF.js inline-image atlas. Returns null when the
 * rectangle is malformed or outside the decoded source so the page raster stays
 * authoritative for that placement.
 */
export function pdfImageCropCanvas(
  source: HTMLCanvasElement,
  rect: { x: number; y: number; width: number; height: number },
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const { x, y, width, height } = rect
  if (![x, y, width, height].every(Number.isInteger) ||
      x < 0 || y < 0 || width < 1 || height < 1 ||
      x + width > source.width || y + height > source.height ||
      width * height > MAX_PDF_RECOVERED_IMAGE_PIXELS) return null
  try {
    const canvas = createCanvas(width, height)
    ctx2d(canvas).drawImage(source, x, y, width, height, 0, 0, width, height)
    return canvas
  } catch {
    return null
  }
}
