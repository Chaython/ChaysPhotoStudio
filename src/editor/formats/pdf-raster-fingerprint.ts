/** Deterministic fingerprints of an imported PDF page and its rendered raster. */

const encoder = new TextEncoder()

/** True for the canonical version-one SHA-256 fingerprint spelling. */
export function isCanonicalPdfFingerprint(value: unknown): value is string {
  return typeof value === 'string' && /^sha256-v1:[0-9a-f]{64}$/.test(value)
}

/**
 * Fingerprint every pixel of a canvas with SHA-256.
 *
 * The fingerprint is stored when a PDF page is imported. The exporter compares
 * it with the live raster before it reuses the original PDF page content, so a
 * pixel edit can never be silently discarded in favor of the untouched source.
 *
 * Version 1 hashes one byte stream that starts with the exact canvas
 * dimensions and continues with the exact RGBA bytes returned by the canvas.
 */
export async function pdfRasterFingerprint(
  canvas: HTMLCanvasElement,
): Promise<string | undefined> {
  if (!canvas?.width || !canvas?.height) return undefined
  const context = canvas.getContext('2d')
  if (!context) return undefined
  let data: Uint8ClampedArray
  try {
    data = context.getImageData(0, 0, canvas.width, canvas.height).data
  } catch {
    return undefined
  }
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return undefined
  try {
    const header = encoder.encode(`${canvas.width}x${canvas.height}:`)
    const payload = new Uint8Array(header.length + data.byteLength)
    payload.set(header)
    payload.set(data, header.length)
    const digest = new Uint8Array(await subtle.digest('SHA-256', payload))
    const hex = Array.from(digest, value =>
      value.toString(16).padStart(2, '0')).join('')
    return `sha256-v1:${hex}`
  } catch {
    return undefined
  }
}

/**
 * Bind a rendered-raster fingerprint to its source container and page.
 *
 * The raster digest proves that the visible pixels did not change. This
 * composite digest additionally proves that the pixels still belong to the
 * named one-based source page of the named PDF container.
 */
export async function pdfSourcePageFingerprint(
  sourcePdfId: string | undefined,
  pageNumber: number,
  rasterFingerprint: string,
): Promise<string | undefined> {
  if (!Number.isSafeInteger(pageNumber) || pageNumber <= 0) return undefined
  if (!isCanonicalPdfFingerprint(rasterFingerprint)) return undefined
  const container = sourcePdfId?.trim() ?? ''
  if (!container || container.length > 200 || /[\u0000-\u001f\u007f]/.test(container)) return undefined
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return undefined
  try {
    const payload = encoder.encode(
      `pdf-page-v1:${container}:${pageNumber}:${rasterFingerprint}`,
    )
    const digest = new Uint8Array(await subtle.digest('SHA-256', payload))
    const hex = Array.from(digest, value =>
      value.toString(16).padStart(2, '0')).join('')
    return `sha256-v1:${hex}`
  } catch {
    return undefined
  }
}
