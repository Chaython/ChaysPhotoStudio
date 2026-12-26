import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import {
  PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFPageLeaf,
  PDFRawStream, PDFRef, PDFStream, PDFString, StandardFonts, TextAlignment,
  TextRenderingMode, beginText, concatTransformationMatrix, decodePDFRawStream, degrees,
  endText, LineCapStyle, LineJoinStyle, lineTo, moveTo, popGraphicsState, pushGraphicsState,
  rgb, rotateAndSkewTextRadiansAndTranslate, setFontAndSize, setLineCap, setLineJoin,
  setLineWidth, setTextRenderingMode, showText, stroke, type PDFPage,
} from 'pdf-lib'
import {
  documentToVectorPdf, isStructuredTextLayer, isVectorShapeLayer, pdfBlendModeFor, shapePathData,
  type PdfFontLoader, type VectorPdfOptions,
} from '../src/editor/formats/pdf-export'
import {
  pdfEditableChoiceWidgets, pdfEditableLinkAnnotations, pdfEditableMarkupAnnotations,
  pdfEditableText, pdfEditableTextWidgets, pdfEditableVectors, pdfInvisibleTextIndexes,
  type PdfTextItem,
} from '../src/editor/formats/pdf-native'
import { pdfLayerKey } from '../src/editor/formats/pdf-layer-key'
import { normalizePdfAnnotationId } from '../src/editor/formats/pdf-annotation-identity'
import {
  pdfRasterFingerprint,
  pdfSourcePageFingerprint,
} from '../src/editor/formats/pdf-raster-fingerprint'
import { PdfSourceIndex } from '../src/editor/formats/pdf-source-index'
import { pdfSourcePageNumberForExport } from '../src/editor/formats/pdf-page-groups'
import { DEFAULT_SHAPE } from '../src/editor/engine/defaults'
import type { BlendIfSettings, Layer, PdfSourceNamedDestination, PdfSourceOutline, PdfSourceOutlineDest, PsDocument, ShapeSpec, TextSpec } from '../src/editor/types'
import { writePdfNamedDestinations, writePdfOutline } from '../src/editor/formats/pdf-vector-export'

// Real 1x1 payloads: pdf-lib validates the JPEG SOI/EOI and PNG signature.
const jpeg = Uint8Array.from(Buffer.from(
  '/9j/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKpgA//Z',
  'base64',
))
const png = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
))

let opaqueFill = false
let opaqueDraw = false

/** A small deterministic canvas used to verify exported pixel redaction. */
class PixelCanvas {
  private _width = 1
  private _height = 1
  private pixels = new Uint8ClampedArray(4)

  constructor(width = 1, height = 1) {
    this.width = width
    this.height = height
  }

  get width(): number { return this._width }
  set width(value: number) {
    this._width = Math.max(1, Math.round(value))
    this.pixels = new Uint8ClampedArray(this._width * this._height * 4)
  }

  get height(): number { return this._height }
  set height(value: number) {
    this._height = Math.max(1, Math.round(value))
    this.pixels = new Uint8ClampedArray(this._width * this._height * 4)
  }

  fill(color: readonly [number, number, number, number]): void {
    for (let index = 0; index < this.pixels.length; index += 4) {
      this.pixels[index] = color[0]
      this.pixels[index + 1] = color[1]
      this.pixels[index + 2] = color[2]
      this.pixels[index + 3] = color[3]
    }
  }

  pixel(x: number, y: number): readonly [number, number, number, number] {
    const offset = (y * this.width + x) * 4
    return [
      this.pixels[offset], this.pixels[offset + 1],
      this.pixels[offset + 2], this.pixels[offset + 3],
    ]
  }

  rawPixels(): Uint8ClampedArray {
    return this.pixels
  }

  getContext(kind: string): CanvasRenderingContext2D | null {
    if (kind !== '2d') return null
    const canvas = this
    const context = {
      globalCompositeOperation: 'source-over',
      fillStyle: '#000000',
      save: () => {},
      restore: () => {},
      drawImage: (source: PixelCanvas) => {
        opaqueDraw = true
        if (!(source instanceof PixelCanvas)) return
        const width = Math.min(canvas.width, source.width)
        const height = Math.min(canvas.height, source.height)
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const destination = (y * canvas.width + x) * 4
            const sourceOffset = (y * source.width + x) * 4
            const sourceAlpha = source.pixels[sourceOffset + 3] / 255
            const destinationAlpha = canvas.pixels[destination + 3] / 255
            const outputAlpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha)
            for (let channel = 0; channel < 3; channel++) {
              const sourceValue = source.pixels[sourceOffset + channel]
              const destinationValue = canvas.pixels[destination + channel]
              canvas.pixels[destination + channel] = outputAlpha > 0
                ? (sourceValue * sourceAlpha + destinationValue * destinationAlpha * (1 - sourceAlpha)) / outputAlpha
                : 0
            }
            canvas.pixels[destination + 3] = outputAlpha * 255
          }
        }
      },
      fillRect: (x: number, y: number, width: number, height: number) => {
        const normalized = context.fillStyle.toLowerCase()
        const white = normalized === '#fff' || normalized === '#ffffff'
        if (white) opaqueFill = true
        const left = Math.max(0, Math.floor(x))
        const top = Math.max(0, Math.floor(y))
        const right = Math.min(canvas.width, Math.ceil(x + width))
        const bottom = Math.min(canvas.height, Math.ceil(y + height))
        for (let row = top; row < bottom; row++) {
          for (let column = left; column < right; column++) {
            const offset = (row * canvas.width + column) * 4
            if (context.globalCompositeOperation === 'destination-out') {
              canvas.pixels[offset + 3] = 0
            } else {
              canvas.pixels[offset] = white ? 255 : 0
              canvas.pixels[offset + 1] = white ? 255 : 0
              canvas.pixels[offset + 2] = white ? 255 : 0
              canvas.pixels[offset + 3] = 255
            }
          }
        }
      },
      getContextAttributes: () => ({ colorType: 'unorm8', colorSpace: 'srgb' }),
      getImageData: () => canvas.getImageData(),
    }
    return context as unknown as CanvasRenderingContext2D
  }

  getImageData(): { data: Uint8ClampedArray; width: number; height: number } {
    return {
      data: new Uint8ClampedArray(this.pixels),
      width: this.width,
      height: this.height,
    }
  }

  toBlob(callback: (blob: Blob) => void, type: string, quality?: number): void {
    void (async () => {
      const image = sharp(Buffer.from(this.pixels), {
        raw: { width: this.width, height: this.height, channels: 4 },
      })
      const bytes = type === 'image/jpeg'
        ? await image.jpeg({ quality: Math.round((quality ?? 0.92) * 100) }).toBuffer()
        : await image.png().toBuffer()
      const blobBytes = new Uint8Array(bytes.byteLength)
      blobBytes.set(bytes)
      callback(new Blob([blobBytes.buffer], { type }))
    })()
  }
}

/** Present the deterministic canvas through the browser canvas type. */
function asHtmlCanvas(canvas: PixelCanvas): HTMLCanvasElement {
  return canvas as unknown as HTMLCanvasElement
}

const fakeDocument = {
  createElement: (tag: string) => {
    assert.equal(tag, 'canvas')
    return new PixelCanvas(1, 1)
  },
}
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: fakeDocument,
})

function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = new PixelCanvas(width, height)
  canvas.toBlob = (cb: (blob: Blob) => void, type: string) => {
    assert.equal(type, 'image/png')
    cb(new Blob([png], { type: 'image/png' }))
  }
  return asHtmlCanvas(canvas)
}

/** The production SHA-256 fingerprint of a deterministic validator canvas. */
function testRasterFingerprint(canvas: HTMLCanvasElement): string | undefined {
  if (!(canvas instanceof PixelCanvas)) return undefined
  const digest = createHash('sha256')
    .update(`${canvas.width}x${canvas.height}:`)
    .update(canvas.rawPixels())
    .digest('hex')
  return `sha256-v1:${digest}`
}

/** The production source-page fingerprint, computed synchronously by Node. */
function testSourcePageFingerprint(
  sourcePdfId: string,
  pageNumber: number,
  rasterFingerprint: string,
): string {
  const digest = createHash('sha256')
    .update(`pdf-page-v1:${sourcePdfId}:${pageNumber}:${rasterFingerprint}`)
    .digest('hex')
  return `sha256-v1:${digest}`
}

/** Bind a visual-reference layer to its retained source container and page. */
async function bindPdfVisualReference(
  layer: Layer,
  sourcePdfId: string,
  pageNumber = 1,
): Promise<Layer> {
  const rasterFingerprint = typeof layer.pdfSource?.sourceRasterFingerprint === 'string'
    ? layer.pdfSource.sourceRasterFingerprint
    : layer.canvas ? await pdfRasterFingerprint(layer.canvas) : undefined
  assert.ok(typeof rasterFingerprint === 'string')
  return {
    ...layer,
    pdfSource: {
      ...layer.pdfSource,
      sourcePdfId,
      sourcePageFingerprint: await pdfSourcePageFingerprint(
        sourcePdfId, pageNumber, rasterFingerprint),
    },
  }
}

function makeLayer(partial: Partial<Layer>): Layer {
  const source = partial.pdfSource
  let pdfSource = source && source.sourceFormat === 'pdf' && source.pageNumber === undefined
    ? { pageNumber: 1, ...source }
    : source
  if (pdfSource?.sourceFormat === 'pdf' && pdfSource.visualReference === true &&
      typeof pdfSource.sourceRasterFingerprint !== 'string' && partial.canvas) {
    const fingerprint = testRasterFingerprint(partial.canvas)
    if (fingerprint) pdfSource = { ...pdfSource, sourceRasterFingerprint: fingerprint }
  }
  return {
    id: `layer-${Math.random()}`,
    name: 'Layer',
    kind: 'raster',
    visible: true,
    opacity: 100,
    blendMode: 'normal',
    locked: false,
    clipped: false,
    canvas: null,
    source: null,
    transform: null,
    smartFilters: [],
    mask: null,
    maskEnabled: true,
    vectorMask: null,
    adjustment: null,
    text: null,
    shape: null,
    blendIf: null,
    fx: null,
    _v: 1,
    ...partial,
    ...(pdfSource ? { pdfSource } : {}),
  } as unknown as Layer
}

function makeShape(partial: Partial<ShapeSpec> = {}): ShapeSpec {
  return {
    shape: 'rect',
    x: 10, y: 10, w: 100, h: 50, radius: 0,
    fill: '#ff0000', fillOpacity: 100,
    stroke: '#0000ff', strokeWidth: 2, strokeOpacity: 100,
    strokeAlign: 'center', dash: 'solid',
    sides: 5, starInset: 45,
    ...partial,
  }
}

function makeText(partial: Partial<TextSpec> = {}): TextSpec {
  return {
    content: 'Hello PDF',
    fontFamily: 'Arial',
    fontSize: 20,
    color: '#112233',
    bold: false,
    italic: false,
    align: 'left',
    lineHeight: 1.2,
    tracking: 0,
    x: 10,
    y: 10,
    ...partial,
  }
}

const pdfFontLoader: PdfFontLoader = async (_role, _style, fileName) => {
  try {
    return new Uint8Array(readFileSync(join('public', 'fonts', fileName)))
  } catch {
    return null
  }
}

function makeDoc(layers: Layer[], extra: Partial<PsDocument> = {}): PsDocument {
  const liveSource = extra.pdfSource
  const durableOwnership = extra.pdfSourceOwnership
  const validSourceId = (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined
    const text = value.trim()
    return text && text.length <= 200 && !/[\u0000-\u001f\u007f]/.test(text)
      ? text
      : undefined
  }
  const liveSourceId = validSourceId(liveSource?.sourcePdfId)
  const durableSourceId = validSourceId(durableOwnership?.sourcePdfId)
  const bytes = liveSource?.bytes
  const derivedSourceId = bytes?.byteLength
    ? `validator-${createHash('sha256').update(bytes).digest('hex').slice(0, 24)}`
    : undefined
  // A retained source without explicit container evidence gets a deterministic
  // fixture identity. Explicit malformed or disagreeing evidence is preserved
  // so the production fail-closed paths remain observable.
  const sourcePdfId = liveSourceId ?? durableSourceId ??
    (!durableOwnership ? derivedSourceId : undefined)
  const boundLayers = sourcePdfId ? layers.map(layer => {
    const source = layer.pdfSource
    if (!source || source.sourceFormat !== 'pdf') return layer
    const hasSourceId = Object.prototype.hasOwnProperty.call(source, 'sourcePdfId')
    let pdfSource = hasSourceId ? source : { ...source, sourcePdfId }
    if (pdfSource.visualReference === true &&
        !Object.prototype.hasOwnProperty.call(pdfSource, 'sourcePageFingerprint') &&
        layer.canvas) {
      const rasterFingerprint = typeof pdfSource.sourceRasterFingerprint === 'string'
        ? pdfSource.sourceRasterFingerprint
        : testRasterFingerprint(layer.canvas)
      const pageNumber = pdfSource.pageNumber
      if (rasterFingerprint && Number.isSafeInteger(pageNumber) && (pageNumber as number) > 0) {
        pdfSource = {
          ...pdfSource,
          sourcePageFingerprint: testSourcePageFingerprint(
            sourcePdfId, pageNumber as number, rasterFingerprint),
        }
      }
    }
    return pdfSource === source ? layer : { ...layer, pdfSource }
  }) : layers
  const boundExtra = liveSource && sourcePdfId &&
      !Object.prototype.hasOwnProperty.call(liveSource, 'sourcePdfId')
    ? { ...extra, pdfSource: { ...liveSource, sourcePdfId } }
    : extra
  return {
    width: 200,
    height: 100,
    layers: boundLayers,
    resolutionPpi: 100,
    channelView: 'rgb',
    channelTarget: 'composite',
    previewFilter: null,
    previewAdjustment: null,
    _stroke: null,
    _liveDrag: null,
    activeArtboardId: null,
    ...boundExtra,
  } as unknown as PsDocument
}

async function loadPdf(blob: Blob): Promise<PDFDocument> {
  return PDFDocument.load(new Uint8Array(await blob.arrayBuffer()), { updateMetadata: false })
}

async function pdfjsAnnotations(blob: Blob): Promise<Array<{
  id?: string
  subtype?: string
  annotationFlags?: number
  fieldType?: string
  fieldName?: string
  fieldValue?: string | string[]
  required?: boolean
  alternativeText?: string
  fieldFlags?: number
  combo?: boolean
  multiSelect?: boolean
  options?: Array<{ exportValue?: string; displayValue?: string }>
  url?: string
  dest?: unknown
  contentsObj?: { str?: string }
  quadPoints?: number[]
  rect?: number[]
  inkLists?: ArrayLike<number>[]
  vertices?: ArrayLike<number>
  lineCoordinates?: number[]
  borderStyle?: { width?: number; rawWidth?: number }
  password?: boolean
  actions?: unknown
}>> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  } as never)
  const pdf = await task.promise
  try {
    const page = await pdf.getPage(1)
    return await page.getAnnotations() as never
  } finally {
    await task.destroy()
  }
}

async function pdfjsLayerNames(blob: Blob): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  } as never)
  const pdf = await task.promise
  try {
    const config = await pdf.getOptionalContentConfig()
    return [...config].map(([, group]) => group.name).sort()
  } finally {
    await task.destroy()
  }
}

/** The text layers the import recovers from a page of a PDF. */
async function pdfjsRecoveredTextLayers(bytes: Uint8Array): Promise<Layer[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    // PDF.js hands the buffer to its worker, so the caller keeps its own copy.
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  } as never)
  const pdf = await task.promise
  try {
    const page = await pdf.getPage(1)
    const viewport = page.getViewport({ scale: 1 })
    const { items, styles } = await page.getTextContent({ disableNormalization: false })
    const list = await page.getOperatorList()
    // PDF.js marks some items as marked content instead of text.
    const textItems = items as unknown as PdfTextItem[]
    const invisible = pdfInvisibleTextIndexes(list, pdfjs.OPS, textItems)
    const recovered = pdfEditableText({ items: textItems, styles }, viewport.transform as
      [number, number, number, number, number, number],
      viewport.width, viewport.height, 1, invisible)
    return recovered.map(parsed => makeLayer({
      kind: 'text',
      name: parsed.name,
      visible: false,
      text: makeText(parsed.text as Partial<TextSpec>),
      pdfSource: { ...(parsed.metadata ?? {}), defaultHidden: true },
    }))
  } finally {
    await task.destroy()
  }
}

/** Extract text the way a viewer's copy/search feature does. */
async function extractedText(blob: Blob, pageNumber = 1): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  } as never)
  const pdf = await task.promise
  try {
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    return content.items.map(item => ('str' in item ? item.str : '')).join(' ')
  } finally {
    await task.destroy()
  }
}

/** The text of a page with the position of every run, in PDF points. */
async function extractedTextItems(
  blob: Blob, pageNumber = 1,
): Promise<Array<{ text: string; x: number; y: number }>> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  } as never)
  const pdf = await task.promise
  try {
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    return content.items
      .filter(item => 'str' in item)
      .map(item => ({
        text: item.str,
        x: item.transform[4] as number,
        y: item.transform[5] as number,
      }))
  } finally {
    await task.destroy()
  }
}

function imageXObjectCount(page: PDFPage): number {
  const resources = page.node.Resources()
  if (!resources) return 0
  const xobjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict)
  if (!xobjects) return 0
  let count = 0
  for (const [, ref] of xobjects.entries()) {
    const object = page.doc.context.lookup(ref)
    if (object instanceof PDFRawStream &&
        object.dict.lookup(PDFName.of('Subtype'))?.toString() === '/Image') count++
  }
  return count
}

/** The alpha masks of the image XObjects embedded in a PDF page. */
function imageAlphaMasks(page: PDFPage): Array<{ width: number; height: number; alpha: Uint8Array }> {
  const resources = page.node.Resources()
  if (!resources) return []
  const xobjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict)
  if (!xobjects) return []
  const masks: Array<{ width: number; height: number; alpha: Uint8Array }> = []
  for (const [, ref] of xobjects.entries()) {
    const image = page.doc.context.lookup(ref)
    if (!(image instanceof PDFRawStream) ||
        image.dict.lookup(PDFName.of('Subtype'))?.toString() !== '/Image') continue
    const width = image.dict.lookupMaybe(PDFName.of('Width'), PDFNumber)?.asNumber() ?? 0
    const height = image.dict.lookupMaybe(PDFName.of('Height'), PDFNumber)?.asNumber() ?? 0
    const maskRef = image.dict.get(PDFName.of('SMask'))
    const mask = maskRef ? page.doc.context.lookup(maskRef) : null
    if (!(mask instanceof PDFRawStream) || width < 1 || height < 1) continue
    const decoded = decodePDFRawStream(mask).decode()
    // PDF image masks may be grayscale or RGBA. Normalize them to one alpha
    // byte per pixel so the assertions do not depend on the encoder's choice.
    const alpha = new Uint8Array(width * height)
    if (decoded.length === alpha.length * 4) {
      for (let index = 0; index < alpha.length; index++) alpha[index] = decoded[index * 4]
    } else {
      alpha.set(decoded.subarray(0, alpha.length))
    }
    masks.push({ width, height, alpha })
  }
  return masks
}

/** Decode the JPEG image XObjects of a page into raw RGBA pixels. */
async function pageJpegPixels(page: PDFPage): Promise<Array<{
  width: number
  height: number
  data: Buffer
}>> {
  const resources = page.node.Resources()
  if (!resources) return []
  const xobjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict)
  if (!xobjects) return []
  const images: Array<{ width: number; height: number; data: Buffer }> = []
  for (const [, ref] of xobjects.entries()) {
    const image = page.doc.context.lookup(ref)
    if (!(image instanceof PDFRawStream) ||
        image.dict.lookup(PDFName.of('Subtype'))?.toString() !== '/Image') continue
    const filter = image.dict.lookup(PDFName.of('Filter'))
    const filters = filter instanceof PDFArray
      ? filter.asArray().map(value => value.toString())
      : filter instanceof PDFName ? [filter.toString()] : []
    if (!filters.includes('/DCTDecode')) continue
    const decoded = await sharp(Buffer.from(image.getContents())).raw()
      .toBuffer({ resolveWithObject: true })
    images.push({
      width: decoded.info.width,
      height: decoded.info.height,
      data: decoded.data,
    })
  }
  return images
}

/** The form XObjects of a page: the original content of an imported page. */
function formXObjects(page: PDFPage): PDFRawStream[] {
  const resources = page.node.Resources()
  if (!resources) return []
  const xobjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict)
  if (!xobjects) return []
  const forms: PDFRawStream[] = []
  for (const [, ref] of xobjects.entries()) {
    const object = page.doc.context.lookup(ref)
    if (object instanceof PDFRawStream &&
        object.dict.lookup(PDFName.of('Subtype'))?.toString() === '/Form') forms.push(object)
  }
  return forms
}

function fontDictionaries(page: PDFPage): PDFDict[] {
  const resources = page.node.Resources()
  if (!resources) return []
  const fonts = resources.lookupMaybe(PDFName.of('Font'), PDFDict)
  if (!fonts) return []
  const out: PDFDict[] = []
  for (const [, ref] of fonts.entries()) {
    const object = page.doc.context.lookup(ref)
    if (object instanceof PDFDict) out.push(object)
  }
  return out
}

/** The JavaScript actions of a document. */
function javascriptActions(doc: PDFDocument): number {
  let count = 0
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue
    const type = object.lookupMaybe(PDFName.of('S'), PDFName)?.decodeText()
    if (type === 'JavaScript') count++
  }
  return count
}

function contentStream(page: PDFPage): string {
  const contents = page.node.normalizedEntries().Contents
  if (!contents) return ''
  const chunks: Uint8Array[] = []
  for (let i = 0; i < contents.size(); i++) {
    const object = page.doc.context.lookup(contents.get(i))
    if (object instanceof PDFRawStream) chunks.push(decodePDFRawStream(object).decode())
    else if (object) {
      const maybeStream = object as unknown as { asUint8Array?: () => Uint8Array }
      if (typeof maybeStream.asUint8Array === 'function') chunks.push(maybeStream.asUint8Array())
    }
  }
  const bytes = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return new TextDecoder('latin1').decode(bytes)
}

// ---------- geometry ----------
assert.equal(shapePathData(makeShape({ shape: 'line', x: 1, y: 2, w: 3, h: 4 })), 'M 1 2 L 4 6')
assert.equal(shapePathData(makeShape()), 'M 10 10 L 110 10 L 110 60 L 10 60 Z')
const ellipse = shapePathData(makeShape({ shape: 'ellipse' }))
assert.match(ellipse, /^M 110 35 C /)
assert.equal((ellipse.match(/ C /g) ?? []).length, 4)
const rounded = shapePathData(makeShape({ shape: 'rounded-rect', radius: 8 }))
assert.equal((rounded.match(/ C /g) ?? []).length, 4)
assert.match(rounded, / Z$/)
const star = shapePathData(makeShape({ shape: 'star', sides: 5 }))
assert.equal((star.match(/ L /g) ?? []).length, 9)
assert.match(star, / Z$/)
const bezier = shapePathData(makeShape({
  shape: 'path',
  pathAnchors: [
    { x: 0, y: 0, inX: 0, inY: 0, outX: 10, outY: 0, pair: true },
    { x: 20, y: 20, inX: -10, inY: 0, outX: 0, outY: 0, pair: true },
  ],
  pathClosed: true,
}))
assert.equal(bezier, 'M 0 0 C 10 0 10 20 20 20 C 20 20 0 0 0 0 Z')

// ---------- blend mapping ----------
assert.equal(pdfBlendModeFor('multiply'), 'Multiply')
assert.equal(pdfBlendModeFor('normal'), 'Normal')
assert.equal(pdfBlendModeFor('hue'), 'Hue')
assert.equal(pdfBlendModeFor('saturation'), 'Saturation')
assert.equal(pdfBlendModeFor('color'), 'Color')
assert.equal(pdfBlendModeFor('luminosity'), 'Luminosity')
assert.equal(pdfBlendModeFor('linear-dodge'), null)

const shapeLayer = makeLayer({ kind: 'shape', shape: makeShape() })
const options = (prepareLayer: VectorPdfOptions['prepareLayer'] = () => null): VectorPdfOptions => ({
  metadata: { title: 'Vector Page', author: 'Studio' },
  prepareLayer,
  flatten: () => fakeCanvas(200, 100),
  flattenPage: (_layers, width, height) => fakeCanvas(width, height),
  fontLoader: pdfFontLoader,
})

// ---------- gradient meshes use their rendered preview, not a flat vector fill ----------
const meshLayer = makeLayer({
  kind: 'shape',
  name: 'Gradient Mesh',
  shape: makeShape({
    fill: '#00ff00',
    gradientMesh: {
      rows: 2,
      columns: 2,
      nodes: [
        { u: 0, v: 0, color: '#ff0000', opacity: 100 },
        { u: 1, v: 0, color: '#00ff00', opacity: 100 },
        { u: 0, v: 1, color: '#0000ff', opacity: 100 },
        { u: 1, v: 1, color: '#ffffff', opacity: 100 },
      ],
    },
  }),
})
assert.equal(isVectorShapeLayer(shapeLayer), true)
assert.equal(isVectorShapeLayer(meshLayer), false,
  'gradient-mesh shapes must not use the native PDF vector fill path')

let meshPrepared = 0
const meshMixedResult = await documentToVectorPdf(makeDoc([shapeLayer, meshLayer]), options(layer => {
  if (!layer.shape?.gradientMesh) return null
  meshPrepared++
  return fakeCanvas(20, 10)
}))
assert.equal(meshMixedResult.flattened, false)
assert.equal(meshMixedResult.vectorLayers, 1,
  'ordinary shapes in a mixed page remain native vectors')
assert.equal(meshMixedResult.rasterLayers, 1,
  'the gradient-mesh shape is exported as a raster preview')
assert.equal(meshPrepared, 1,
  'the gradient-mesh layer must be prepared through the editor renderer')
const meshMixedPage = (await loadPdf(meshMixedResult.blob)).getPages()[0]
assert.equal(imageXObjectCount(meshMixedPage), 1,
  'the prepared gradient-mesh preview is embedded in the PDF')
assert.match(contentStream(meshMixedPage), /\bDo\b/,
  'the PDF draws the prepared gradient-mesh preview')
assert.match(contentStream(meshMixedPage), /(?:^|\n)B\n/,
  'the ordinary shape remains a native PDF path')

let meshPageFlattened = 0
let meshDocumentFlattened = 0
const meshOnlyResult = await documentToVectorPdf(makeDoc([meshLayer]), {
  ...options(),
  flatten: () => {
    meshDocumentFlattened++
    return fakeCanvas(200, 100)
  },
  flattenPage: (_layers, width, height) => {
    meshPageFlattened++
    return fakeCanvas(width, height)
  },
})
assert.equal(meshOnlyResult.flattened, true,
  'a mesh-only page falls back to a flattened rendered page')
assert.equal(meshPageFlattened, 1,
  'the mesh-only page uses the page-local fallback renderer')
assert.equal(meshDocumentFlattened, 0,
  'the page-local fallback avoids the unscoped document composite')
assert.equal(meshOnlyResult.vectorLayers, 0)
assert.equal(meshOnlyResult.rasterLayers, 0)

// ---------- vector-only page ----------
let prepareCalled = false
let flattenCalled = false
const vectorResult = await documentToVectorPdf(makeDoc([shapeLayer]), {
  ...options(() => { prepareCalled = true; return null }),
  flatten: () => { flattenCalled = true; return fakeCanvas(200, 100) },
})
assert.equal(vectorResult.flattened, false)
assert.equal(vectorResult.vectorLayers, 1)
assert.equal(vectorResult.textLayers, 0)
assert.equal(vectorResult.rasterLayers, 0)
assert.equal(vectorResult.signatureFields, 0)
assert.equal(prepareCalled, false)
assert.equal(flattenCalled, false)
const vectorDoc = await loadPdf(vectorResult.blob)
assert.equal(vectorDoc.getPageCount(), 1)
assert.equal(vectorDoc.getTitle(), 'Vector Page')
assert.equal(vectorDoc.getAuthor(), 'Studio')
const [vectorPage] = vectorDoc.getPages()
assert.deepEqual(vectorPage.getSize(), { width: 144, height: 72 })
assert.equal(imageXObjectCount(vectorPage), 0)
const vectorContent = contentStream(vectorPage)
assert.match(vectorContent, / m\b/)
assert.match(vectorContent, / l\b/)
assert.match(vectorContent, /(?:^|\n)B\n/)

// ---------- scale keeps paths and scales the page ----------
const scaledResult = await documentToVectorPdf(makeDoc([shapeLayer]), {
  ...options(), scale: 2,
})
const scaledDoc = await loadPdf(scaledResult.blob)
assert.deepEqual(scaledDoc.getPages()[0].getSize(), { width: 288, height: 144 })
assert.equal(imageXObjectCount(scaledDoc.getPages()[0]), 0)

// ---------- raster and text layers are embedded individually ----------
const mixedDoc = makeDoc([
  shapeLayer,
  makeLayer({ kind: 'raster', canvas: fakeCanvas(20, 10), offsetX: 5, offsetY: 6 }),
  makeLayer({ kind: 'text', text: {} as never }),
])
let preparedLayers = 0
const mixedResult = await documentToVectorPdf(mixedDoc, options(layer => {
  preparedLayers++
  return layer.kind === 'text' ? fakeCanvas(200, 100) : null
}))
assert.equal(mixedResult.flattened, false)
assert.equal(mixedResult.vectorLayers, 1)
assert.equal(mixedResult.textLayers, 0)
assert.equal(mixedResult.rasterLayers, 2)
assert.equal(preparedLayers, 1)
const mixedPage = (await loadPdf(mixedResult.blob)).getPages()[0]
assert.equal(imageXObjectCount(mixedPage), 2)
assert.match(contentStream(mixedPage), / Do\b/)

// ---------- exported layers become toggleable PDF optional-content groups ----------
const groupedResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'shape', shape: makeShape(), name: 'Background Shape' }),
  makeLayer({ kind: 'text', text: makeText({ content: 'Grouped text' }), name: 'Headline' }),
  makeLayer({ kind: 'raster', canvas: fakeCanvas(20, 10), name: 'Texture' }),
]), options(() => fakeCanvas(20, 10)))
assert.equal(groupedResult.flattened, false)
assert.equal(groupedResult.layerGroups, 3)
const groupedDoc = await loadPdf(groupedResult.blob)
const groupedPage = groupedDoc.getPages()[0]
const ocProperties = groupedDoc.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
assert.ok(ocProperties, 'catalog carries optional-content properties')
const ocgs = ocProperties.lookupMaybe(PDFName.of('OCGs'), PDFArray)
assert.equal(ocgs?.size(), 3)
const defaultConfig = ocProperties.lookupMaybe(PDFName.of('D'), PDFDict)
assert.equal(defaultConfig?.lookupMaybe(PDFName.of('ON'), PDFArray)?.size(), 3,
  'every exported layer is visible by default')
assert.equal(defaultConfig?.lookupMaybe(PDFName.of('Order'), PDFArray)?.size(), 3)
const ocgNames = (ocgs?.asArray() ?? []).map(ref => {
  const ocg = groupedDoc.context.lookup(ref, PDFDict)
  const name = ocg?.get(PDFName.of('Name'))
  assert.ok(name instanceof PDFString || name instanceof PDFHexString)
  return name.decodeText()
})
assert.deepEqual(ocgNames, ['Background Shape', 'Headline', 'Texture'])
const pageProperties = groupedPage.node.normalizedEntries().Resources
  .lookupMaybe(PDFName.of('Properties'), PDFDict)
assert.equal(pageProperties?.entries().length, 3, 'page resources map /OC names to OCGs')
const groupedContent = contentStream(groupedPage)
for (let index = 0; index < 3; index++) {
  assert.ok(groupedContent.includes(`/OC /ZPL${index} BDC`), `layer ${index} opens /ZPL${index}`)
}
assert.equal((groupedContent.match(/ BDC\b/g) ?? []).length, 3,
  'each exported layer opens exactly one marked-content sequence')
assert.equal((groupedContent.match(/\bEMC\b/g) ?? []).length, 3,
  'each marked-content sequence is closed')
assert.deepEqual(await pdfjsLayerNames(groupedResult.blob),
  ['Background Shape', 'Headline', 'Texture'].sort(),
  'PDF.js exposes the exported layers in its optional-content config')

// ---------- simple text becomes selectable PDF text with an embedded font ----------
const textLayer = makeLayer({ kind: 'text', text: makeText() })
assert.equal(isStructuredTextLayer(textLayer), true)
assert.equal(isStructuredTextLayer(makeLayer({
  kind: 'text', text: makeText({ direction: 'vertical' }),
})), false)
assert.equal(isStructuredTextLayer(makeLayer({
  kind: 'text', text: makeText({ warpStyle: 'arc' }),
})), false)
assert.equal(isStructuredTextLayer(makeLayer({
  kind: 'text', text: makeText({ smallCaps: true }),
})), false)
assert.equal(isStructuredTextLayer(makeLayer({
  kind: 'text', text: makeText({ fontStretch: 'condensed' }),
})), false)
assert.equal(isStructuredTextLayer(makeLayer({
  kind: 'text', text: makeText({ kerning: false }),
})), false)
assert.equal(isStructuredTextLayer(makeLayer({
  kind: 'text', text: makeText({ ligatures: false }),
})), false)
assert.equal(isStructuredTextLayer(makeLayer({
  kind: 'text', text: makeText({ fontWeight: 300 }),
})), false)
assert.equal(isStructuredTextLayer(makeLayer({
  kind: 'text', text: makeText({ underline: true }),
})), true)
assert.equal(isStructuredTextLayer(makeLayer({
  kind: 'text', text: makeText({ underline: true }), opacity: 60,
})), false)

const textResult = await documentToVectorPdf(makeDoc([textLayer]), options())
assert.equal(textResult.flattened, false)
assert.equal(textResult.vectorLayers, 0)
assert.equal(textResult.textLayers, 1)
assert.equal(textResult.rasterLayers, 0)
const textPage = (await loadPdf(textResult.blob)).getPages()[0]
assert.equal(imageXObjectCount(textPage), 0)
const textContent = contentStream(textPage)
assert.match(textContent, /BT/)
assert.match(textContent, /Tj/)
const textFonts = fontDictionaries(textPage)
assert.equal(textFonts.length, 1)
assert.equal(textFonts[0].lookup(PDFName.of('Subtype'))?.toString(), '/Type0')
assert.ok(textFonts[0].lookup(PDFName.of('ToUnicode')), 'text font carries a ToUnicode map')
assert.ok(textFonts[0].lookup(PDFName.of('DescendantFonts')), 'text font has a CID descendant')
assert.equal(await extractedText(textResult.blob), 'Hello PDF', 'text is copyable and searchable')

// CRLF and tabs from pasted content are normalized to real PDF whitespace.
const whitespaceResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'text', text: makeText({ content: 'one\r\ntwo\tthree' }) }),
]), options())
assert.equal(whitespaceResult.textLayers, 1)
assert.equal((await extractedText(whitespaceResult.blob)).replace(/\s+/g, ' ').trim(),
  'one two three')

// Wrapping uses the PDF font metrics and emits one text run per wrapped line.
const wrappedResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    text: makeText({
      content: 'one two three four five six seven eight',
      boxWidth: 70, boxHeight: 100, align: 'center',
    }),
  }),
]), options())
assert.equal(wrappedResult.textLayers, 1)
const wrappedContent = contentStream((await loadPdf(wrappedResult.blob)).getPages()[0])
assert.ok((wrappedContent.match(/ Tm\n/g) ?? []).length >= 2, 'wrapped text uses multiple baselines')

// Tracking and word spacing are emitted glyph by glyph, matching canvas advances.
const trackedResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    text: makeText({ content: 'Track me', tracking: 2, wordSpacing: 3 }),
  }),
]), options())
assert.equal(trackedResult.textLayers, 1)
const trackedPage = (await loadPdf(trackedResult.blob)).getPages()[0]
const trackedContent = contentStream(trackedPage)
assert.ok((trackedContent.match(/Tj/g) ?? []).length >= 'Track me'.length, 'tracked text is positioned per glyph')
assert.equal(fontDictionaries(trackedPage)[0]?.lookup(PDFName.of('Subtype'))?.toString(), '/Type0',
  'later exports in the same session also embed custom fonts')

// ---------- text that needs browser-only layout rasterizes individually ----------
const textFallbackCases: Array<[string, TextSpec]> = [
  ['vertical', makeText({ direction: 'vertical' })],
  ['warped', makeText({ warpStyle: 'arc', warpBend: 30 })],
  ['small caps', makeText({ smallCaps: true })],
  ['no kerning', makeText({ kerning: false })],
  ['no ligatures', makeText({ ligatures: false })],
  ['custom weight', makeText({ fontWeight: 300 })],
  ['unsupported glyphs', makeText({ content: '漢字' })],
]
for (const [name, text] of textFallbackCases) {
  let fallbackPrepared = 0
  const result = await documentToVectorPdf(makeDoc([
    shapeLayer,
    makeLayer({ kind: 'text', text }),
  ]), options(() => {
    fallbackPrepared++
    return fakeCanvas(200, 100)
  }))
  assert.equal(result.flattened, false, name)
  assert.equal(result.vectorLayers, 1, name)
  assert.equal(result.textLayers, 0, name)
  assert.equal(result.rasterLayers, 1, name)
  assert.equal(fallbackPrepared, 1, name)
}

// Opaque decorations are vector lines inside the same text layer. Translucent
// decorations rasterize because the canvas flattens glyphs and lines before
// applying layer opacity.
const decoratedTextResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'text', text: makeText({ underline: true, strikethrough: true }) }),
]), options())
assert.equal(decoratedTextResult.textLayers, 1)
assert.equal(decoratedTextResult.rasterLayers, 0)
const translucentDecorated = await documentToVectorPdf(makeDoc([
  shapeLayer,
  makeLayer({ kind: 'text', text: makeText({ underline: true }), opacity: 60 }),
]), options(() => fakeCanvas(200, 100)))
assert.equal(translucentDecorated.textLayers, 0)
assert.equal(translucentDecorated.rasterLayers, 1)

// Text with a supported blend mode stays text: one paint operation per line.
const blendedTextResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'text', text: makeText(), opacity: 60, blendMode: 'multiply' }),
]), options())
assert.equal(blendedTextResult.textLayers, 1)
assert.equal(blendedTextResult.rasterLayers, 0)

// ---------- opt-in fillable text fields ----------
const fillableTextResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'Headline',
    text: makeText({
      content: 'Fill me', boxWidth: 90, boxHeight: 30, align: 'center',
    }),
  }),
]), { ...options(), textFields: true })
assert.equal(fillableTextResult.flattened, false)
assert.equal(fillableTextResult.textFields, 1)
assert.equal(fillableTextResult.textLayers, 1)
assert.equal(fillableTextResult.rasterLayers, 0)
assert.equal(fillableTextResult.layerGroups, 1)
const fillableDoc = await loadPdf(fillableTextResult.blob)
const fillablePage = fillableDoc.getPages()[0]
const fillableForm = fillableDoc.getForm()
assert.equal(fillableForm.getFields().length, 1, 'eligible text becomes an AcroForm field')
const fillableField = fillableForm.getTextField('Headline')
assert.equal(fillableField.getText(), 'Fill me')
assert.equal(fillableField.getAlignment(), TextAlignment.Center)
assert.equal(fillableField.isMultiline(), false)
const [fillableWidget] = fillableField.acroField.getWidgets()
assert.ok(fillableWidget, 'fillable text has a widget')
assert.equal(fillableField.acroField.dict.get(PDFName.of('FT'))?.toString(), '/Tx')
assert.ok((fillableWidget.getFlags() & 4) === 4, 'fillable text widget is printable')
assert.ok(fillableWidget.dict.get(PDFName.of('OC')), 'widget visibility follows the layer group')
const fillableRect = fillableWidget.getRectangle()
assert.ok(Math.abs(fillableRect.x - 7.2) < 0.01, 'widget starts at the canvas text x')
assert.ok(Math.abs(fillableRect.y - 43.2) < 0.01, 'widget top matches the canvas text box')
assert.ok(Math.abs(fillableRect.width - 64.8) < 0.01)
assert.ok(Math.abs(fillableRect.height - 21.6) < 0.01)
const fillableDa = fillableWidget.getDefaultAppearance() ?? ''
const fillableDaFont = fillableDa.match(/\/([^\s/]+)\s+[\d.]+\s+Tf/)?.[1]
assert.ok(fillableDaFont, 'default appearance names the embedded field font')
const fillableDr = fillableForm.acroForm.dict.lookupMaybe(PDFName.of('DR'), PDFDict)
const fillableDrFonts = fillableDr?.lookupMaybe(PDFName.of('Font'), PDFDict)
assert.ok(fillableDrFonts?.has(PDFName.of(fillableDaFont)),
  'AcroForm DR carries the field font for viewers that regenerate values')
const fillableAppearanceRef = fillableWidget.getNormalAppearance()
assert.ok(fillableAppearanceRef instanceof PDFRef, 'custom appearance is an indirect stream')
const fillableAppearance = fillableDoc.context.lookup(fillableAppearanceRef, PDFStream)
assert.ok(fillableAppearance instanceof PDFRawStream,
  'fillable field carries a custom appearance stream')
const fillableAppearanceContent = new TextDecoder('latin1')
  .decode(decodePDFRawStream(fillableAppearance).decode())
assert.match(fillableAppearanceContent, /\bBT\b/)
assert.match(fillableAppearanceContent, /\bTj\b/)
assert.match(fillableAppearanceContent, new RegExp(`/${fillableDaFont} [\\d.]+ Tf`),
  'custom appearance uses the same font as /DA')
const fillableAppearanceFonts = fillableAppearance.dict
  .lookupMaybe(PDFName.of('Resources'), PDFDict)
  ?.lookupMaybe(PDFName.of('Font'), PDFDict)
assert.ok(fillableAppearanceFonts?.has(PDFName.of(fillableDaFont)),
  'appearance XObject declares its font resource')
assert.doesNotMatch(contentStream(fillablePage), /\bBT\b/,
  'fillable text is not also drawn as static page text')
const fillableAnnotations = await pdfjsAnnotations(fillableTextResult.blob)
assert.equal(fillableAnnotations.length, 1)
assert.equal(fillableAnnotations[0].subtype, 'Widget')
assert.equal(fillableAnnotations[0].fieldType, 'Tx')
assert.equal(fillableAnnotations[0].fieldName, 'Headline')
assert.equal(fillableAnnotations[0].fieldValue, 'Fill me')

// Multiline content enables the field's multiline flag and keeps line breaks.
const multilineFieldResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'Address',
    text: makeText({ content: 'Line one\nLine two', boxWidth: 100, boxHeight: 50 }),
  }),
]), { ...options(), textFields: true })
assert.equal(multilineFieldResult.textFields, 1)
const multilineField = (await loadPdf(multilineFieldResult.blob)).getForm()
  .getTextField('Address')
assert.equal(multilineField.isMultiline(), true)
assert.equal(multilineField.getText(), 'Line one\nLine two')

// Field names are deduplicated, including against the signature widget.
const duplicateFieldResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'text', name: 'Title', text: makeText({ content: 'One' }) }),
  makeLayer({ kind: 'text', name: 'Title', text: makeText({ content: 'Two' }) }),
]), { ...options(), textFields: true })
assert.equal(duplicateFieldResult.textFields, 2)
assert.deepEqual(
  (await loadPdf(duplicateFieldResult.blob)).getForm().getFields().map(field => field.getName()),
  ['Title', 'Title 2'],
)
const collidedFieldResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'text', name: 'Signature', text: makeText() }),
]), { ...options(), textFields: true, signatureField: true })
assert.equal(collidedFieldResult.textFields, 1)
assert.equal(collidedFieldResult.signatureFields, 1)
assert.deepEqual(
  (await loadPdf(collidedFieldResult.blob)).getForm().getFields()
    .map(field => field.getName()).sort(),
  ['Signature', 'Signature 2'],
)

// Revealed imported PDF text widgets keep their source name, rect and flags.
const importedFieldResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Customer.Name',
    text: makeText({ content: 'Ada Lovelace', x: 22, y: 32, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formText',
      sourceFieldName: 'Customer.Name',
      sourceWidgetRect: [20, 30, 100, 20],
      sourceMultiline: true,
      readOnlyField: true,
      sourceDefaultValue: 'Grace Hopper',
      sourceFieldFlags: 0x100000 | 0x400000 | 0x800000,
    },
  }),
]), { ...options(), textFields: true })
assert.equal(importedFieldResult.textFields, 1)
const importedField = (await loadPdf(importedFieldResult.blob)).getForm()
  .getTextField('Customer.Name')
assert.equal(importedField.getText(), 'Ada Lovelace')
assert.equal(importedField.isMultiline(), true, 'source multiline flag is preserved')
assert.equal(importedField.isReadOnly(), true, 'source read-only flag is preserved')
assert.equal(importedField.isScrollable(), false, 'do-not-scroll flag is preserved')
assert.equal(importedField.isSpellChecked(), false, 'do-not-spell-check flag is preserved')
assert.equal(importedField.isFileSelector(), true, 'file-select flag is preserved')
assert.equal(importedField.acroField.dict.lookup(PDFName.of('DV'), PDFHexString)?.decodeText(),
  'Grace Hopper', 'source default value is preserved for reset-form behavior')
const [importedWidget] = importedField.acroField.getWidgets()
const importedRect = importedWidget.getRectangle()
assert.ok(Math.abs(importedRect.x - 14.4) < 0.01, 'source widget x is preserved')
assert.ok(Math.abs(importedRect.y - 36) < 0.01, 'source widget y is preserved')
assert.ok(Math.abs(importedRect.width - 72) < 0.01, 'source widget width is preserved')
assert.ok(Math.abs(importedRect.height - 14.4) < 0.01, 'source widget height is preserved')

// The calculation order of an imported form is carried over to the fields the
// export registers again.
const orderSource = await PDFDocument.create()
const orderPage = orderSource.addPage([200, 100])
const orderFont = await orderSource.embedFont(StandardFonts.Helvetica)
orderPage.drawText('Order', { x: 20, y: 85, size: 10, font: orderFont })
const orderFields = ['First', 'Second'].map(name => orderSource.context.register(
  orderSource.context.obj({
    Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of(name),
    // Distinct source rectangles keep the two widgets distinguishable by
    // geometry as well as by their exact source identity.
    Rect: [20, name === 'First' ? 40 : 60, 120, name === 'First' ? 60 : 80],
    V: PDFString.of('value'),
  })))
orderPage.node.set(PDFName.of('Annots'), orderSource.context.obj(orderFields))
orderSource.catalog.set(PDFName.of('AcroForm'), orderSource.context.register(
  orderSource.context.obj({
    Fields: orderSource.context.obj(orderFields),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
    // The second field is calculated before the first one.
    CO: orderSource.context.obj([orderFields[1], orderFields[0]]),
  })))
const orderBytes = await orderSource.save()
// Saving may renumber indirect objects. Resolve the identities from the bytes
// that the exporter will actually read.
const orderIndexed = await PDFDocument.load(orderBytes, { updateMetadata: false })
const orderIndexedAnnots = orderIndexed.getPage(0).node.Annots()
assert.ok(orderIndexedAnnots)
const orderIndexedFields = orderIndexedAnnots.asArray().map(entry => {
  const dict = orderIndexed.context.lookup(entry, PDFDict)
  const name = dict.lookupMaybe(PDFName.of('T'), PDFString)?.decodeText() ?? ''
  return { name, id: normalizePdfAnnotationId(entry.toString()) }
})
const orderFirstId = orderIndexedFields.find(field => field.name === 'First')?.id
const orderSecondId = orderIndexedFields.find(field => field.name === 'Second')?.id
assert.ok(orderFirstId && orderSecondId)
const orderResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: First',
    text: makeText({ content: 'One', x: 22, y: 32, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formText',
      sourceFieldName: 'First',
      sourceAnnotationId: orderFirstId,
      sourcePdfRect: [20, 40, 120, 60],
      sourceWidgetRect: [20, 30, 100, 20],
    },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Second',
    text: makeText({ content: 'Two', x: 22, y: 62, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formText',
      sourceFieldName: 'Second',
      sourceAnnotationId: orderSecondId,
      sourcePdfRect: [20, 60, 120, 80],
      sourceWidgetRect: [20, 60, 100, 20],
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(orderBytes),
    fileName: 'order.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
assert.equal(orderResult.calculationOrder, 2, 'the calculation order keeps both fields')
const orderDoc = await loadPdf(orderResult.blob)
const orderForm = orderDoc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
const orderList = orderForm?.lookupMaybe(PDFName.of('CO'), PDFArray)
assert.equal(orderList?.size(), 2, 'the export carries the calculation order')
const orderNames = orderList?.asArray().map(entry => {
  const field = orderDoc.context.lookup(entry, PDFDict)
  return field?.lookupMaybe(PDFName.of('T'), PDFString, PDFHexString)?.decodeText()
})
assert.deepEqual(orderNames, ['Second', 'First'], 'the calculation order keeps its order')

// The mapping name (`/TM`) of a field binds it to a named entry of the data
// model of the document. PDF.js does not report it, so the export reads it
// back from the retained source bytes and writes it again.
const mappingSource = await PDFDocument.create()
const mappingPage = mappingSource.addPage([200, 100])
const mappingFont = await mappingSource.embedFont(StandardFonts.Helvetica)
mappingPage.drawText('Mapped', { x: 20, y: 85, size: 10, font: mappingFont })
// The field inherits the mapping name from its parent.
const mappingParent = mappingSource.context.register(mappingSource.context.obj({
  T: PDFString.of('Contact'),
  TM: PDFString.of('contact'),
}))
const mappingField = mappingSource.context.register(mappingSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('Name'),
  Parent: mappingParent,
  Rect: [20, 40, 120, 60], V: PDFString.of('Ada'),
}))
mappingPage.node.set(PDFName.of('Annots'), mappingSource.context.obj([mappingField]))
mappingSource.catalog.set(PDFName.of('AcroForm'), mappingSource.context.register(
  mappingSource.context.obj({
    Fields: mappingSource.context.obj([mappingField]),
    DA: PDFString.of('/Helv 12 Tf 0 g'),
    Q: 2,
  })))
const mappingBytes = await mappingSource.save()
const mappingResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Contact.Name',
    text: makeText({ content: 'Ada', x: 22, y: 42, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formText',
      sourceFieldName: 'Contact.Name',
      sourceWidgetRect: [20, 40, 100, 20],
      sourcePdfRect: [20, 40, 120, 60],
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(mappingBytes),
    fileName: 'mapping.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const mappingDoc = await loadPdf(mappingResult.blob)
const mappingFieldOut = mappingDoc.getForm().getTextField('Contact.Name')
assert.equal(mappingFieldOut.acroField.dict.lookup(PDFName.of('TM'), PDFHexString)?.decodeText(),
  'contact', 'the mapping name of the source field survives the export')
assert.equal(mappingDoc.catalog.lookupMaybe(PDFName.of('Version'), PDFString)?.decodeText(),
  '2.0', 'a document with a mapping name names the version of PDF 2.0')
const mappingForm = mappingDoc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
assert.equal(mappingForm?.lookupMaybe(PDFName.of('DA'), PDFString, PDFHexString)?.decodeText(),
  '/Helv 12 Tf 0 g', 'the document-wide default appearance of the form survives')
assert.equal(mappingForm?.lookupMaybe(PDFName.of('Q'), PDFNumber)?.asNumber(), 2,
  'the document-wide quadding of the form survives')

// The partial field name, the mapping name and the default style belong to
// every kind of field with variable text, so a choice field keeps them as well.
const namedChoiceSource = await PDFDocument.create()
const namedChoicePage = namedChoiceSource.addPage([200, 100])
const namedChoiceWidget = namedChoiceSource.context.register(namedChoiceSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Ch', T: PDFString.of('Plan'),
  TI: PDFString.of('Plan part 1'), TM: PDFString.of('plan'),
  DS: PDFString.of('font-family:Arial;font-size:10pt'),
  Rect: [20, 40, 120, 60], Opt: [PDFString.of('basic')],
  V: PDFString.of('basic'),
}))
namedChoicePage.node.set(PDFName.of('Annots'), namedChoiceSource.context.obj([namedChoiceWidget]))
namedChoiceSource.catalog.set(PDFName.of('AcroForm'), namedChoiceSource.context.register(
  namedChoiceSource.context.obj({
    Fields: namedChoiceSource.context.obj([namedChoiceWidget]),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
  })))
const namedChoiceBytes = await namedChoiceSource.save()
const namedChoiceResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Dropdown: Plan',
    text: makeText({ content: 'basic', x: 22, y: 42, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formChoice',
      sourceFieldName: 'Plan',
      sourceWidgetRect: [20, 40, 100, 20],
      sourcePdfRect: [20, 40, 120, 60],
      sourceChoiceCombo: true,
      sourceChoiceOptions: [{ value: 'basic', display: 'basic' }],
      sourceFieldValue: ['basic'],
      sourceChoiceDisplayText: 'basic',
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(namedChoiceBytes),
    fileName: 'named-choice.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const namedChoiceField = (await loadPdf(namedChoiceResult.blob)).getForm().getDropdown('Plan')
assert.equal(namedChoiceField.acroField.dict.lookup(PDFName.of('TI'), PDFHexString)?.decodeText(),
  'Plan part 1', 'the partial field name of a choice field is written back')
assert.equal(namedChoiceField.acroField.dict.lookup(PDFName.of('TM'), PDFHexString)?.decodeText(),
  'plan', 'the mapping name of a choice field is written back')
assert.equal(namedChoiceField.acroField.dict.lookup(PDFName.of('DS'), PDFHexString)?.decodeText(),
  'font-family:Arial;font-size:10pt', 'the default style of a choice field is written back')


// Widgets recovered from one source field become widgets of one field so a
// viewer edit updates every occurrence instead of creating detached fields.
const groupedTextLayers = [30, 60].map((top, index) => makeLayer({
  kind: 'text',
  name: `PDF P1 · Field: Contact.Name ${index + 1}`,
  text: makeText({ content: 'Ada Lovelace', x: 22, y: top + 2, fontSize: 14 }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'formText',
    sourceFieldName: 'Contact.Name',
    sourceWidgetRect: [20, top, 100, 20],
    sourceRequired: true,
    sourceTooltip: 'Contact name',
  },
}))
const groupedTextFieldResult = await documentToVectorPdf(
  makeDoc(groupedTextLayers), { ...options(), textFields: true })
assert.equal(groupedTextFieldResult.textFields, 1,
  'widgets of one source field count as one text field')
const groupedTextForm = (await loadPdf(groupedTextFieldResult.blob)).getForm()
assert.equal(groupedTextForm.getFields().length, 1,
  'widgets of one source field share one AcroForm field')
const groupedTextField = groupedTextForm.getTextField('Contact.Name')
assert.equal(groupedTextField.getText(), 'Ada Lovelace')
assert.equal(groupedTextField.isRequired(), true, 'group flags are applied to the shared field')
assert.equal(groupedTextField.acroField.dict.lookup(PDFName.of('TU'), PDFHexString)?.decodeText(),
  'Contact name', 'group tooltip is applied to the shared field')
const groupedTextWidgets = groupedTextField.acroField.getWidgets()
assert.equal(groupedTextWidgets.length, 2,
  'both source rectangles are registered as widgets')
const groupedTextRects = groupedTextWidgets.map(widget => widget.getRectangle())
assert.ok(Math.abs(groupedTextRects[0].y - 36) < 0.01 &&
  Math.abs(groupedTextRects[1].y - 14.4) < 0.01,
  'each widget keeps its own source rectangle')
const groupedTextAppearances = groupedTextWidgets.map(widget => {
  const appearance = widget.dict.lookupMaybe(PDFName.of('AP'), PDFDict)
  return appearance?.get(PDFName.of('N'))?.toString()
})
assert.ok(groupedTextAppearances[0] && groupedTextAppearances[1] &&
  groupedTextAppearances[0] !== groupedTextAppearances[1],
  'each widget keeps its own appearance stream')
for (const widget of groupedTextWidgets) {
  assert.ok(widget.dict.get(PDFName.of('OC')),
    'each grouped widget follows its layer group')
}
const groupedTextAnnotations = await pdfjsAnnotations(groupedTextFieldResult.blob)
assert.equal(groupedTextAnnotations.length, 2,
  'readers see one annotation per grouped widget')
assert.deepEqual(groupedTextAnnotations.map(annotation => annotation.fieldName),
  ['Contact.Name', 'Contact.Name'],
  'both grouped annotations belong to the same field')
assert.deepEqual(groupedTextAnnotations.map(annotation => annotation.fieldValue),
  ['Ada Lovelace', 'Ada Lovelace'],
  'both grouped widgets report the shared value')

// Blank imported text fields are still re-registered with their source flags.
const blankFieldResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Nickname',
    text: makeText({ content: '', x: 22, y: 32, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formText',
      sourceFieldName: 'Nickname',
      sourceWidgetRect: [20, 30, 100, 20],
      sourceRequired: true,
      sourceMaxLength: 12,
      sourceTextAlignment: 1,
      sourceComb: true,
      sourceTooltip: 'Your full name',
      sourceFieldFlags: 6,
      sourceDefaultValue: 'Nickname',
      sourceDoNotScroll: true,
    },
  }),
]), { ...options(), textFields: true })
assert.equal(blankFieldResult.textFields, 1, 'blank imported text becomes a fillable field')
assert.equal(blankFieldResult.rasterLayers, 0)
const blankField = (await loadPdf(blankFieldResult.blob)).getForm()
  .getTextField('Nickname')
assert.equal(blankField.getText(), undefined, 'blank field has no value')
assert.equal(blankField.isRequired(), true, 'required flag is preserved')
assert.equal(blankField.isExported(), false, 'no-export flag is preserved')
assert.equal(blankField.getMaxLength(), 12, 'max length is preserved')
assert.equal(blankField.getAlignment(), TextAlignment.Center, 'text alignment is preserved')
assert.equal(blankField.isCombed(), true, 'comb flag is preserved')
assert.equal(blankField.acroField.dict.lookup(PDFName.of('TU'), PDFHexString)?.decodeText(),
  'Your full name', 'tooltip is preserved')
assert.equal(blankField.acroField.dict.lookup(PDFName.of('DV'), PDFHexString)?.decodeText(),
  'Nickname', 'blank field keeps its default value')
assert.equal(blankField.isScrollable(), false, 'blank field do-not-scroll metadata is preserved')

// Recovered field JavaScript actions are re-emitted only when requested.
const scriptedFieldLayer = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Field: Total',
  text: makeText({ content: '42', x: 22, y: 32, fontSize: 14 }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'formText',
    sourceFieldName: 'Total',
    sourceWidgetRect: [20, 30, 100, 20],
    sourceFieldActions: [
      { event: 'K', scripts: ['AFNumber_Format(2, 0, 0, 0, "", false);'] },
      { event: 'C', scripts: ['AFNumber_Keystroke("Amount");'] },
    ],
  },
})
const scriptedFieldResult = await documentToVectorPdf(makeDoc([scriptedFieldLayer]),
  { ...options(), textFields: true, formActions: true })
const scriptedField = (await loadPdf(scriptedFieldResult.blob)).getForm().getTextField('Total')
const scriptedAdditional = scriptedField.acroField.dict.lookup(PDFName.of('AA'), PDFDict)
const scriptedKeystroke = scriptedAdditional?.lookup(PDFName.of('K'), PDFDict)
assert.equal(scriptedKeystroke?.lookup(PDFName.of('S'), PDFName)?.decodeText(),
  'JavaScript', 'field action is written as a JavaScript action')
assert.equal(scriptedKeystroke?.lookup(PDFName.of('JS'), PDFHexString)?.decodeText(),
  'AFNumber_Format(2, 0, 0, 0, "", false);', 'field action keeps its script')
assert.ok(scriptedAdditional?.lookup(PDFName.of('C'), PDFDict),
  'every recovered action event is written')
const scriptedAnnotations = await pdfjsAnnotations(scriptedFieldResult.blob)
const scriptedActions = scriptedAnnotations[0]?.actions
assert.ok(scriptedActions instanceof Map, 'readers expose the exported field actions')
assert.deepEqual((scriptedActions as Map<string, string[]>).get('Keystroke'),
  ['AFNumber_Format(2, 0, 0, 0, "", false);'], 'readers see the exported keystroke script')
const plainFieldResult = await documentToVectorPdf(makeDoc([scriptedFieldLayer]),
  { ...options(), textFields: true })
const plainField = (await loadPdf(plainFieldResult.blob)).getForm().getTextField('Total')
assert.equal(plainField.acroField.dict.get(PDFName.of('AA')), undefined,
  'field scripts stay out of the export unless they are requested')

// A source PDF with a field action round-trips through recovery and export.
const scriptedSource = await PDFDocument.create()
const scriptedPage = scriptedSource.addPage([240, 120])
const scriptedSourceField = scriptedSource.getForm().createTextField('Total')
scriptedSourceField.setText('42')
scriptedSourceField.addToPage(scriptedPage, { x: 20, y: 70, width: 100, height: 20 })
scriptedSourceField.acroField.dict.set(PDFName.of('AA'), scriptedSource.context.obj({
  K: {
    S: PDFName.of('JavaScript'),
    JS: PDFHexString.fromText('AFNumber_Format(2, 0, 0, 0, "", false);'),
  },
  C: {
    S: PDFName.of('JavaScript'),
    JS: PDFHexString.fromText('AFNumber_Keystroke("Amount");'),
  },
}))
const scriptedSourceBytes = await scriptedSource.save()
const scriptedSourceBlob = new Blob(
  [scriptedSourceBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
const scriptedSourceAnnotations = await pdfjsAnnotations(scriptedSourceBlob)
const scriptedSourceActions = scriptedSourceAnnotations[0]?.actions
assert.ok(scriptedSourceActions instanceof Map,
  'PDF.js reports the source field actions')
assert.deepEqual((scriptedSourceActions as Map<string, string[]>).get('Keystroke'),
  ['AFNumber_Format(2, 0, 0, 0, "", false);'],
  'PDF.js reports the source keystroke script')
const scriptedRecovered = pdfEditableTextWidgets(
  scriptedSourceAnnotations as never, [1, 0, 0, -1, 0, 120], 240, 120, 1)
const scriptedRecoveredActions = scriptedRecovered[0]?.metadata?.sourceFieldActions as
  Array<{ event: string; scripts: string[] }> | undefined
assert.equal(scriptedRecoveredActions?.length, 2, 'both source actions are recovered')
assert.deepEqual(scriptedRecoveredActions?.[0],
  { event: 'K', scripts: ['AFNumber_Format(2, 0, 0, 0, "", false);'] },
  'recovered actions use the PDF `/AA` keys')
const scriptedRoundTrip = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Total',
    text: makeText({ content: '42', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      ...(scriptedRecovered[0]?.metadata ?? {}),
      sourceFormat: 'pdf',
      editableObject: 'formText',
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(scriptedSourceBytes),
    fileName: 'scripted.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true, formActions: true })
const scriptedRoundTripField = (await loadPdf(scriptedRoundTrip.blob)).getForm()
  .getTextField('Total')
const scriptedRoundTripActions = scriptedRoundTripField.acroField.dict.lookup(PDFName.of('AA'), PDFDict)
assert.equal(scriptedRoundTripActions?.lookup(PDFName.of('K'), PDFDict)
  ?.lookup(PDFName.of('JS'), PDFHexString)?.decodeText(),
  'AFNumber_Format(2, 0, 0, 0, "", false);',
  'recovered scripts survive a full import and export round trip')

// The rich-text value, the default style and the partial field name are read
// from the source PDF, because PDF.js does not report them.
const richSource = await PDFDocument.create()
const richPage = richSource.addPage([240, 120])
const richSourceField = richSource.getForm().createTextField('Bio')
richSourceField.addToPage(richPage, { x: 20, y: 70, width: 100, height: 20 })
richSourceField.acroField.dict.set(PDFName.of('RV'),
  PDFHexString.fromText('<body><p>Hello <b>rich</b> text</p></body>'))
richSourceField.acroField.dict.set(PDFName.of('TI'), PDFHexString.fromText('Bio part 1'))
richSourceField.acroField.dict.set(PDFName.of('DS'),
  PDFHexString.fromText('font-family:Arial;font-size:12pt;color:#112233'))
const richBytes = await richSource.save()
const richLayer = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Field: Bio',
  text: makeText({ content: '', x: 22, y: 72, fontSize: 14 }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'formText',
    sourceFieldName: 'Bio',
    sourceWidgetRect: [20, 70, 100, 20],
    // pdf-lib keeps the border of the widget inside its rectangle.
    sourcePdfRect: [19.5, 69.5, 120.5, 90.5],
  },
})
const richResult = await documentToVectorPdf(makeDoc([richLayer], {
  pdfSource: {
    bytes: new Uint8Array(richBytes),
    fileName: 'rich.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const richField = (await loadPdf(richResult.blob)).getForm().getTextField('Bio')
assert.equal(richField.getText(), 'Hello rich text',
  'the rich-text value of the source field fills the exported field')
assert.equal(richField.acroField.dict.lookup(PDFName.of('TI'), PDFHexString)?.decodeText(),
  'Bio part 1', 'the partial field name is written back')
assert.equal(richField.acroField.dict.lookup(PDFName.of('RV'), PDFHexString)?.decodeText(),
  '<body><p>Hello <b>rich</b> text</p></body>',
  'the rich-text value keeps its formatting')
assert.equal(richField.acroField.dict.lookup(PDFName.of('DS'), PDFHexString)?.decodeText(),
  'font-family:Arial;font-size:12pt;color:#112233',
  'the default style of the source field is written back')
assert.equal(richField.acroField.hasFlag(0x2000000), true,
  'the rich-text flag is written back')

// A value that was edited in the editor drops the formatting of the source.
const editedRichResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Bio',
    text: makeText({ content: 'Edited text', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formText',
      sourceFieldName: 'Bio',
      sourceWidgetRect: [20, 70, 100, 20],
      sourcePdfRect: [19.5, 69.5, 120.5, 90.5],
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(richBytes),
    fileName: 'rich.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const editedRichField = (await loadPdf(editedRichResult.blob)).getForm().getTextField('Bio')
assert.equal(editedRichField.getText(), 'Edited text')
assert.equal(editedRichField.acroField.dict.lookup(PDFName.of('RV')), undefined,
  'an edited value drops the formatting of the source')
assert.equal(editedRichField.acroField.hasFlag(0x2000000), false,
  'an edited value drops the rich-text flag as well')

// A password field stays a password field, so a reader masks its value.
const passwordSource = await PDFDocument.create()
const passwordPage = passwordSource.addPage([240, 120])
const passwordSourceField = passwordSource.getForm().createTextField('Secret')
passwordSourceField.enablePassword()
passwordSourceField.setText('hunter2')
passwordSourceField.addToPage(passwordPage, { x: 20, y: 70, width: 100, height: 20 })
const passwordBytes = await passwordSource.save()
const passwordBlob = new Blob(
  [passwordBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
const passwordAnnotations = await pdfjsAnnotations(passwordBlob)
assert.equal(passwordAnnotations[0]?.password, true,
  'PDF.js reports the password flag of the source field')
const passwordRecovered = pdfEditableTextWidgets(
  passwordAnnotations as never, [1, 0, 0, -1, 0, 120], 240, 120, 1)
assert.equal(passwordRecovered.length, 1, 'a password field is recovered')
const passwordResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Secret',
    text: makeText({ content: 'hunter2', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      ...(passwordRecovered[0]?.metadata ?? {}),
      sourceFormat: 'pdf',
      editableObject: 'formText',
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(passwordBytes),
    fileName: 'password.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const passwordField = (await loadPdf(passwordResult.blob)).getForm().getTextField('Secret')
assert.equal(passwordField.acroField.hasFlag(0x2000), true,
  'the password flag is written back')
assert.equal(passwordField.getText(), 'hunter2',
  'the value of the password field survives the export')

// The words of a password field never become page text, because a reader masks
// them and a copy of the page must not reveal them.
const passwordPicture = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Secret',
    visible: false,
    text: makeText({ content: 'hunter2', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', editableObject: 'formText', sourceFieldName: 'Secret',
      sourceWidgetRect: [10, 20, 100, 20], sourcePassword: true,
    },
  }),
]), options())
assert.equal((await extractedText(passwordPicture.blob)).includes('hunter2'), false,
  'the words of a password field stay out of the text of the page')

// A control that the source keeps hidden is still part of the form, so it is
// written as an invisible field and nothing of it is painted.
const hiddenFieldSource = await PDFDocument.create()
const hiddenFieldPage = hiddenFieldSource.addPage([240, 120])
const hiddenFieldWidget = hiddenFieldSource.context.register(hiddenFieldSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('Token'),
  Rect: [20, 70, 120, 90], V: PDFString.of('s3cret'),
  F: 2, // hidden
  DA: PDFString.of('/Helv 10 Tf 0 g'),
}))
hiddenFieldPage.node.set(PDFName.of('Annots'),
  hiddenFieldSource.context.obj([hiddenFieldWidget]))
hiddenFieldSource.catalog.set(PDFName.of('AcroForm'), hiddenFieldSource.context.register(
  hiddenFieldSource.context.obj({
    Fields: hiddenFieldSource.context.obj([hiddenFieldWidget]),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
  })))
const hiddenFieldBytes = await hiddenFieldSource.save()
const hiddenFieldBlob = new Blob(
  [hiddenFieldBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
const hiddenFieldAnnotations = await pdfjsAnnotations(hiddenFieldBlob)
const hiddenFieldRecovered = pdfEditableTextWidgets(
  hiddenFieldAnnotations as never, [1, 0, 0, -1, 0, 120], 240, 120, 1)
assert.equal(hiddenFieldRecovered.length, 1, 'a hidden widget is recovered')
assert.equal(hiddenFieldRecovered[0]?.metadata?.sourceHidden, true,
  'the recovered widget is marked as hidden')
const hiddenFieldResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Token',
    text: makeText({ content: 's3cret', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      ...(hiddenFieldRecovered[0]?.metadata ?? {}),
      sourceFormat: 'pdf',
      editableObject: 'formText',
      defaultHidden: true,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(hiddenFieldBytes),
    fileName: 'hidden.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const hiddenFieldOut = (await loadPdf(hiddenFieldResult.blob)).getForm().getTextField('Token')
assert.equal(hiddenFieldOut.getText(), 's3cret', 'the hidden field keeps its value')
const hiddenFieldFlags = hiddenFieldOut.acroField.getWidgets()[0]?.dict
  .lookup(PDFName.of('F'), PDFNumber)?.asNumber()
assert.equal(hiddenFieldFlags, 2 | 4, 'the hidden flag of the widget is kept')
assert.equal((await extractedText(hiddenFieldResult.blob)).includes('s3cret'), false,
  'the value of a hidden field is not painted on the page')

// The action of a field of an imported PDF survives the export: a web address
// and a jump to another page both work on the field of the export.
const fieldActionSource = await PDFDocument.create()
const fieldActionPageOne = fieldActionSource.addPage([240, 120])
const fieldActionPageTwo = fieldActionSource.addPage([240, 120])
const fieldActionLinkWidget = fieldActionSource.context.register(fieldActionSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('Link'),
  Rect: [20, 70, 120, 90], V: PDFString.of('open'),
  F: 4,
  DA: PDFString.of('/Helv 10 Tf 0 g'),
  A: { S: 'URI', URI: PDFString.of('https://example.com/help') },
}))
const fieldActionJumpWidget = fieldActionSource.context.register(fieldActionSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('Jump'),
  Rect: [20, 40, 120, 60], V: PDFString.of('go'),
  F: 4,
  DA: PDFString.of('/Helv 10 Tf 0 g'),
  A: { S: 'GoTo', D: [fieldActionPageTwo.ref, PDFName.of('XYZ'), 100, 200, null] },
}))
fieldActionPageOne.node.set(PDFName.of('Annots'),
  fieldActionSource.context.obj([fieldActionLinkWidget, fieldActionJumpWidget]))
fieldActionSource.catalog.set(PDFName.of('AcroForm'), fieldActionSource.context.register(
  fieldActionSource.context.obj({
    Fields: fieldActionSource.context.obj([fieldActionLinkWidget, fieldActionJumpWidget]),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
  })))
const fieldActionBytes = await fieldActionSource.save()
const fieldActionBlob = new Blob(
  [fieldActionBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
const fieldActionAnnotations = await pdfjsAnnotations(fieldActionBlob)
const fieldActionRecovered = pdfEditableTextWidgets(
  fieldActionAnnotations as never, [1, 0, 0, -1, 0, 120], 240, 120, 1)
assert.equal(fieldActionRecovered.length, 2, 'the fields of the source are recovered')
const fieldActionResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Link',
    text: makeText({ content: 'open', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      ...(fieldActionRecovered[0]?.metadata ?? {}),
      sourceFormat: 'pdf',
      editableObject: 'formText',
      defaultHidden: true,
    },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Jump',
    text: makeText({ content: 'go', x: 22, y: 42, fontSize: 14 }),
    pdfSource: {
      ...(fieldActionRecovered[1]?.metadata ?? {}),
      sourceFormat: 'pdf',
      editableObject: 'formText',
      defaultHidden: true,
    },
  }),
  makeLayer({
    kind: 'shape', name: 'Page 2 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 2 },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(fieldActionBytes),
    fileName: 'actions.pdf',
    pageCount: 2,
    importedPages: [0, 1],
  },
}), { ...options(), textFields: true })
const fieldActionDoc = await loadPdf(fieldActionResult.blob)
const fieldActionLinkField = fieldActionDoc.getForm().getTextField('Link')
const fieldActionLink = fieldActionLinkField.acroField.dict.lookupMaybe(PDFName.of('A'), PDFDict)
assert.ok(fieldActionLink, 'the field of the export keeps the action of the source')
assert.equal(fieldActionLink?.lookupMaybe(PDFName.of('S'), PDFName)?.decodeText(), 'URI',
  'the action of the field is still a web address')
assert.equal(fieldActionLink?.lookupMaybe(PDFName.of('URI'), PDFString)?.decodeText(),
  'https://example.com/help', 'the web address of the field is kept')
const fieldActionJumpField = fieldActionDoc.getForm().getTextField('Jump')
const fieldActionJump = fieldActionJumpField.acroField.dict.lookupMaybe(PDFName.of('A'), PDFDict)
assert.ok(fieldActionJump, 'the jump of the source field is kept')
assert.equal(fieldActionJump?.lookupMaybe(PDFName.of('S'), PDFName)?.decodeText(), 'GoTo',
  'the action of the field is still a jump')
const fieldActionDest = fieldActionJump?.lookupMaybe(PDFName.of('D'), PDFArray)
assert.ok(fieldActionDest, 'the jump names a destination')
assert.equal(fieldActionDest?.get(0)?.toString(), fieldActionDoc.getPage(1).ref.toString(),
  'the jump points at the second page of the export')

// A widget may run an action of its own, even when the field of the widget has
// none. The action of the widget survives the export.
const widgetActionSource = await PDFDocument.create()
const widgetActionPageOne = widgetActionSource.addPage([240, 120])
const widgetActionPageTwo = widgetActionSource.addPage([240, 120])
const widgetActionFieldDict = widgetActionSource.context.obj({
  FT: 'Tx', T: PDFString.of('WidgetAction'),
})
const widgetActionField = widgetActionSource.context.register(widgetActionFieldDict)
const widgetActionWidget = widgetActionSource.context.register(widgetActionSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', Parent: widgetActionField,
  Rect: [20, 40, 120, 60], V: PDFString.of('go'), F: 4,
  DA: PDFString.of('/Helv 10 Tf 0 g'),
  A: { S: 'GoTo', D: [widgetActionPageTwo.ref, PDFName.of('XYZ'), 100, 200, null] },
}))
widgetActionFieldDict.set(PDFName.of('Kids'), widgetActionSource.context.obj([widgetActionWidget]))
widgetActionPageOne.node.set(PDFName.of('Annots'),
  widgetActionSource.context.obj([widgetActionWidget]))
widgetActionSource.catalog.set(PDFName.of('AcroForm'), widgetActionSource.context.register(
  widgetActionSource.context.obj({
    Fields: widgetActionSource.context.obj([widgetActionField]),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
  })))
const widgetActionBytes = await widgetActionSource.save()
const widgetActionBlob = new Blob(
  [widgetActionBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
const widgetActionAnnotations = await pdfjsAnnotations(widgetActionBlob)
const widgetActionRecovered = pdfEditableTextWidgets(
  widgetActionAnnotations as never, [1, 0, 0, -1, 0, 120], 240, 120, 1)
assert.equal(widgetActionRecovered.length, 1, 'the field of the source is recovered')
assert.equal(widgetActionRecovered[0]?.metadata?.sourceFieldName, 'WidgetAction',
  'the widget reports the name of the field it belongs to')
const widgetActionResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: WidgetAction',
    text: makeText({ content: 'go', x: 22, y: 42, fontSize: 14 }),
    pdfSource: {
      ...(widgetActionRecovered[0]?.metadata ?? {}),
      sourceFormat: 'pdf',
      editableObject: 'formText',
      defaultHidden: true,
    },
  }),
  makeLayer({
    kind: 'shape', name: 'Page 2 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 2 },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(widgetActionBytes),
    fileName: 'widget-actions.pdf',
    pageCount: 2,
    importedPages: [0, 1],
  },
}), { ...options(), textFields: true })
const widgetActionDoc = await loadPdf(widgetActionResult.blob)
const widgetActionFieldOut = widgetActionDoc.getForm().getTextField('WidgetAction')
assert.ok(widgetActionFieldOut, 'the field of the export is registered')
// The assertions never carry a PDF object, because a failing assertion would
// print the whole document.
const fieldHasAction = widgetActionFieldOut.acroField.dict
  .lookupMaybe(PDFName.of('A'), PDFDict) !== undefined
assert.equal(fieldHasAction, false,
  'the field of the export has no action of its own')
const widgetActionWidgetOut = widgetActionFieldOut.acroField.getWidgets()[0]
const widgetActionJump = widgetActionWidgetOut?.dict.lookupMaybe(PDFName.of('A'), PDFDict)
assert.equal(widgetActionJump !== undefined, true,
  'the widget of the export keeps the action of the source widget')
assert.equal(widgetActionJump?.lookupMaybe(PDFName.of('S'), PDFName)?.decodeText(), 'GoTo',
  'the action of the widget is still a jump')
const widgetActionDest = widgetActionJump?.lookupMaybe(PDFName.of('D'), PDFArray)
assert.equal(widgetActionDest !== undefined, true, 'the jump of the widget names a destination')
assert.equal(widgetActionDest?.get(0)?.toString(), widgetActionDoc.getPage(1).ref.toString(),
  'the jump of the widget points at the second page of the export')

// The name of an imported field may name a hierarchy: the partial names of the
// field and of its parents, joined with a dot. A tool that fills a form uses
// that name, so the export keeps it.
const hierarchySource = await PDFDocument.create()
const hierarchyPage = hierarchySource.addPage([240, 120])
const hierarchyParentDict = hierarchySource.context.obj({
  T: PDFString.of('Address'), Kids: [],
})
const hierarchyParent = hierarchySource.context.register(hierarchyParentDict)
const hierarchyChild = hierarchySource.context.register(hierarchySource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('City'),
  Parent: hierarchyParent, Rect: [20, 70, 120, 90], V: PDFString.of('Berlin'),
  F: 4, DA: PDFString.of('/Helv 10 Tf 0 g'),
}))
hierarchyParentDict.set(PDFName.of('Kids'), hierarchySource.context.obj([hierarchyChild]))
hierarchyPage.node.set(PDFName.of('Annots'), hierarchySource.context.obj([hierarchyChild]))
hierarchySource.catalog.set(PDFName.of('AcroForm'), hierarchySource.context.register(
  hierarchySource.context.obj({
    Fields: hierarchySource.context.obj([hierarchyParent]),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
  })))
const hierarchyBytes = await hierarchySource.save()
const hierarchyBlob = new Blob(
  [hierarchyBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
const hierarchyAnnotations = await pdfjsAnnotations(hierarchyBlob)
const hierarchyRecovered = pdfEditableTextWidgets(
  hierarchyAnnotations as never, [1, 0, 0, -1, 0, 120], 240, 120, 1)
assert.equal(hierarchyRecovered.length, 1, 'the field of the source is recovered')
assert.equal(hierarchyRecovered[0]?.metadata?.sourceFieldName, 'Address.City',
  'the name of the field names the hierarchy of the source')
const hierarchyResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Address.City',
    text: makeText({ content: 'Berlin', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      ...(hierarchyRecovered[0]?.metadata ?? {}),
      sourceFormat: 'pdf',
      editableObject: 'formText',
      defaultHidden: true,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(hierarchyBytes),
    fileName: 'named.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const hierarchyDoc = await loadPdf(hierarchyResult.blob)
const hierarchyField = hierarchyDoc.getForm().getTextField('Address.City')
assert.ok(hierarchyField, 'the field of the export keeps the name of the source')
assert.equal(hierarchyField.getText(), 'Berlin', 'the field keeps its value')

// The annotation flags of a widget decide whether it is shown, printed or
// locked, and its highlighting mode decides how it looks while it is pressed,
// so both are kept in the export.
const flaggedSource = await PDFDocument.create()
const flaggedPage = flaggedSource.addPage([240, 120])
const flaggedWidget = flaggedSource.context.register(flaggedSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('Hidden'),
  Rect: [20, 70, 120, 90], V: PDFString.of('value'),
  F: 1 | 128, // invisible and locked
  H: 'N',
  DA: PDFString.of('/Helv 10 Tf 0 g'),
}))
flaggedPage.node.set(PDFName.of('Annots'), flaggedSource.context.obj([flaggedWidget]))
flaggedSource.catalog.set(PDFName.of('AcroForm'), flaggedSource.context.register(
  flaggedSource.context.obj({
    Fields: flaggedSource.context.obj([flaggedWidget]),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
  })))
const flaggedBytes = await flaggedSource.save()
const flaggedBlob = new Blob(
  [flaggedBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
const flaggedAnnotations = await pdfjsAnnotations(flaggedBlob)
const flaggedRecovered = pdfEditableTextWidgets(
  flaggedAnnotations as never, [1, 0, 0, -1, 0, 120], 240, 120, 1)
assert.equal(flaggedRecovered.length, 1, 'an invisible widget is recovered')
const flaggedResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Hidden',
    text: makeText({ content: 'value', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      ...(flaggedRecovered[0]?.metadata ?? {}),
      sourceFormat: 'pdf',
      editableObject: 'formText',
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(flaggedBytes),
    fileName: 'flagged.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const flaggedOut = (await loadPdf(flaggedResult.blob)).getForm().getTextField('Hidden')
const flaggedFlags = flaggedOut.acroField.getWidgets()[0]?.dict
  .lookup(PDFName.of('F'), PDFNumber)?.asNumber()
assert.equal(flaggedFlags, 1 | 128 | 4,
  'the annotation flags of an imported widget are kept, with the print flag')
assert.equal(flaggedOut.acroField.getWidgets()[0]?.dict
  .lookupMaybe(PDFName.of('H'), PDFName)?.decodeText(), 'N',
  'the highlighting mode of an imported widget is kept')

// The border style and the appearance characteristics of a widget are recovered
// from the imported document and written back into the exported field.
const borderedSource = await PDFDocument.create()
const borderedPage = borderedSource.addPage([240, 120])
const borderedField = borderedSource.getForm().createTextField('Bordered')
borderedField.setText('Ada')
borderedField.addToPage(borderedPage, { x: 20, y: 70, width: 100, height: 20 })
const borderedWidget = borderedField.acroField.getWidgets()[0]
borderedWidget.dict.set(PDFName.of('BS'), borderedSource.context.obj({
  Type: PDFName.of('Border'), W: 2, S: PDFName.of('D'), D: [3, 2],
}))
borderedWidget.dict.set(PDFName.of('MK'), borderedSource.context.obj({
  BC: [0, 0, 0], BG: [1, 1, 1], R: 0,
}))
const borderedBytes = await borderedSource.save()
const borderedBlob = new Blob(
  [borderedBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
const borderedAnnotations = await pdfjsAnnotations(borderedBlob)
const borderedRecovered = pdfEditableTextWidgets(
  borderedAnnotations as never, [1, 0, 0, -1, 0, 120], 240, 120, 1)
const borderedMetadata = borderedRecovered[0]?.metadata ?? {}
assert.equal(borderedMetadata.sourceBorderWidth, 2, 'the widget border width is recovered')
assert.equal(borderedMetadata.sourceBorderStyle, 'D', 'the widget border style is recovered')
assert.deepEqual(borderedMetadata.sourceBorderDash, [3, 2], 'the widget dash array is recovered')
assert.deepEqual(borderedMetadata.sourceBorderColor, [0, 0, 0],
  'the widget border color is recovered')
assert.deepEqual(borderedMetadata.sourceBackgroundColor, [255, 255, 255],
  'the widget background color is recovered')
const borderedResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Bordered',
    text: makeText({ content: 'Ada', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      ...borderedMetadata,
      sourceFormat: 'pdf',
      editableObject: 'formText',
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(borderedBytes),
    fileName: 'bordered.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const borderedExport = (await loadPdf(borderedResult.blob)).getForm().getTextField('Bordered')
const borderedExportWidget = borderedExport.acroField.getWidgets()[0]
const exportedBorder = borderedExportWidget.dict.lookup(PDFName.of('BS'), PDFDict)
assert.equal(exportedBorder?.lookup(PDFName.of('W'), PDFNumber)?.asNumber(), 2,
  'the widget border width is written back')
assert.equal(exportedBorder?.lookup(PDFName.of('S'), PDFName)?.decodeText(), 'D',
  'the widget border style is written back')
assert.deepEqual(exportedBorder?.lookup(PDFName.of('D'), PDFArray)?.asArray()
  .map(entry => (entry as PDFNumber).asNumber()), [3, 2],
  'the widget dash array is written back')
const exportedCharacteristics = borderedExportWidget.dict.lookup(PDFName.of('MK'), PDFDict)
assert.deepEqual(exportedCharacteristics?.lookup(PDFName.of('BC'), PDFArray)?.asArray()
  .map(entry => (entry as PDFNumber).asNumber()), [0, 0, 0],
  'the widget border color is written back')
assert.deepEqual(exportedCharacteristics?.lookup(PDFName.of('BG'), PDFArray)?.asArray()
  .map(entry => (entry as PDFNumber).asNumber()), [1, 1, 1],
  'the widget background color is written back')

// The quadding and the field action of an imported field are read from the
// retained source bytes, because PDF.js does not report them.
const detailedSource = await PDFDocument.create()
const detailedPage = detailedSource.addPage([240, 120])
const detailedChoice = detailedSource.getForm().createDropdown('Country')
detailedChoice.setOptions(['Canada', 'Mexico'])
detailedChoice.select('Canada')
detailedChoice.addToPage(detailedPage, { x: 20, y: 70, width: 100, height: 20 })
detailedChoice.acroField.dict.set(PDFName.of('Q'), detailedSource.context.obj(1))
const detailedText = detailedSource.getForm().createTextField('Total')
detailedText.setText('42')
detailedText.addToPage(detailedPage, { x: 20, y: 40, width: 100, height: 20 })
detailedText.acroField.dict.set(PDFName.of('A'), detailedSource.context.obj({
  S: PDFName.of('JavaScript'),
  JS: PDFHexString.fromText('event.value = "changed";'),
}))
const detailedBytes = await detailedSource.save()
const detailedLayer = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Dropdown: Country',
  text: makeText({ content: 'Canada', x: 22, y: 72, fontSize: 14 }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'formChoice',
    sourceFieldName: 'Country',
    sourceWidgetRect: [20, 70, 100, 20],
    sourceChoiceCombo: true,
    sourceChoiceOptions: [{ value: 'Canada', display: 'Canada' }],
    sourceFieldValue: ['Canada'],
  },
})
const detailedTextLayer = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Field: Total',
  text: makeText({ content: '42', x: 22, y: 42, fontSize: 14 }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'formText',
    sourceFieldName: 'Total',
    sourceWidgetRect: [20, 40, 100, 20],
  },
})
// The source holds both fields, so an export that keeps one of them has to
// account for the other one as well. A form control is semantic state, so an
// export that drops it without a deletion record fails closed.
const detailedResult = await documentToVectorPdf(makeDoc([detailedLayer, detailedTextLayer], {
  pdfSource: {
    bytes: new Uint8Array(detailedBytes),
    fileName: 'detailed.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const detailedChoiceField = (await loadPdf(detailedResult.blob)).getForm().getDropdown('Country')
assert.equal(detailedChoiceField.acroField.dict.lookup(PDFName.of('Q'), PDFNumber)?.asNumber(),
  1, 'the quadding of the source field is written back')

const detailedActionResult = await documentToVectorPdf(makeDoc([
  detailedTextLayer,
  detailedLayer,
], {
  pdfSource: {
    bytes: new Uint8Array(detailedBytes),
    fileName: 'detailed.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true, formActions: true })
const detailedTextField = (await loadPdf(detailedActionResult.blob)).getForm().getTextField('Total')
const detailedAction = detailedTextField.acroField.dict.lookup(PDFName.of('A'), PDFDict)
assert.equal(detailedAction?.lookup(PDFName.of('S'), PDFName)?.decodeText(), 'JavaScript',
  'the field action is written as a JavaScript action')
assert.equal(detailedAction?.lookup(PDFName.of('JS'), PDFHexString)?.decodeText(),
  'event.value = "changed";', 'the field action keeps its script')
const plainActionResult = await documentToVectorPdf(makeDoc([
  detailedTextLayer,
  detailedLayer,
], {
  pdfSource: {
    bytes: new Uint8Array(detailedBytes),
    fileName: 'detailed.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
assert.equal((await loadPdf(plainActionResult.blob)).getForm().getTextField('Total')
  .acroField.dict.get(PDFName.of('A')), undefined,
  'the field action stays out of the export unless scripts are requested')

// The default resources of an imported form hold the faces its widgets use. A
// widget appearance often has no resources of its own and uses the resources of
// the form instead, so they have to travel with the export.
const formResourceSource = await PDFDocument.create()
const formResourcePage = formResourceSource.addPage([240, 120])
const formResourceFont = await formResourceSource.embedFont(StandardFonts.Helvetica)
const formResourceField = formResourceSource.getForm().createTextField('Name')
formResourceField.setText('Ada')
formResourceField.addToPage(formResourcePage, { x: 20, y: 70, width: 100, height: 20 })
const formResourceAppearance = formResourceSource.context.stream(
  'BT /Helv 12 Tf 2 4 Td (Ada) Tj ET',
  { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 20] },
)
const formResourceWidget = formResourceField.acroField.getWidgets()[0]
formResourceWidget.setNormalAppearance(formResourceSource.context.register(formResourceAppearance))
formResourceSource.getForm().acroForm.dict.set(PDFName.of('DR'), formResourceSource.context.obj({
  Font: { Helv: formResourceFont.ref },
}))
const formResourceRect = formResourceWidget.getRectangle()
// The appearance of the widget is kept as it is, without the resources it
// would get from a regenerated one.
const formResourceBytes = await formResourceSource.save({ updateFieldAppearances: false })
const formResourceResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Name',
    text: makeText({ content: 'Ada', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formText',
      sourceFieldName: 'Name',
      sourceWidgetRect: [20, 70, 100, 20],
      sourcePdfRect: [
        formResourceRect.x, formResourceRect.y,
        formResourceRect.x + formResourceRect.width,
        formResourceRect.y + formResourceRect.height,
      ],
      pageNumber: 1,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(formResourceBytes),
    fileName: 'form-resources.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
const formResourceDoc = await loadPdf(formResourceResult.blob)
const formResourceExport = formResourceDoc.getForm().getTextField('Name')
const [formResourceExportWidget] = formResourceExport.acroField.getWidgets()
const formResourceExportAppearance = formResourceExportWidget.dict
  .lookup(PDFName.of('AP'), PDFDict)?.lookup(PDFName.of('N'))
const formResourceExportStream = formResourceExportAppearance instanceof PDFRef
  ? formResourceDoc.context.lookup(formResourceExportAppearance)
  : formResourceExportAppearance
assert.ok(formResourceExportStream instanceof PDFStream,
  'the appearance of the imported widget is kept')
const formResourceExportFonts = formResourceExportStream.dict
  .lookup(PDFName.of('Resources'), PDFDict)?.lookup(PDFName.of('Font'), PDFDict)
assert.ok(formResourceExportFonts?.get(PDFName.of('Helv')),
  'the appearance of the widget finds the face of the form')
const formResourceExportDr = formResourceDoc.getForm().acroForm.dict
  .lookup(PDFName.of('DR'), PDFDict)?.lookup(PDFName.of('Font'), PDFDict)
assert.ok(formResourceExportDr?.get(PDFName.of('Helv')),
  'the default resources of the form travel with the export')

// A copied appearance may carry only part of its resources. The missing face is
// filled from the form it came from, even when the export uses the same
// resource name for another face. The appearance's own resources win.
const partialResourceSource = await PDFDocument.create()
const partialResourcePage = partialResourceSource.addPage([240, 120])
const partialResourceTimes = await partialResourceSource.embedFont(StandardFonts.TimesRoman)
const partialResourceField = partialResourceSource.getForm().createTextField('Name')
partialResourceField.setText('Ada')
partialResourceField.addToPage(partialResourcePage, { x: 20, y: 70, width: 100, height: 20 })
const partialResourceAppearance = partialResourceSource.context.stream(
  'BT /Helvetica 12 Tf 2 4 Td (Ada) Tj ET',
  {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 20],
    // The font is deliberately missing from the appearance's own resources.
    Resources: { Font: {} },
  },
)
const partialResourceWidget = partialResourceField.acroField.getWidgets()[0]
partialResourceWidget.setNormalAppearance(
  partialResourceSource.context.register(partialResourceAppearance))
partialResourceSource.getForm().acroForm.dict.set(PDFName.of('DR'),
  partialResourceSource.context.obj({ Font: { Helvetica: partialResourceTimes.ref } }))
const partialResourceRect = partialResourceWidget.getRectangle()
const partialResourceBytes = await partialResourceSource.save({ updateFieldAppearances: false })
const partialResourceResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Name',
    text: makeText({ content: 'Ada', x: 22, y: 72, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf', editableObject: 'formText', sourceFieldName: 'Name',
      sourceWidgetRect: [20, 70, 100, 20],
      sourcePdfRect: [
        partialResourceRect.x, partialResourceRect.y,
        partialResourceRect.x + partialResourceRect.width,
        partialResourceRect.y + partialResourceRect.height,
      ],
      pageNumber: 1,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(partialResourceBytes),
    fileName: 'partial-resources.pdf', pageCount: 1, importedPages: [0],
  },
}), { ...options(), textFields: true, fontLoader: async () => null })
const partialResourceDoc = await loadPdf(partialResourceResult.blob)
const partialResourceExport = partialResourceDoc.getForm().getTextField('Name')
const [partialResourceExportWidget] = partialResourceExport.acroField.getWidgets()
const partialResourceAppearanceRef = partialResourceExportWidget.dict
  .lookup(PDFName.of('AP'), PDFDict)?.lookup(PDFName.of('N'))
const partialResourceStream = partialResourceAppearanceRef instanceof PDFRef
  ? partialResourceDoc.context.lookup(partialResourceAppearanceRef)
  : partialResourceAppearanceRef
assert.ok(partialResourceStream instanceof PDFStream,
  'the appearance with incomplete resources is kept')
const partialResourceFont = partialResourceStream.dict
  .lookup(PDFName.of('Resources'), PDFDict)?.lookup(PDFName.of('Font'), PDFDict)
  ?.lookup(PDFName.of('Helvetica'), PDFDict)
assert.equal(partialResourceFont?.lookupMaybe(PDFName.of('BaseFont'), PDFName)?.decodeText(),
  'Times-Roman', 'the appearance finds the face of its own form, not the export’s face')
const partialResourceFormFont = partialResourceDoc.getForm().acroForm.dict
  .lookup(PDFName.of('DR'), PDFDict)?.lookup(PDFName.of('Font'), PDFDict)
  ?.lookup(PDFName.of('Helvetica'), PDFDict)
assert.equal(partialResourceFormFont?.lookupMaybe(PDFName.of('BaseFont'), PDFName)?.decodeText(),
  'Helvetica', 'the form-wide resource keeps the face of the export')

// Revealed imported unsigned signature widgets become empty signature fields.
const importedSignatureLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Signature: Approval',
  shape: makeShape({
    shape: 'rect', x: 20, y: 30, w: 100, h: 20,
    fill: '#ffffff', stroke: '#8a8a8a', strokeWidth: 1,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'formSignature',
    sourceFieldName: 'Approval',
    sourceWidgetRect: [20, 30, 100, 20],
    sourceRequired: true,
    sourceTooltip: 'Sign here',
    sourceFieldFlags: 2,
    readOnlyField: true,
  },
})
const importedSignatureResult = await documentToVectorPdf(
  makeDoc([importedSignatureLayer]), { ...options(), textFields: true })
assert.equal(importedSignatureResult.signatureFields, 1,
  'revealed unsigned signature becomes an AcroForm signature field')
assert.equal(importedSignatureResult.vectorLayers, 0)
const importedSignatureDoc = await loadPdf(importedSignatureResult.blob)
const importedSignature = importedSignatureDoc.getForm().getSignature('Approval')
assert.equal(importedSignature.isRequired(), true, 'signature required flag is preserved')
assert.equal(importedSignature.isReadOnly(), true, 'signature read-only flag is preserved')
const [importedSignatureWidget] = importedSignature.acroField.getWidgets()
const importedSignatureRect = importedSignatureWidget.getRectangle()
assert.ok(Math.abs(importedSignatureRect.x - 14.4) < 0.01, 'signature source x is preserved')
assert.ok(Math.abs(importedSignatureRect.y - 36) < 0.01, 'signature source y is preserved')
assert.ok(Math.abs(importedSignatureRect.width - 72) < 0.01, 'signature source width is preserved')
assert.ok(Math.abs(importedSignatureRect.height - 14.4) < 0.01, 'signature source height is preserved')
assert.equal(importedSignatureWidget.dict.get(PDFName.of('FT'))?.toString(), '/Sig')
assert.equal(importedSignatureWidget.dict.get(PDFName.of('V')), undefined,
  'recreated signature field has no stale signature value')
assert.equal(importedSignatureWidget.dict.lookup(PDFName.of('TU'), PDFHexString)?.decodeText(),
  'Sign here', 'signature tooltip is preserved')
assert.equal(importedSignatureWidget.dict.get(PDFName.of('Ff'))?.toString(), '3',
  'signature required/read-only field flags are preserved')
assert.ok(importedSignatureWidget.dict.get(PDFName.of('OC')),
  'signature visibility follows the layer group')

// Without the opt-in, the revealed signature layer stays a static vector.
const staticSignatureResult = await documentToVectorPdf(
  makeDoc([importedSignatureLayer]), options())
assert.equal(staticSignatureResult.signatureFields, 0)
assert.equal(staticSignatureResult.vectorLayers, 1)
assert.equal((await loadPdf(staticSignatureResult.blob)).catalog.get(PDFName.of('AcroForm')),
  undefined, 'static signature placeholders do not create an AcroForm')

// Flattened fallbacks still recreate revealed signature widgets.
const flattenedSignatureResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'adjustment', adjustment: { type: 'brightness-contrast', params: {} } }),
  importedSignatureLayer,
]), { ...options(), textFields: true })
assert.equal(flattenedSignatureResult.flattened, true)
assert.equal(flattenedSignatureResult.signatureFields, 1)
assert.equal((await loadPdf(flattenedSignatureResult.blob)).getForm()
  .getSignature('Approval').isRequired(), true,
'flattened pages keep the revealed signature field')

// Revealed imported checkboxes and radio buttons become real AcroForm buttons.
const importedCheckboxLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Checkbox: Terms',
  shape: makeShape({
    shape: 'rect', x: 20, y: 30, w: 12, h: 12,
    fill: '#333333', stroke: '#333333', strokeWidth: 1,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'formCheckbox',
    sourceFieldName: 'Terms',
    buttonValue: 'Yes',
    checked: true,
    sourceDefaultValue: 'Off',
    readOnlyField: true,
    sourceRequired: true,
    sourceTooltip: 'Accept terms',
    sourceFieldFlags: 6,
  },
})
const importedCheckboxResult = await documentToVectorPdf(
  makeDoc([importedCheckboxLayer]), { ...options(), textFields: true })
assert.equal(importedCheckboxResult.buttonFields, 1)
assert.equal(importedCheckboxResult.textFields, 0)
assert.equal(importedCheckboxResult.vectorLayers, 0)
const importedCheckboxDoc = await loadPdf(importedCheckboxResult.blob)
const importedCheckbox = importedCheckboxDoc.getForm().getCheckBox('Terms')
assert.equal(importedCheckbox.isChecked(), true)
assert.equal(importedCheckbox.acroField.dict.lookup(PDFName.of('DV'), PDFName)?.decodeText(),
  'Off', 'checkbox default state is preserved for reset-form behavior')
assert.equal(importedCheckbox.isReadOnly(), true)
assert.equal(importedCheckbox.isRequired(), true, 'checkbox required flag is preserved')
assert.equal(importedCheckbox.isExported(), false, 'checkbox no-export flag is preserved')
assert.equal(importedCheckbox.acroField.dict.lookup(PDFName.of('TU'), PDFHexString)?.decodeText(),
  'Accept terms', 'checkbox tooltip is preserved')
const [importedCheckboxWidget] = importedCheckbox.acroField.getWidgets()
assert.ok((importedCheckboxWidget.getFlags() & 4) === 4, 'checkbox widget is printable')
assert.ok(importedCheckboxWidget.dict.get(PDFName.of('OC')),
  'checkbox visibility follows the layer group')
const importedCheckboxRect = importedCheckboxWidget.getRectangle()
assert.ok(Math.abs(importedCheckboxRect.x - 14.4) < 0.01, 'checkbox x matches the placeholder')
assert.ok(Math.abs(importedCheckboxRect.y - 41.76) < 0.01, 'checkbox y matches the placeholder')
assert.ok(Math.abs(importedCheckboxRect.width - 8.64) < 0.01)
assert.ok(Math.abs(importedCheckboxRect.height - 8.64) < 0.01)
const importedCheckboxAnnotations = await pdfjsAnnotations(importedCheckboxResult.blob)
assert.equal(importedCheckboxAnnotations.length, 1)
assert.equal(importedCheckboxAnnotations[0].fieldType, 'Btn')
assert.equal(importedCheckboxAnnotations[0].fieldName, 'Terms')
assert.equal(importedCheckboxAnnotations[0].required, true,
  'exported checkbox reports its required flag to readers')
assert.equal(importedCheckboxAnnotations[0].alternativeText, 'Accept terms',
  'exported checkbox reports its tooltip to readers')

const importedRadioResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Radio: Plan · Basic',
    shape: makeShape({
      shape: 'ellipse', x: 20, y: 20, w: 12, h: 12,
      fill: '#ffffff', stroke: '#333333', strokeWidth: 1,
    }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formRadio',
      sourceFieldName: 'Plan',
      buttonValue: 'Basic',
      checked: true,
      sourceDefaultValue: 'Pro',
      // The group keeps one of its buttons selected and shares one on-state.
      sourceFieldFlags: 0x4000 | 0x2000000,
    },
  }),
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Radio: Plan · Pro',
    shape: makeShape({
      shape: 'ellipse', x: 40, y: 20, w: 12, h: 12,
      fill: '#ffffff', stroke: '#333333', strokeWidth: 1,
    }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formRadio',
      sourceFieldName: 'Plan',
      buttonValue: 'Pro',
      checked: false,
      sourceDefaultValue: 'Pro',
    },
  }),
]), { ...options(), textFields: true })
assert.equal(importedRadioResult.buttonFields, 1, 'radio widgets share one field')
assert.equal(importedRadioResult.layerGroups, 2, 'each radio widget keeps its layer group')
const importedRadioDoc = await loadPdf(importedRadioResult.blob)
const importedRadio = importedRadioDoc.getForm().getRadioGroup('Plan')
assert.deepEqual(importedRadio.getOptions().sort(), ['Basic', 'Pro'])
assert.equal(importedRadio.getSelected(), 'Basic')
assert.equal(importedRadio.acroField.dict.lookup(PDFName.of('DV'), PDFName)?.decodeText(),
  'Pro', 'radio default option is preserved independently of the current selection')
assert.equal(importedRadio.acroField.getWidgets().length, 2)
assert.equal(importedRadio.isOffToggleable(), false,
  'the no-toggle-to-off flag of the radio group is preserved')
assert.equal(importedRadio.isMutuallyExclusive(), false,
  'the radios-in-unison flag of the radio group is preserved')
for (const radioWidget of importedRadio.acroField.getWidgets()) {
  assert.ok(radioWidget.dict.get(PDFName.of('OC')),
    'each radio widget follows its own layer group')
}
const importedRadioAnnotations = await pdfjsAnnotations(importedRadioResult.blob)
assert.equal(importedRadioAnnotations.filter(entry => entry.fieldType === 'Btn').length, 2)

// Without the opt-in, imported buttons stay ordinary vector placeholders.
const staticButtonResult = await documentToVectorPdf(
  makeDoc([importedCheckboxLayer]), options())
assert.equal(staticButtonResult.buttonFields, 0)
assert.equal(staticButtonResult.vectorLayers, 1)
assert.equal((await loadPdf(staticButtonResult.blob)).catalog.get(PDFName.of('AcroForm')),
  undefined, 'static button placeholders do not create an AcroForm')

// A revealed imported push button becomes a real AcroForm button, so the
// reader can click it and the action of the source runs.
const pushSource = await PDFDocument.create()
const pushPage = pushSource.addPage([200, 100])
const pushFont = await pushSource.embedFont(StandardFonts.Helvetica)
pushPage.drawText('Form with a button', { x: 20, y: 85, size: 10, font: pushFont })
const pushWidget = pushSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Btn', T: PDFString.of('Send'),
  Rect: [20, 40, 120, 60], F: 4, Ff: 65536,
  A: pushSource.context.obj({ S: 'URI', URI: PDFString.of('https://example.com/send') }),
  AP: { N: pushSource.context.register(pushSource.context.stream(
    '0.9 0.9 0.9 rg 0 0 100 20 re f',
    { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 20], Resources: {} })) },
})
const pushWidgetRef = pushSource.context.register(pushWidget)
pushPage.node.addAnnot(pushWidgetRef)
pushSource.catalog.set(PDFName.of('AcroForm'), pushSource.context.register(
  pushSource.context.obj({ Fields: pushSource.context.obj([pushWidgetRef]) })))
const pushBytes = await pushSource.save()

const importedPushLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Push button: Send',
  shape: makeShape({
    shape: 'rect', x: 20, y: 40, w: 100, h: 20,
    fill: '#e6e6e6', stroke: '#333333', strokeWidth: 1,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    pageNumber: 1,
    editableObject: 'formPushButton',
    sourceFieldName: 'Send',
    sourceButtonLabel: 'Send',
    sourceWidgetRect: [20, 40, 100, 20],
    sourcePdfRect: [20, 40, 120, 60],
    sourceTooltip: 'Send the form',
    sourceFieldFlags: 0,
  },
})
const importedPushResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  importedPushLayer,
], {
  pdfSource: {
    bytes: new Uint8Array(pushBytes),
    fileName: 'push-button.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
assert.equal(importedPushResult.buttonFields, 1, 'the push button becomes a form field')
assert.equal(importedPushResult.vectorLayers, 0, 'the button is not drawn as a shape')
const importedPushDoc = await loadPdf(importedPushResult.blob)
const importedPushFields = importedPushDoc.getForm().getFields()
assert.equal(importedPushFields.length, 1, 'the export holds one field')
assert.equal(importedPushFields[0].getName(), 'Send', 'the button keeps the name of the source')
const importedPushWidget = importedPushFields[0].acroField.getWidgets()[0]
assert.equal(importedPushWidget.dict.get(PDFName.of('FT'))?.toString(), '/Btn',
  'the button is a button field')
assert.equal(importedPushWidget.dict.get(PDFName.of('Ff'))?.toString(), '65536',
  'the button is a push button')
assert.equal(importedPushWidget.dict.lookup(PDFName.of('TU'), PDFHexString)?.decodeText(),
  'Send the form', 'the tooltip of the button survives the export')
assert.equal(importedPushWidget.dict.lookup(PDFName.of('A'), PDFDict)
  ?.lookup(PDFName.of('URI'), PDFString)?.decodeText(), 'https://example.com/send',
  'the action of the button survives the export')
assert.ok(importedPushWidget.dict.get(PDFName.of('AP')),
  'the button keeps the appearance of the source')
assert.ok(importedPushWidget.dict.get(PDFName.of('OC')),
  'button visibility follows the layer group')
const importedPushRect = importedPushWidget.getRectangle()
// The page of the export is the page of the source, so one pixel of the
// placeholder is one point of the export.
assert.ok(Math.abs(importedPushRect.x - 20) < 0.01, 'push button x matches the placeholder')
assert.ok(Math.abs(importedPushRect.y - 40) < 0.01, 'push button y matches the placeholder')
assert.ok(Math.abs(importedPushRect.width - 100) < 0.01, 'push button width matches the placeholder')
assert.ok(Math.abs(importedPushRect.height - 20) < 0.01, 'push button height matches the placeholder')

// Without the opt-in, the push button stays an ordinary vector placeholder.
const staticPushResult = await documentToVectorPdf(makeDoc([importedPushLayer]), options())
assert.equal(staticPushResult.buttonFields, 0)
assert.equal(staticPushResult.vectorLayers, 1)

// A push button is a form control, so the export writes it exactly once. The
// button is not recovered as a link as well, so the reader sees one control.
const importedPushAnnots = importedPushDoc.getPage(0).node.Annots()
assert.equal(importedPushAnnots?.size() ?? 0, 1,
  'the push button is written once, without a second link annotation')
const importedPushSubtypes = (importedPushAnnots?.asArray() ?? []).map(entry => {
  const dict = importedPushDoc.context.lookup(entry)
  return dict instanceof PDFDict ? dict.get(PDFName.of('Subtype'))?.toString() : ''
})
assert.deepEqual(importedPushSubtypes, ['/Widget'],
  'the export holds the widget of the button and no link annotation')

// The web address of the action of a button survives the export even when the
// bytes of the source are gone, because the import recovered it.
const pushUrlLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Push button: Send',
  shape: makeShape({
    shape: 'rect', x: 20, y: 40, w: 100, h: 20,
    fill: '#e6e6e6', stroke: '#333333', strokeWidth: 1,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    pageNumber: 1,
    editableObject: 'formPushButton',
    sourceFieldName: 'Send',
    sourceButtonLabel: 'Send',
    sourceWidgetRect: [20, 40, 100, 20],
    sourcePdfRect: [20, 40, 120, 60],
    sourceUrl: 'https://example.com/send',
  },
})
const pushUrlResult = await documentToVectorPdf(makeDoc([pushUrlLayer]), {
  ...options(), textFields: true,
})
const pushUrlDoc = await loadPdf(pushUrlResult.blob)
const pushUrlWidget = pushUrlDoc.getForm().getFields()[0]?.acroField.getWidgets()[0]
assert.equal(pushUrlWidget?.dict.lookup(PDFName.of('A'), PDFDict)
  ?.lookup(PDFName.of('URI'), PDFString)?.decodeText(), 'https://example.com/send',
  'the action of a push button survives without the bytes of the source')
const pushUrlAnnots = pushUrlDoc.getPage(0).node.Annots()
assert.equal(pushUrlAnnots?.size() ?? 0, 1,
  'the button is written once even without the bytes of the source')

// A button that cannot become a field keeps its place and its action: the
// export writes the web address as a link over the button.
const staticPushUrlResult = await documentToVectorPdf(makeDoc([pushUrlLayer]), options())
const staticPushUrlDoc = await loadPdf(staticPushUrlResult.blob)
const staticPushUrlAnnots = staticPushUrlDoc.getPage(0).node.Annots()
assert.equal(staticPushUrlAnnots?.size() ?? 0, 1,
  'a static push button keeps one link annotation')
const staticPushUrlDict = staticPushUrlAnnots
  ? staticPushUrlDoc.context.lookup(staticPushUrlAnnots.get(0))
  : undefined
assert.equal(staticPushUrlDict instanceof PDFDict
  ? staticPushUrlDict.get(PDFName.of('Subtype'))?.toString() : '', '/Link',
  'the action of a static push button is written as a link')
assert.equal(staticPushUrlDict instanceof PDFDict
  ? staticPushUrlDict.lookup(PDFName.of('A'), PDFDict)
    ?.lookup(PDFName.of('URI'), PDFString)?.decodeText() : undefined,
  'https://example.com/send', 'the link of a static push button opens the same place')

// Revealed imported dropdown/list widgets become real AcroForm choice fields.
const importedDropdownLayer = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Dropdown: Plan',
  text: makeText({ content: 'Pro', x: 22, y: 32, fontSize: 14 }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'formChoice',
    sourceFieldName: 'Plan',
    sourceFieldValue: ['pro'],
    sourceDefaultValue: ['basic'],
    sourceWidgetRect: [20, 30, 100, 20],
    sourceChoiceOptions: [
      { value: 'basic', display: 'Basic' },
      { value: 'pro', display: 'Pro' },
    ],
    sourceChoiceDisplayText: 'Pro',
    sourceChoiceCombo: true,
    readOnlyField: true,
    sourceRequired: true,
    sourceTooltip: 'Choose a plan',
    sourceFieldFlags: 2 | 0x80000 | 0x4000000 | 0x400000,
  },
})
const importedDropdownResult = await documentToVectorPdf(
  makeDoc([importedDropdownLayer]), { ...options(), textFields: true })
assert.equal(importedDropdownResult.choiceFields, 1)
assert.equal(importedDropdownResult.textFields, 0)
assert.equal(importedDropdownResult.textLayers, 1)
const importedDropdownDoc = await loadPdf(importedDropdownResult.blob)
const importedDropdown = importedDropdownDoc.getForm().getDropdown('Plan')
assert.deepEqual(importedDropdown.getOptions(), ['Basic', 'Pro'])
assert.deepEqual(importedDropdown.getSelected(), ['pro'],
  'the export value is preserved when it differs from the display value')
assert.equal(importedDropdown.isReadOnly(), true)
assert.equal(importedDropdown.isRequired(), true, 'dropdown required flag is preserved')
assert.equal(importedDropdown.acroField.dict.lookup(PDFName.of('TU'), PDFHexString)?.decodeText(),
  'Choose a plan', 'dropdown tooltip is preserved')
assert.equal(importedDropdown.isMultiselect(), false)
assert.equal(importedDropdown.isSorted(), true, 'choice sort flag is preserved')
assert.equal(importedDropdown.isSelectOnClick(), true, 'choice commit-on-select flag is preserved')
assert.equal(importedDropdown.isSpellChecked(), false, 'choice do-not-spell-check flag is preserved')
assert.equal(importedDropdown.acroField.dict.lookup(PDFName.of('DV'), PDFHexString)?.decodeText(),
  'basic', 'choice default value is preserved for reset-form behavior')
const [importedDropdownWidget] = importedDropdown.acroField.getWidgets()
assert.ok(importedDropdownWidget.dict.get(PDFName.of('OC')),
  'dropdown visibility follows the layer group')
const importedDropdownRect = importedDropdownWidget.getRectangle()
assert.ok(Math.abs(importedDropdownRect.x - 14.4) < 0.01, 'dropdown x matches the placeholder')
assert.ok(Math.abs(importedDropdownRect.y - 36) < 0.01, 'dropdown y matches the placeholder')
assert.ok(Math.abs(importedDropdownRect.width - 72) < 0.01)
assert.ok(Math.abs(importedDropdownRect.height - 14.4) < 0.01)
const importedDropdownAnnotations = await pdfjsAnnotations(importedDropdownResult.blob)
assert.equal(importedDropdownAnnotations.length, 1)
assert.equal(importedDropdownAnnotations[0].fieldType, 'Ch')
assert.equal(importedDropdownAnnotations[0].fieldName, 'Plan')
assert.equal(importedDropdownAnnotations[0].combo, true)
assert.deepEqual(importedDropdownAnnotations[0].fieldValue, ['pro'])
assert.deepEqual(importedDropdownAnnotations[0].options, [
  { exportValue: 'basic', displayValue: 'Basic' },
  { exportValue: 'pro', displayValue: 'Pro' },
])
assert.equal(importedDropdownAnnotations[0].required, true,
  'exported dropdown reports its required flag to readers')
assert.equal(importedDropdownAnnotations[0].alternativeText, 'Choose a plan',
  'exported dropdown reports its tooltip to readers')

const importedListResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · List: Tags',
    text: makeText({
      content: 'Alpha\nGamma', x: 22, y: 62, fontSize: 12,
      boxWidth: 96, boxHeight: 36,
    }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formChoice',
      sourceFieldName: 'Tags',
      sourceFieldValue: ['a', 'c'],
      sourceDefaultValue: ['b'],
      sourceWidgetRect: [20, 60, 100, 40],
      sourceChoiceOptions: [
        { value: 'a', display: 'Alpha' },
        { value: 'b', display: 'Beta' },
        { value: 'c', display: 'Gamma' },
      ],
      sourceChoiceDisplayText: 'Alpha\nGamma',
      sourceChoiceCombo: false,
      sourceChoiceMultiSelect: true,
    },
  }),
]), { ...options(), textFields: true })
assert.equal(importedListResult.choiceFields, 1)
const importedListDoc = await loadPdf(importedListResult.blob)
const importedList = importedListDoc.getForm().getOptionList('Tags')
assert.deepEqual(importedList.getOptions(), ['Alpha', 'Beta', 'Gamma'])
assert.deepEqual(importedList.getSelected(), ['a', 'c'])
assert.equal(importedList.isMultiselect(), true)
const importedListDefault = importedList.acroField.dict.lookup(PDFName.of('DV'), PDFArray)
assert.equal(importedListDefault?.lookup(0, PDFHexString)?.decodeText(), 'b',
  'multi-select default value is preserved as an array')
assert.equal(importedList.acroField.getWidgets().length, 1)
const importedListAnnotations = await pdfjsAnnotations(importedListResult.blob)
assert.equal(importedListAnnotations[0].fieldType, 'Ch')
assert.equal(importedListAnnotations[0].combo, false)
assert.equal(importedListAnnotations[0].multiSelect, true)
assert.deepEqual(importedListAnnotations[0].fieldValue, ['a', 'c'])

// Widgets recovered from one choice field share the field, options and value.
const groupedChoiceLayers = [30, 60].map((top, index) => makeLayer({
  kind: 'text',
  name: `PDF P1 · Dropdown: Country ${index + 1}`,
  text: makeText({ content: 'Canada', x: 22, y: top + 2, fontSize: 14 }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'formChoice',
    sourceFieldName: 'Country',
    sourceFieldValue: ['ca'],
    sourceWidgetRect: [20, top, 100, 20],
    sourceChoiceOptions: [
      { value: 'ca', display: 'Canada' },
      { value: 'us', display: 'United States' },
    ],
    sourceChoiceDisplayText: 'Canada',
    sourceChoiceCombo: true,
  },
}))
const groupedChoiceResult = await documentToVectorPdf(
  makeDoc(groupedChoiceLayers), { ...options(), textFields: true })
assert.equal(groupedChoiceResult.choiceFields, 1,
  'widgets of one source choice field count as one field')
assert.equal(groupedChoiceResult.textLayers, 2)
const groupedChoiceForm = (await loadPdf(groupedChoiceResult.blob)).getForm()
assert.equal(groupedChoiceForm.getFields().length, 1,
  'widgets of one source choice field share one AcroForm field')
const groupedChoice = groupedChoiceForm.getDropdown('Country')
assert.deepEqual(groupedChoice.getOptions(), ['Canada', 'United States'],
  'grouped widgets keep the source option list')
assert.deepEqual(groupedChoice.getSelected(), ['ca'],
  'grouped widgets keep the source selection')
const groupedChoiceWidgets = groupedChoice.acroField.getWidgets()
assert.equal(groupedChoiceWidgets.length, 2,
  'both source choice rectangles are registered as widgets')
const groupedChoiceRects = groupedChoiceWidgets.map(widget => widget.getRectangle())
assert.ok(Math.abs(groupedChoiceRects[0].y - 36) < 0.01 &&
  Math.abs(groupedChoiceRects[1].y - 14.4) < 0.01,
  'each choice widget keeps its own source rectangle')
const groupedChoiceAppearances = groupedChoiceWidgets.map(widget => {
  const appearance = widget.dict.lookupMaybe(PDFName.of('AP'), PDFDict)
  return appearance?.get(PDFName.of('N'))?.toString()
})
assert.ok(groupedChoiceAppearances[0] && groupedChoiceAppearances[1] &&
  groupedChoiceAppearances[0] !== groupedChoiceAppearances[1],
  'each choice widget keeps its own appearance stream')
const groupedChoiceAnnotations = await pdfjsAnnotations(groupedChoiceResult.blob)
assert.equal(groupedChoiceAnnotations.length, 2,
  'readers see one annotation per grouped choice widget')
assert.deepEqual(groupedChoiceAnnotations.map(annotation => annotation.fieldName),
  ['Country', 'Country'],
  'both grouped choice annotations belong to the same field')
assert.deepEqual(groupedChoiceAnnotations.map(annotation => annotation.fieldValue),
  [['ca'], ['ca']],
  'both grouped choice widgets report the shared selection')

// An empty choice widget is still restored so recipients can fill it.
const emptyChoiceResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Dropdown: Empty',
    text: makeText({ content: '', x: 22, y: 32, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formChoice',
      sourceFieldName: 'Empty',
      sourceFieldValue: [],
      sourceWidgetRect: [20, 30, 100, 20],
      sourceChoiceOptions: [{ value: 'x', display: 'X' }],
      sourceChoiceDisplayText: '',
      sourceChoiceCombo: true,
    },
  }),
]), { ...options(), textFields: true })
assert.equal(emptyChoiceResult.choiceFields, 1)
const emptyChoice = (await loadPdf(emptyChoiceResult.blob)).getForm()
  .getDropdown('Empty')
assert.deepEqual(emptyChoice.getSelected(), [])

// Without the opt-in, imported choices stay ordinary selectable text.
const staticChoiceResult = await documentToVectorPdf(
  makeDoc([importedDropdownLayer]), options())
assert.equal(staticChoiceResult.choiceFields, 0)
assert.equal(staticChoiceResult.textLayers, 1)
assert.equal((await loadPdf(staticChoiceResult.blob)).catalog.get(PDFName.of('AcroForm')),
  undefined, 'static choice placeholders do not create an AcroForm')

// Translucent choice layers cannot keep a fillable field's solid appearance.
const ineligibleChoiceResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'Faded choice',
    opacity: 60,
    text: makeText({ content: 'Pro' }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formChoice',
      sourceFieldName: 'Faded',
      sourceFieldValue: ['pro'],
      sourceChoiceOptions: [{ value: 'pro', display: 'Pro' }],
      sourceChoiceDisplayText: 'Pro',
      sourceChoiceCombo: true,
    },
  }),
]), { ...options(), textFields: true })
assert.equal(ineligibleChoiceResult.choiceFields, 0)
assert.equal(ineligibleChoiceResult.textLayers, 1)
assert.equal((await loadPdf(ineligibleChoiceResult.blob)).catalog.get(PDFName.of('AcroForm')),
  undefined, 'ineligible choice layers stay static text')

// Recovery metadata feeds the export writer directly, without key drift.
const recoveredChoice = pdfEditableChoiceWidgets([{
  subtype: 'Widget', fieldType: 'Ch', fieldName: 'Country', combo: true,
  fieldValue: ['ca'], id: 'country',
  options: [
    { exportValue: 'us', displayValue: 'United States' },
    { exportValue: 'ca', displayValue: 'Canada' },
  ],
  rect: [20, 30, 120, 50],
}], [1, 0, 0, -1, 0, 100], 200, 100, 1)[0]
const recoveredChoiceResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text', name: recoveredChoice.name, text: makeText(recoveredChoice.text ?? {}),
    pdfSource: recoveredChoice.metadata,
  }),
]), { ...options(), textFields: true })
assert.equal(recoveredChoiceResult.choiceFields, 1)
const recoveredChoiceField = (await loadPdf(recoveredChoiceResult.blob)).getForm()
  .getDropdown('Country')
assert.deepEqual(recoveredChoiceField.getSelected(), ['ca'])
assert.deepEqual(recoveredChoiceField.getOptions(), ['United States', 'Canada'])

// Recovered external links become clickable URI annotations without adding paint.
const recoveredLink = pdfEditableLinkAnnotations([{
  subtype: 'Link', url: 'https://example.com/docs', id: 'docs',
  rect: [20, 30, 120, 50],
}], [1, 0, 0, -1, 0, 100], 200, 100, 1)[0]
const linkResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape', name: recoveredLink.name, shape: makeShape(recoveredLink.shape ?? {}),
    visible: true, pdfSource: recoveredLink.metadata,
  }),
]), options())
assert.equal(linkResult.flattened, false)
assert.equal(linkResult.linkAnnotations, 1)
assert.equal(linkResult.rasterLayers, 0)
assert.equal(linkResult.vectorLayers, 0)
const linkDoc = await loadPdf(linkResult.blob)
const linkAnnots = linkDoc.getPage(0).node.Annots()
assert.ok(linkAnnots && linkAnnots.size() === 1, 'link annotation is attached to the page')
const linkAnnot = linkDoc.context.lookup(linkAnnots.get(0), PDFDict)
assert.ok(linkAnnot, 'link annotation dictionary is present')
assert.equal(linkAnnot.get(PDFName.of('Subtype'))?.toString(), '/Link')
assert.equal(linkAnnot.get(PDFName.of('F'))?.toString(), '4',
  'link annotations are printable')
const linkAction = linkAnnot.lookup(PDFName.of('A'), PDFDict)
assert.ok(linkAction, 'link action dictionary is present')
assert.equal(linkAction.get(PDFName.of('S'))?.toString(), '/URI')
assert.equal(linkAction.get(PDFName.of('URI'))?.toString(), '(https://example.com/docs)')
const linkPdfRect = linkAnnot.lookup(PDFName.of('Rect'), PDFArray)
assert.ok(linkPdfRect, 'link rectangle is present')
const linkRectValues = linkPdfRect.asArray().map(value => Number(value.toString()))
assert.deepEqual(linkRectValues.map(value => Math.round(value * 100) / 100),
  [14.4, 21.6, 86.4, 36], 'link rectangle matches the source placeholder')
const linkAnnotations = await pdfjsAnnotations(linkResult.blob)
assert.equal(linkAnnotations.length, 1)
assert.equal(linkAnnotations[0].subtype, 'Link')
assert.equal(linkAnnotations[0].url, 'https://example.com/docs')
assert.deepEqual(linkAnnotations[0].rect?.map(value => Math.round(value * 100) / 100),
  [14.4, 21.6, 86.4, 36])

// Same-page internal links become GoTo destinations on the exported page.
const recoveredInternalLink = pdfEditableLinkAnnotations([{
  subtype: 'Link', id: 'internal',
  dest: [{ num: 7, gen: 0 }, { name: 'XYZ' }, 30, 60, 1.25],
  rect: [20, 30, 120, 50],
}], [1, 0, 0, -1, 0, 100], 200, 100, 1, {
  pageRef: { num: 7, gen: 0 }, pageIndex: 0,
  pageScale: 2, pageOriginX: 10, pageOriginY: 20, pageRotation: 0,
})[0]
const internalResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape', name: recoveredInternalLink.name,
    shape: makeShape(recoveredInternalLink.shape ?? {}),
    visible: true, pdfSource: recoveredInternalLink.metadata,
  }),
]), options())
assert.equal(internalResult.flattened, false)
assert.equal(internalResult.linkAnnotations, 1)
const internalDoc = await loadPdf(internalResult.blob)
const internalPage = internalDoc.getPage(0)
const internalAnnots = internalPage.node.Annots()
assert.ok(internalAnnots && internalAnnots.size() === 1,
  'internal link annotation is attached to the page')
const internalAnnot = internalDoc.context.lookup(internalAnnots.get(0), PDFDict)
assert.ok(internalAnnot, 'internal link annotation dictionary is present')
assert.equal(internalAnnot.get(PDFName.of('A')), undefined,
  'internal links use Dest instead of a URI action')
const internalDest = internalAnnot.lookup(PDFName.of('Dest'), PDFArray)
assert.ok(internalDest, 'internal link destination array is present')
const internalDestValues = internalDest.asArray()
assert.ok(internalDestValues[0] instanceof PDFRef,
  'destination targets a page reference')
assert.equal(internalDestValues[0].toString(), internalPage.ref.toString(),
  'destination targets the exported page')
assert.equal(internalDestValues[1].toString(), '/XYZ')
assert.deepEqual(internalDestValues.slice(2).map(value =>
  Math.round(Number(value.toString()) * 100) / 100), [28.8, 57.6, 1.25],
  'destination coordinates scale relative to the source view box')
const internalAnnotations = await pdfjsAnnotations(internalResult.blob)
assert.equal(internalAnnotations.length, 1)
assert.deepEqual((internalAnnotations[0].dest as Array<{ name?: string } | number>)
  .map(value => typeof value === 'number' ? Math.round(value * 100) / 100 : value),
[{ num: internalPage.ref.objectNumber, gen: internalPage.ref.generationNumber },
  { name: 'XYZ' }, 28.8, 57.6, 1.25])

// Rectangle destinations keep all four view coordinates, rebased on the origin.
const recoveredRectLink = pdfEditableLinkAnnotations([{
  subtype: 'Link', id: 'internal-rect',
  dest: [{ num: 8, gen: 0 }, { name: 'FitR' }, 10, 20, 110, 120],
  rect: [20, 30, 120, 50],
}], [1, 0, 0, -1, 0, 100], 200, 100, 1, {
  pageRef: { num: 8, gen: 0 }, pageIndex: 0,
  pageScale: 2, pageOriginX: 10, pageOriginY: 20, pageRotation: 0,
})[0]
const rectResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape', name: recoveredRectLink.name,
    shape: makeShape(recoveredRectLink.shape ?? {}),
    visible: true, pdfSource: recoveredRectLink.metadata,
  }),
]), options())
assert.equal(rectResult.linkAnnotations, 1)
const rectDoc = await loadPdf(rectResult.blob)
const rectAnnots = rectDoc.getPage(0).node.Annots()
assert.ok(rectAnnots && rectAnnots.size() === 1)
const rectAnnot = rectDoc.context.lookup(rectAnnots.get(0), PDFDict)
const rectDest = rectAnnot?.lookup(PDFName.of('Dest'), PDFArray)
assert.ok(rectDest, 'rectangle destination array is present')
const rectDestValues = rectDest.asArray()
assert.equal(rectDestValues[1].toString(), '/FitR')
assert.deepEqual(rectDestValues.slice(2).map(value =>
  Math.round(Number(value.toString()) * 100) / 100), [0, 0, 144, 144],
  'rectangle destination is rebased and scaled')

// Hidden links are omitted; unsafe schemes are never re-emitted.
const hiddenLinkResult = await documentToVectorPdf(makeDoc([
  shapeLayer,
  makeLayer({
    kind: 'shape', name: 'Hidden link', visible: false,
    shape: makeShape(recoveredLink.shape ?? {}), pdfSource: recoveredLink.metadata,
  }),
  makeLayer({
    kind: 'shape', name: 'Unsafe link',
    shape: makeShape(recoveredLink.shape ?? {}),
    pdfSource: { ...recoveredLink.metadata, sourceUrl: 'javascript:alert(1)' },
  }),
]), options())
assert.equal(hiddenLinkResult.linkAnnotations, 0)
const hiddenLinkAnnots = (await loadPdf(hiddenLinkResult.blob)).getPage(0).node.Annots()
assert.ok(!hiddenLinkAnnots || hiddenLinkAnnots.size() === 0,
  'hidden and unsafe links do not create annotations')

// A link that points at another imported page keeps working: the destination
// names the page of the export and uses the scale of the target page.
const crossPageLink = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Link: XYZ destination',
  shape: makeShape({ shape: 'rect', x: 20, y: 30, w: 100, h: 20 }),
  visible: true,
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'link',
    sourceObjectKey: 'pdf:p1:link:0',
    sourceWidgetRect: [20, 30, 100, 20],
    sourceDest: { type: 'XYZ', args: [30, 60, null], targetPage: 2 },
    sourcePageScale: 2,
    sourcePageOriginX: 10,
    sourcePageOriginY: 20,
  },
})
const crossPageResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
  }),
  crossPageLink,
  makeLayer({
    kind: 'raster', name: 'PDF Page 2 · Visual reference', visible: false,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, defaultHidden: true,
    },
  }),
]), options())
assert.equal(crossPageResult.linkAnnotations, 1, 'the cross-page link is written')
const crossPageDoc = await loadPdf(crossPageResult.blob)
assert.equal(crossPageDoc.getPageCount(), 2, 'the export keeps both imported pages')
const crossPageAnnots = crossPageDoc.getPage(0).node.Annots()
assert.ok(crossPageAnnots && crossPageAnnots.size() === 1,
  'the cross-page link is attached to the first page')
const crossPageAnnot = crossPageDoc.context.lookup(crossPageAnnots.get(0), PDFDict)
const crossPageDest = crossPageAnnot?.lookup(PDFName.of('Dest'), PDFArray)
assert.ok(crossPageDest, 'the cross-page link has a destination array')
const crossPageValues = crossPageDest.asArray()
assert.ok(crossPageValues[0] instanceof PDFRef, 'the destination names a page reference')
assert.equal(crossPageValues[0].toString(), crossPageDoc.getPage(1).ref.toString(),
  'the destination points at the second exported page')
assert.equal(crossPageValues[1].toString(), '/XYZ')
assert.deepEqual(crossPageValues.slice(2).map(value =>
  value.toString() === 'null' ? null : Math.round(Number(value.toString()) * 100) / 100),
[28.8, 57.6, null],
  'the destination coordinates scale with the target page')
const crossPageAnnotations = await pdfjsAnnotations(crossPageResult.blob)
assert.equal(crossPageAnnotations.length, 1)
assert.ok(Array.isArray(crossPageAnnotations[0].dest),
  'the reader resolves the cross-page destination')

// A link whose target page is not part of the export is left out.
const missingTargetResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
  }),
  makeLayer({
    ...crossPageLink,
    pdfSource: { ...crossPageLink.pdfSource, sourceDest: {
      type: 'XYZ', args: [30, 60, null], targetPage: 9,
    } },
  }),
]), options())
assert.equal(missingTargetResult.linkAnnotations, 0,
  'a link to a page that is not exported is left out')

// Recovered stamps are written back as Stamp annotations with an appearance.
const importedStampLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Stamp: APPROVED',
  shape: makeShape({
    shape: 'rect', x: 20, y: 30, w: 100, h: 40,
    fill: '#008000', fillOpacity: 12, stroke: '#008000', strokeWidth: 2, dash: 'dashed',
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'annotationStamp',
    sourceWidgetRect: [20, 30, 100, 40],
    sourceColor: '#008000',
    sourceOpacity: 1,
    sourceContents: 'APPROVED',
    sourceTitle: 'Reviewer',
    sourceStampName: 'Approved',
    sourceModificationDate: 'D:20260101120000Z',
    sourceCreationDate: 'D:20251231120000Z',
  },
})
const stampResult = await documentToVectorPdf(makeDoc([importedStampLayer]), options())
assert.equal(stampResult.stampAnnotations, 1)
assert.equal(stampResult.vectorLayers, 0)
const stampDoc = await loadPdf(stampResult.blob)
const stampAnnots = stampDoc.getPage(0).node.Annots()
assert.ok(stampAnnots && stampAnnots.size() === 1, 'stamp annotation is attached to the page')
const stampAnnot = stampDoc.context.lookup(stampAnnots.get(0), PDFDict)
assert.ok(stampAnnot, 'stamp annotation dictionary is present')
assert.equal(stampAnnot.get(PDFName.of('Subtype'))?.toString(), '/Stamp')
assert.equal(stampAnnot.get(PDFName.of('F'))?.toString(), '4', 'stamp annotations are printable')
assert.equal(stampAnnot.get(PDFName.of('Name'))?.toString(), '/Approved')
assert.equal(stampAnnot.lookup(PDFName.of('Contents'), PDFHexString)?.decodeText(), 'APPROVED')
assert.equal(stampAnnot.lookup(PDFName.of('T'), PDFHexString)?.decodeText(), 'Reviewer')
assert.equal(stampAnnot.get(PDFName.of('M'))?.toString(), '(D:20260101120000Z)')
assert.equal(stampAnnot.get(PDFName.of('CreationDate'))?.toString(), '(D:20251231120000Z)')
const stampAppearance = stampAnnot.lookup(PDFName.of('AP'), PDFDict)
assert.ok(stampAppearance?.get(PDFName.of('N')), 'stamp has a generated normal appearance')
assert.ok(stampAnnot.get(PDFName.of('OC')), 'stamp visibility follows the layer group')
const stampRect = stampAnnot.lookup(PDFName.of('Rect'), PDFArray)!.asArray()
  .map(value => Math.round(Number(value.toString()) * 100) / 100)
assert.deepEqual(stampRect, [14.4, 21.6, 86.4, 50.4])
const stampAnnotations = await pdfjsAnnotations(stampResult.blob)
assert.equal(stampAnnotations.length, 1)
assert.equal(stampAnnotations[0].subtype, 'Stamp')
assert.equal(stampAnnotations[0].contentsObj?.str, 'APPROVED',
  'readers can still read the stamp comment')
assert.deepEqual(stampAnnotations[0].rect?.map(value => Math.round(value * 100) / 100),
  [14.4, 21.6, 86.4, 50.4])

// A hidden stamp layer is not re-emitted; its pixels stay in the reference.
const hiddenStampResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
  }),
  { ...importedStampLayer, visible: false },
]), options())
assert.equal(hiddenStampResult.stampAnnotations, 0)

// Layer opacity and creation dates carry over to the stamp annotation.
const translucentStampResult = await documentToVectorPdf(
  makeDoc([{ ...importedStampLayer, opacity: 50 }]), options())
assert.equal(translucentStampResult.stampAnnotations, 1)
const translucentStampDoc = await loadPdf(translucentStampResult.blob)
const translucentStampAnnot = translucentStampDoc.context.lookup(
  translucentStampDoc.getPage(0).node.Annots()!.get(0), PDFDict)
assert.equal(Number(translucentStampAnnot?.lookup(PDFName.of('CA'))?.toString()), 0.5,
  'stamp opacity follows the layer opacity')

// The original appearance of an annotation is copied from the source PDF, so
// a custom stamp keeps its own artwork instead of a generated badge.
const appearanceSource = await PDFDocument.create()
const appearancePage = appearanceSource.addPage([240, 120])
const sourceAppearance = appearanceSource.context.stream(
  '0 1 0 rg 0 0 100 40 re f',
  { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40], Resources: {} },
)
appearancePage.node.addAnnot(appearanceSource.context.register(appearanceSource.context.obj({
  Type: 'Annot', Subtype: 'Stamp', Rect: [20, 60, 120, 100], F: 4,
  Contents: PDFHexString.fromText('APPROVED'),
  AP: { N: appearanceSource.context.register(sourceAppearance) },
})))
const appearanceBytes = await appearanceSource.save()
const appearanceResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Stamp: APPROVED',
    shape: makeShape({ shape: 'rect', x: 20, y: 20, w: 100, h: 40 }),
    visible: true,
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1,
      editableObject: 'annotationStamp',
      sourceAnnotationSubtype: 'Stamp',
      sourceWidgetRect: [20, 20, 100, 40],
      sourcePdfRect: [20, 60, 120, 100],
      sourceColor: '#00ff00',
      sourceContents: 'APPROVED',
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(appearanceBytes),
    fileName: 'appearance.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(appearanceResult.stampAnnotations, 1)
const appearanceDoc = await loadPdf(appearanceResult.blob)
const appearanceAnnot = appearanceDoc.context.lookup(
  appearanceDoc.getPage(0).node.Annots()!.get(0), PDFDict)
const appearanceNormal = appearanceAnnot?.lookup(PDFName.of('AP'), PDFDict)
  ?.lookup(PDFName.of('N'))
assert.ok(appearanceNormal, 'the copied stamp has a normal appearance')
const appearanceStream = appearanceDoc.context.lookup(appearanceNormal)
assert.ok(appearanceStream instanceof PDFRawStream, 'the appearance is a stream')
assert.ok(new TextDecoder('latin1').decode(
  decodePDFRawStream(appearanceStream).decode()).includes('0 1 0 rg'),
  'the original stamp appearance is copied into the export')

// The bookmarks of an imported PDF are written back with their destinations.
const outlineResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape', name: 'Page 1 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1 },
  }),
  makeLayer({
    kind: 'shape', name: 'Page 2 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 2 },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(appearanceBytes),
    fileName: 'outline.pdf',
    pageCount: 2,
    importedPages: [0, 1],
    outline: [
      {
        title: 'Cover',
        color: [0.2, 0.4, 0.8],
        bold: true,
        italic: true,
        dest: {
          type: 'XYZ', args: [10, 20, null], scale: 2, originX: 0, originY: 0,
          targetPage: 1,
        },
        items: [],
      },
      {
        title: 'Chapter',
        closed: true,
        items: [
          {
            title: 'Section',
            dest: {
              type: 'XYZ', args: [30, 40, null], scale: 2, originX: 0, originY: 0,
              targetPage: 2,
            },
            items: [],
          },
        ],
      },
      { title: 'Website', url: 'https://example.com/', items: [] },
    ],
  },
}), options())
const outlineDoc = await loadPdf(outlineResult.blob)
const outlineRoot = outlineDoc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)
assert.ok(outlineRoot, 'the catalog carries the bookmark tree')
const outlineItems: PDFDict[] = []
let outlineCursor = outlineRoot.get(PDFName.of('First'))
for (let guard = 0; outlineCursor && guard < 32; guard++) {
  const item = outlineDoc.context.lookupMaybe(outlineCursor, PDFDict)
  if (!item) break
  outlineItems.push(item)
  outlineCursor = item.get(PDFName.of('Next'))
}
assert.equal(outlineItems.length, 3, 'every bookmark is written back')
const outlineTitle = (item: PDFDict): string => {
  const title = item.get(PDFName.of('Title'))
  return title instanceof PDFHexString || title instanceof PDFString
    ? title.decodeText() : ''
}
assert.equal(outlineTitle(outlineItems[0]), 'Cover')
assert.equal(outlineTitle(outlineItems[1]), 'Chapter')
assert.equal(outlineTitle(outlineItems[2]), 'Website')
const outlineColor = outlineItems[0].lookupMaybe(PDFName.of('C'), PDFArray)
assert.ok(outlineColor, 'a bookmark keeps the colour of its title')
assert.equal(Number(outlineColor.get(0).toString()), 0.2)
assert.equal(Number(outlineColor.get(1).toString()), 0.4)
assert.equal(Number(outlineColor.get(2).toString()), 0.8)
assert.equal(Number(outlineItems[0].lookup(PDFName.of('F'))?.toString()), 3,
  'a bookmark keeps the bold and italic style of its title')
const coverDest = outlineItems[0].lookupMaybe(PDFName.of('Dest'), PDFArray)
assert.ok(coverDest, 'a bookmark keeps its destination')
assert.equal(coverDest.get(0).toString(), outlineDoc.getPage(0).ref.toString(),
  'the destination points at the exported page')
assert.equal(coverDest.get(1).toString(), '/XYZ')
assert.ok(Math.abs(Number(coverDest.get(2).toString()) - 14.4) < 0.01,
  'the destination coordinates are scaled into the exported page')
assert.ok(Math.abs(Number(coverDest.get(3).toString()) - 28.8) < 0.01,
  'the destination height is scaled into the exported page')
const chapterChild = outlineItems[1].lookupMaybe(PDFName.of('First'), PDFDict)
assert.ok(chapterChild, 'a nested bookmark is written back')
assert.equal(outlineTitle(chapterChild), 'Section')
const childDest = chapterChild.lookupMaybe(PDFName.of('Dest'), PDFArray)
assert.ok(childDest, 'a nested bookmark keeps its destination')
assert.equal(childDest.get(0).toString(), outlineDoc.getPage(1).ref.toString(),
  'a nested destination points at the second exported page')
assert.ok(Number(outlineItems[1].lookup(PDFName.of('Count'))?.toString()) < 0,
  'a closed bookmark keeps its closed state')
const websiteAction = outlineItems[2].lookupMaybe(PDFName.of('A'), PDFDict)
assert.equal(websiteAction?.get(PDFName.of('S'))?.toString(), '/URI',
  'a bookmark with a web address keeps its action')
assert.equal(websiteAction?.get(PDFName.of('URI'))?.toString(), '(https://example.com/)',
  'the web address of a bookmark is kept')

// The files of an imported PDF are copied into the export, and a paperclip
// annotation is written back with its file.
const attachmentSource = await PDFDocument.create()
const attachmentPage = attachmentSource.addPage([240, 120])
const attachmentBytes = Uint8Array.from(Buffer.from('hello attachment', 'utf8'))
const attachmentStream = attachmentSource.context.stream(attachmentBytes, {
  Type: 'EmbeddedFile', Subtype: 'text#2Fplain', Params: { Size: attachmentBytes.length },
})
const attachmentFileRef = attachmentSource.context.register(attachmentStream)
const attachmentSpecRef = attachmentSource.context.register(attachmentSource.context.obj({
  Type: 'Filespec', F: PDFString.of('notes.txt'), UF: PDFString.of('notes.txt'),
  Desc: PDFString.of('Some notes'),
  EF: { F: attachmentFileRef },
}))
attachmentSource.catalog.set(PDFName.of('Names'), attachmentSource.context.obj({
  EmbeddedFiles: attachmentSource.context.obj({
    Names: [PDFString.of('notes.txt'), attachmentSpecRef],
  }),
}))
attachmentPage.node.addAnnot(attachmentSource.context.register(attachmentSource.context.obj({
  Type: 'Annot', Subtype: 'FileAttachment', Rect: [20, 60, 60, 100], F: 4,
  Name: 'PushPin', FS: attachmentSpecRef,
})))
const attachmentSourceBytes = await attachmentSource.save()
const attachmentResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Attachment: notes.txt',
    shape: makeShape({ shape: 'rect', x: 20, y: 20, w: 40, h: 40 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1,
      editableObject: 'annotationFileAttachment',
      sourceAnnotationSubtype: 'FileAttachment',
      sourceWidgetRect: [20, 20, 40, 40],
      sourcePdfRect: [20, 60, 60, 100],
      sourceFileName: 'notes.txt',
      sourceFileDescription: 'Some notes',
      sourceIcon: 'PushPin',
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(attachmentSourceBytes),
    fileName: 'attachment.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(attachmentResult.attachmentAnnotations, 1,
  'the paperclip is written back as a FileAttachment annotation')
assert.equal(attachmentResult.attachments, 1,
  'the export reports the embedded files it copied')
const attachmentDoc = await loadPdf(attachmentResult.blob)
const attachmentAnnots = attachmentDoc.getPage(0).node.Annots()
assert.ok(attachmentAnnots, 'the exported page carries the annotation')
const attachmentAnnot = attachmentDoc.context.lookup(
  attachmentAnnots.get(0), PDFDict)
assert.equal(attachmentAnnot.get(PDFName.of('Subtype'))?.toString(), '/FileAttachment')
const exportedSpec = attachmentDoc.context.lookup(
  attachmentAnnot.get(PDFName.of('FS')), PDFDict)
assert.equal(exportedSpec.get(PDFName.of('F'))?.toString(), '(notes.txt)',
  'the file keeps its name')
const exportedFile = attachmentDoc.context.lookup(
  exportedSpec.lookup(PDFName.of('EF'), PDFDict).get(PDFName.of('F')))
assert.ok(exportedFile instanceof PDFRawStream, 'the file is copied as a stream')
assert.equal(new TextDecoder('latin1').decode(
  decodePDFRawStream(exportedFile).decode()), 'hello attachment',
  'the content of the file is copied into the export')
const exportedNames = attachmentDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
const exportedTree = exportedNames?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
const exportedList = exportedTree?.lookupMaybe(PDFName.of('Names'), PDFArray)
assert.equal(exportedList?.size(), 2, 'the embedded files are listed in the catalog')
assert.equal(exportedList?.get(0).toString(), '(notes.txt)',
  'the embedded file keeps its name in the attachment panel')

// The viewer settings and the page labels of the source document are copied.
const viewerSource = await PDFDocument.create()
viewerSource.addPage([240, 120])
viewerSource.addPage([240, 120])
viewerSource.addPage([240, 120])
viewerSource.catalog.set(PDFName.of('ViewerPreferences'), viewerSource.context.obj({
  HideToolbar: true, FitWindow: true,
}))
viewerSource.catalog.set(PDFName.of('Lang'), PDFString.of('en-US'))
viewerSource.catalog.set(PDFName.of('PageLayout'), PDFName.of('TwoColumnLeft'))
viewerSource.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
viewerSource.catalog.set(PDFName.of('PageLabels'), viewerSource.context.obj({
  Nums: [
    PDFNumber.of(0), viewerSource.context.obj({ S: PDFName.of('r'), St: 1 }),
    PDFNumber.of(2), viewerSource.context.obj({
      S: PDFName.of('D'), St: 1, P: PDFString.of('A-'),
    }),
  ],
}))
const viewerBytes = await viewerSource.save()
const viewerResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape', name: 'Page 1 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1 },
  }),
  makeLayer({
    kind: 'shape', name: 'Page 3 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 3 },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(viewerBytes),
    fileName: 'viewer.pdf',
    pageCount: 3,
    importedPages: [0, 2],
    outline: [{ title: 'Start', items: [] }],
  },
}), options())
assert.equal(viewerResult.bookmarks, 1, 'the export reports the bookmarks it wrote')
const viewerDoc = await loadPdf(viewerResult.blob)
assert.equal(viewerDoc.getPageCount(), 2, 'only the imported pages are exported')
assert.equal(viewerDoc.catalog.lookupMaybe(PDFName.of('ViewerPreferences'), PDFDict)
  ?.get(PDFName.of('HideToolbar'))?.toString(), 'true',
  'the viewer preferences of the source are copied')
assert.equal(viewerDoc.catalog.lookup(PDFName.of('Lang'), PDFString).decodeText(), 'en-US',
  'the language of the source is copied')
assert.equal(viewerDoc.catalog.lookup(PDFName.of('PageLayout'), PDFName).decodeText(),
  'TwoColumnLeft', 'the page layout of the source is copied')
assert.equal(viewerDoc.catalog.lookup(PDFName.of('PageMode'), PDFName).decodeText(),
  'UseOutlines', 'the page mode of the source is copied when the export has bookmarks')
const viewerLabels = viewerDoc.catalog.lookupMaybe(PDFName.of('PageLabels'), PDFDict)
  ?.lookupMaybe(PDFName.of('Nums'), PDFArray)
assert.equal(viewerLabels?.size(), 4, 'the page labels are written for the exported pages')
assert.equal(viewerLabels?.get(0).toString(), '0', 'the first exported page keeps its label')
assert.equal(viewerLabels?.get(2).toString(), '1', 'the second exported page keeps its label')
const firstLabel = viewerDoc.context.lookupMaybe(viewerLabels!.get(1), PDFDict)
assert.equal(firstLabel?.lookup(PDFName.of('S'), PDFName).decodeText(), 'r',
  'the first exported page keeps the roman label of the source')
const secondLabel = viewerDoc.context.lookupMaybe(viewerLabels!.get(3), PDFDict)
assert.equal(secondLabel?.lookup(PDFName.of('S'), PDFName).decodeText(), 'D',
  'the second exported page keeps the label of its source page')
assert.equal(secondLabel?.lookup(PDFName.of('P'), PDFString).decodeText(), 'A-',
  'the label keeps its prefix')

// The named destinations of an imported PDF are written back by their name.
const namedResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape', name: 'Page 1 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1 },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(viewerBytes),
    fileName: 'viewer.pdf',
    pageCount: 3,
    importedPages: [0],
    namedDestinations: [
      {
        name: 'chapter',
        dest: {
          type: 'XYZ', args: [10, 20, null], scale: 2, originX: 0, originY: 0,
          targetPage: 1,
        },
      },
      {
        name: 'missing',
        dest: {
          type: 'Fit', args: [], scale: 2, originX: 0, originY: 0, targetPage: 3,
        },
      },
    ],
  },
}), options())
const namedDoc = await loadPdf(namedResult.blob)
const namedTree = namedDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  ?.lookupMaybe(PDFName.of('Dests'), PDFDict)
const namedList = namedTree?.lookupMaybe(PDFName.of('Names'), PDFArray)
assert.equal(namedList?.size(), 2, 'a destination without a page in the export is dropped')
assert.equal(namedList?.get(0).toString(), '(chapter)',
  'the named destination keeps its name')
assert.equal(namedResult.namedDestinations, 1,
  'the export reports the named destinations it wrote')
const namedDest = namedList?.get(1)
assert.ok(namedDest instanceof PDFArray, 'the named destination points at a destination')
assert.equal(namedDest.get(0).toString(), namedDoc.getPage(0).ref.toString(),
  'the named destination points at the exported page')
assert.ok(Math.abs(Number(namedDest.get(2).toString()) - 14.4) < 0.01,
  'the named destination is scaled into the exported page')

// The open action of an imported PDF is kept, and the page it names is
// remapped to the page of the export.
const openSource = await PDFDocument.create()
const openPage = openSource.addPage([100, 50])
const openFont = await openSource.embedFont(StandardFonts.Helvetica)
openPage.drawText('Open action page', { x: 10, y: 30, size: 8, font: openFont })
openSource.catalog.set(PDFName.of('OpenAction'), openSource.context.obj([
  openPage.ref, PDFName.of('XYZ'), 10, 20, null,
]))
// The transition, the display duration and the thumbnail describe how the
// page is shown, so they are copied as well.
openPage.node.set(PDFName.of('Trans'), openSource.context.obj({ S: 'W', D: 1 }))
openPage.node.set(PDFName.of('Dur'), PDFNumber.of(3))
openPage.node.set(PDFName.of('Thumb'), openSource.context.register(
  openSource.context.stream(Uint8Array.of(255, 0, 0), {
    Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1,
    ColorSpace: 'DeviceRGB', BitsPerComponent: 8,
  })))
const openBytes = await openSource.save()
const openResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(openBytes),
    fileName: 'open.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), ppi: 72 })
assert.equal(openResult.openAction, true, 'the export reports the open action it kept')
assert.equal(openResult.pageTransitions, 2,
  'the export reports the transition and the duration it kept')
assert.equal(openResult.pageThumbnails, 1, 'the export reports the thumbnail it kept')
const openDoc = await loadPdf(openResult.blob)
const openAction = openDoc.catalog.lookupMaybe(PDFName.of('OpenAction'), PDFArray)
assert.ok(openAction, 'the export keeps the open action')
assert.equal(openAction.get(0).toString(), openDoc.getPage(0).ref.toString(),
  'the open action points at the exported page')
// The source page is half the size of the exported page, so its coordinates
// are doubled.
assert.ok(Math.abs(Number(openAction.get(2).toString()) - 20) < 0.01,
  'the open action is scaled into the exported page')
assert.ok(Math.abs(Number(openAction.get(3).toString()) - 40) < 0.01,
  'the height of the open action is scaled into the exported page')
const openWritten = openDoc.getPage(0)
assert.equal(openWritten.node.lookupMaybe(PDFName.of('Trans'), PDFDict)
  ?.lookup(PDFName.of('S'), PDFName).decodeText(), 'W',
  'the transition of the source page is copied')
assert.equal(openWritten.node.lookup(PDFName.of('Dur'), PDFNumber).asNumber(), 3,
  'the display duration of the source page is copied')
assert.ok(openWritten.node.lookupMaybe(PDFName.of('Thumb'), PDFStream),
  'the thumbnail of the source page is copied')

// An open action that would run a script is not carried over.
const scriptSource = await PDFDocument.create()
const scriptPage = scriptSource.addPage([100, 50])
scriptSource.catalog.set(PDFName.of('OpenAction'), scriptSource.context.obj({
  S: 'JavaScript', JS: PDFString.of('app.alert("hello")'),
}))
const scriptBytes = await scriptSource.save()
const scriptResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(100, 50),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(scriptBytes),
    fileName: 'script.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(scriptResult.openAction, false,
  'an open action that runs a script is not carried over')
const scriptDoc = await loadPdf(scriptResult.blob)
assert.equal(scriptDoc.catalog.get(PDFName.of('OpenAction')), undefined,
  'the export has no open action')

// The actions of the document itself and the scripts of its name tree run
// inside the reader, so they are only kept when the user asks for them.
const docScriptSource = await PDFDocument.create()
const docScriptPage = docScriptSource.addPage([100, 50])
const docScriptFont = await docScriptSource.embedFont(StandardFonts.Helvetica)
docScriptPage.drawText('Document with scripts', { x: 10, y: 30, size: 8, font: docScriptFont })
docScriptSource.catalog.set(PDFName.of('AA'), docScriptSource.context.obj({
  WC: { S: 'JavaScript', JS: 'app.alert("closing");' },
}))
docScriptSource.catalog.set(PDFName.of('Names'), docScriptSource.context.obj({
  JavaScript: {
    Names: [
      PDFString.of('Hello'),
      { S: 'JavaScript', JS: 'app.alert("hello");' },
    ],
  },
}))
const docScriptBytes = await docScriptSource.save()
const docScriptSourcePdfId = 'document-script-source'
const docScriptDoc = {
  pdfSource: {
    bytes: new Uint8Array(docScriptBytes),
    fileName: 'document-script.pdf',
    sourcePdfId: docScriptSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}
const docScriptLayer = makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})
assert.equal(await pdfRasterFingerprint(docScriptLayer.canvas!),
  docScriptLayer.pdfSource?.sourceRasterFingerprint,
  'the validator raster fingerprint matches the production fingerprint')
const docScriptRasterFingerprint = docScriptLayer.pdfSource?.sourceRasterFingerprint
assert.ok(typeof docScriptRasterFingerprint === 'string')
docScriptLayer.pdfSource = {
  ...docScriptLayer.pdfSource,
  sourcePdfId: docScriptSourcePdfId,
  sourcePageFingerprint: await pdfSourcePageFingerprint(
    docScriptSourcePdfId, 1, docScriptRasterFingerprint),
}
const quietResult = await documentToVectorPdf(makeDoc([docScriptLayer], docScriptDoc), options())
assert.equal(quietResult.documentActions, false,
  'the actions of the document are not kept without the script option')
assert.equal(quietResult.documentScripts, 0,
  'the scripts of the document are not kept without the script option')
const quietDoc = await loadPdf(quietResult.blob)
assert.equal(quietDoc.catalog.get(PDFName.of('AA')), undefined,
  'the export has no document actions')
assert.equal(quietDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  ?.lookupMaybe(PDFName.of('JavaScript'), PDFDict), undefined,
  'the export has no document scripts')
const scriptedResult = await documentToVectorPdf(makeDoc([docScriptLayer], docScriptDoc),
  { ...options(), formActions: true })
assert.equal(scriptedResult.documentActions, true,
  'the actions of the document are kept with the script option')
assert.equal(scriptedResult.documentScripts, 1,
  'the scripts of the document are kept with the script option')
const scriptedDoc = await loadPdf(scriptedResult.blob)
const documentActions = scriptedDoc.catalog.lookupMaybe(PDFName.of('AA'), PDFDict)
assert.ok(documentActions, 'the export keeps the actions of the document')
const scriptedClose = documentActions.lookupMaybe(PDFName.of('WC'), PDFDict)
assert.equal(scriptedClose?.get(PDFName.of('S'))?.toString(), '/JavaScript',
  'the action of the document keeps its kind')
assert.match(scriptedClose?.get(PDFName.of('JS'))?.toString() ?? '',
  /app\.alert/, 'the action of the document keeps its script')
const scriptedTree = scriptedDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  ?.lookupMaybe(PDFName.of('JavaScript'), PDFDict)
assert.ok(scriptedTree, 'the export keeps the scripts of the document')
const scriptedNames = scriptedTree.lookupMaybe(PDFName.of('Names'), PDFArray)
assert.equal(scriptedNames?.size() ?? 0, 2, 'the name tree holds the script')
assert.equal(scriptedNames?.get(0).toString(), '(Hello)',
  'the script keeps its name')
const scriptedEntry = scriptedDoc.context.lookup(scriptedNames!.get(1), PDFDict)
assert.equal(scriptedEntry?.get(PDFName.of('S'))?.toString(), '/JavaScript',
  'the script keeps its kind')

// A jump of a script of the document points at a page of the export.
const docJumpSource = await PDFDocument.create()
const docJumpFirst = docJumpSource.addPage([200, 100])
const docJumpSecond = docJumpSource.addPage([200, 100])
const docJumpFont = await docJumpSource.embedFont(StandardFonts.Helvetica)
docJumpFirst.drawText('First', { x: 10, y: 30, size: 8, font: docJumpFont })
docJumpSecond.drawText('Second', { x: 10, y: 30, size: 8, font: docJumpFont })
docJumpSource.catalog.set(PDFName.of('AA'), docJumpSource.context.obj({
  WC: {
    S: 'JavaScript',
    JS: 'app.alert("closing");',
    Next: { S: 'GoTo', D: [docJumpSecond.ref, 'Fit'] },
  },
}))
docJumpSource.catalog.set(PDFName.of('Names'), docJumpSource.context.obj({
  JavaScript: {
    Names: [
      PDFString.of('Hello'),
      {
        S: 'JavaScript',
        JS: 'app.alert("hello");',
        Next: { S: 'GoTo', D: [docJumpFirst.ref, 'Fit'] },
      },
    ],
  },
}))
const docJumpBytes = await docJumpSource.save()
const docJumpLayers = [1, 2].map(pageNumber => makeLayer({
  kind: 'raster',
  name: `PDF Page ${pageNumber} · Visual reference`,
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
}))
const docJumpResult = await documentToVectorPdf(makeDoc(docJumpLayers, {
  pdfSource: {
    bytes: new Uint8Array(docJumpBytes),
    fileName: 'document-jump.pdf',
    pageCount: 2,
    importedPages: [0, 1],
  },
}), { ...options(), formActions: true })
const docJumpDoc = await loadPdf(docJumpResult.blob)
assert.equal(docJumpDoc.getPageCount(), 2, 'the export has a page for every source page')
const docJumpPageObjects = [...docJumpDoc.context.enumerateIndirectObjects()]
  .filter(([, object]) => object instanceof PDFDict &&
    object.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText() === 'Page')
assert.equal(docJumpPageObjects.length, 2,
  'the pages of the source do not travel into the export')
const docJumpClose = docJumpDoc.catalog.lookupMaybe(PDFName.of('AA'), PDFDict)
  ?.lookupMaybe(PDFName.of('WC'), PDFDict)
const docJumpNext = docJumpClose?.lookupMaybe(PDFName.of('Next'), PDFDict)
const docJumpDestination = docJumpNext?.lookupMaybe(PDFName.of('D'), PDFArray)
assert.equal(docJumpDestination?.get(0).toString(), docJumpDoc.getPages()[1].ref.toString(),
  'the jump of the action points at the page of the export')
const docJumpScript = docJumpDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  ?.lookupMaybe(PDFName.of('JavaScript'), PDFDict)
  ?.lookupMaybe(PDFName.of('Names'), PDFArray)
const docJumpScriptAction = docJumpScript
  ? docJumpDoc.context.lookup(docJumpScript.get(1), PDFDict)
  : undefined
const docJumpScriptNext = docJumpScriptAction?.lookupMaybe(PDFName.of('Next'), PDFDict)
const docJumpScriptDestination = docJumpScriptNext?.lookupMaybe(PDFName.of('D'), PDFArray)
assert.equal(docJumpScriptDestination?.get(0).toString(), docJumpDoc.getPages()[0].ref.toString(),
  'the jump of the script points at the page of the export')

// The document information of an imported PDF survives the export.
const infoSource = await PDFDocument.create()
infoSource.addPage([240, 120])
infoSource.setTitle('Quarterly Report')
infoSource.setAuthor('Ada Lovelace')
infoSource.setSubject('Financial summary')
infoSource.setCreator('Acme Writer')
infoSource.setProducer('Acme Publisher')
infoSource.setCreationDate(new Date('2020-05-04T03:02:01Z'))
// pdf-lib joins the keywords with spaces, so the value is written directly.
;(infoSource as unknown as { getInfoDict(): PDFDict }).getInfoDict()
  .set(PDFName.of('Keywords'), PDFHexString.fromText('report, finance, 2026'))
const infoBytes = await infoSource.save()
const infoDoc = {
  pdfSource: {
    bytes: new Uint8Array(infoBytes),
    fileName: 'report.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}
const infoLayers = [
  makeLayer({
    kind: 'shape', name: 'Page 1 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1 },
  }),
]
const infoResult = await documentToVectorPdf(makeDoc(infoLayers, infoDoc), {
  ...options(), metadata: {},
})
const infoPdf = await loadPdf(infoResult.blob)
assert.equal(infoResult.documentInfo, true,
  'the export reports that it kept the document information')
assert.equal(infoPdf.getTitle(), 'Quarterly Report', 'the title of the source is kept')
assert.equal(infoPdf.getAuthor(), 'Ada Lovelace', 'the author of the source is kept')
assert.equal(infoPdf.getSubject(), 'Financial summary', 'the subject of the source is kept')
assert.equal(infoPdf.getKeywords(), 'report, finance, 2026', 'the keywords of the source are kept')
assert.equal(infoPdf.getCreator(), 'Acme Writer', 'the creator of the source is kept')
assert.notEqual(infoPdf.getProducer(), 'Acme Publisher',
  'the producer of the source is not copied into the export')
assert.equal(infoPdf.getProducer(), "Chay's Photo Studio",
  'the program that writes the export is its producer')
assert.equal(infoPdf.getCreationDate()?.toISOString(), '2020-05-04T03:02:01.000Z',
  'the creation date of the source is kept')

// The values of the export win over the document information of the source.
const infoOverride = await documentToVectorPdf(makeDoc(infoLayers, infoDoc), {
  ...options(), metadata: { title: 'Studio Title', author: 'Studio Author' },
})
const infoOverridePdf = await loadPdf(infoOverride.blob)
assert.equal(infoOverridePdf.getTitle(), 'Studio Title', 'the title of the export wins')
assert.equal(infoOverridePdf.getAuthor(), 'Studio Author', 'the author of the export wins')
assert.equal(infoOverridePdf.getSubject(), 'Financial summary',
  'a value the export does not set is kept from the source')

// A flattened export keeps the document information as well. The page image
// has a different opacity, so the export cannot use the original content of
// the page and falls back to the flattened writer.
const flatInfo = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'Page 1 image', canvas: fakeCanvas(200, 100), opacity: 60,
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
  }),
], infoDoc), { ...options(), metadata: {} })
const flatInfoPdf = await loadPdf(flatInfo.blob)
assert.equal(flatInfo.flattened, true, 'the fallback export is flattened')
assert.equal(flatInfoPdf.getTitle(), 'Quarterly Report',
  'the title of the source survives the fallback')

// An export without metadata does not carry the document information.
const noInfo = await documentToVectorPdf(makeDoc(infoLayers, infoDoc), {
  ...options(), metadata: undefined,
})
const noInfoPdf = await loadPdf(noInfo.blob)
assert.notEqual(noInfoPdf.getTitle(), 'Quarterly Report',
  'the document information is left out when the export asks for no metadata')

// The properties of the document are written as an XMP packet as well.
const xmpResult = await documentToVectorPdf(makeDoc([shapeLayer], {
  metadata: {
    fileName: 'report.pdf', mimeType: 'application/pdf', fileSize: 100, format: 'PDF',
    fields: [],
    editable: {
      title: 'File Info Title', author: 'File Info Author',
      keywords: ['alpha', 'beta'], copyright: 'Copyright the studio',
    },
  },
}), options())
const xmpDoc = await loadPdf(xmpResult.blob)
const xmpStream = xmpDoc.context.lookup(xmpDoc.catalog.lookup(PDFName.of('Metadata')))
assert.ok(xmpStream instanceof PDFRawStream, 'the export carries an XMP packet')
const xmpPacket = new TextDecoder().decode(decodePDFRawStream(xmpStream).decode())
assert.match(xmpPacket, /<x:xmpmeta/, 'the packet is an XMP document')
assert.match(xmpPacket, /Vector Page/,
  'the packet carries the title of the export')
assert.match(xmpPacket, /Studio/,
  'the packet carries the author of the export')
assert.match(xmpPacket, /Copyright the studio/,
  'the packet carries the properties of the File Info')
assert.equal(xmpDoc.getTitle(), 'Vector Page',
  'the information dictionary and the packet agree on the title')

// Recovered notes are written back as Text annotations with a generated icon.
const importedNoteLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Note: Check the crop',
  shape: makeShape({
    shape: 'rect', x: 20, y: 20, w: 32, h: 32,
    fill: '#ffff00', fillOpacity: 100, stroke: '#000000', strokeWidth: 1,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'annotationNote',
    sourceWidgetRect: [20, 20, 32, 32],
    sourceColor: '#ffff00',
    sourceContents: 'Check the crop',
    sourceTitle: 'Reviewer',
    sourceIcon: 'Comment',
    sourceModificationDate: 'D:20260201120000Z',
    sourceCreationDate: 'D:20260131120000Z',
  },
})
const noteResult = await documentToVectorPdf(makeDoc([importedNoteLayer]), options())
assert.equal(noteResult.noteAnnotations, 1)
assert.equal(noteResult.vectorLayers, 0)
const noteDoc = await loadPdf(noteResult.blob)
const noteAnnots = noteDoc.getPage(0).node.Annots()
assert.ok(noteAnnots && noteAnnots.size() === 1, 'note annotation is attached to the page')
const noteAnnot = noteDoc.context.lookup(noteAnnots.get(0), PDFDict)
assert.ok(noteAnnot, 'note annotation dictionary is present')
assert.equal(noteAnnot.get(PDFName.of('Subtype'))?.toString(), '/Text')
assert.equal(noteAnnot.get(PDFName.of('Name'))?.toString(), '/Comment')
assert.equal(noteAnnot.get(PDFName.of('F'))?.toString(), '4', 'notes are printable')
assert.equal(noteAnnot.lookup(PDFName.of('Contents'), PDFHexString)?.decodeText(), 'Check the crop')
assert.equal(noteAnnot.lookup(PDFName.of('T'), PDFHexString)?.decodeText(), 'Reviewer')
assert.equal(noteAnnot.get(PDFName.of('M'))?.toString(), '(D:20260201120000Z)')
assert.equal(noteAnnot.get(PDFName.of('CreationDate'))?.toString(), '(D:20260131120000Z)')
assert.ok(noteAnnot.lookup(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N')),
  'note has a generated icon appearance')
assert.ok(noteAnnot.get(PDFName.of('OC')), 'note visibility follows the layer group')
const noteRect = noteAnnot.lookup(PDFName.of('Rect'), PDFArray)!.asArray()
  .map(value => Math.round(Number(value.toString()) * 100) / 100)
assert.deepEqual(noteRect, [14.4, 34.56, 37.44, 57.6])
const noteAnnotations = await pdfjsAnnotations(noteResult.blob)
assert.equal(noteAnnotations.length, 1)
assert.equal(noteAnnotations[0].subtype, 'Text')
assert.equal(noteAnnotations[0].contentsObj?.str, 'Check the crop',
  'readers can still read the note comment')

// Recovered free text is written back as a FreeText annotation.
const importedFreeTextLayer = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Free text: Approved',
  text: makeText({ content: 'Approved', x: 22, y: 24, fontSize: 12, color: '#112233' }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'annotationFreeText',
    sourceWidgetRect: [20, 20, 100, 24],
    sourceColor: '#112233',
    sourceFontSize: 12,
    sourceContents: 'Approved',
  },
})
const freeTextResult = await documentToVectorPdf(makeDoc([importedFreeTextLayer]), options())
assert.equal(freeTextResult.freeTextAnnotations, 1,
  'a recovered free-text annotation is written as an annotation')
assert.equal(freeTextResult.textLayers, 0,
  'the free text is not written twice as page text')
const freeTextDoc = await loadPdf(freeTextResult.blob)
const freeTextAnnots = freeTextDoc.getPage(0).node.Annots()
assert.ok(freeTextAnnots && freeTextAnnots.size() === 1,
  'free-text annotation is attached to the page')
const freeTextAnnot = freeTextDoc.context.lookup(freeTextAnnots.get(0), PDFDict)
assert.equal(freeTextAnnot?.get(PDFName.of('Subtype'))?.toString(), '/FreeText')
assert.equal(freeTextAnnot?.lookup(PDFName.of('Contents'), PDFHexString)?.decodeText(), 'Approved')
assert.ok(freeTextAnnot?.lookup(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N')),
  'free text has a generated text appearance')
assert.ok(freeTextAnnot?.get(PDFName.of('OC')), 'free-text visibility follows the layer group')
const freeTextReaders = await pdfjsAnnotations(freeTextResult.blob)
assert.equal(freeTextReaders.length, 1)
assert.equal(freeTextReaders[0].subtype, 'FreeText')
assert.equal(freeTextReaders[0].contentsObj?.str, 'Approved',
  'readers can still read the free-text comment')
const freeTextAppearanceRef = freeTextAnnot?.lookup(PDFName.of('AP'), PDFDict)
  ?.lookup(PDFName.of('N'))
const freeTextAppearance = freeTextAppearanceRef
  ? freeTextDoc.context.lookup(freeTextAppearanceRef) : null
assert.ok(freeTextAppearance instanceof PDFRawStream,
  'the free-text appearance is a stream')
assert.match(
  new TextDecoder('latin1').decode(
    decodePDFRawStream(freeTextAppearance as PDFRawStream).decode()),
  /Tj/, 'the free-text appearance draws the text')

// A free text the user did not change keeps the appearance of the source, so
// the exact face and the exact place of its words survive. A free text the user
// wrote is drawn by the export instead.
const keptFreeTextSource = await PDFDocument.create()
const keptFreeTextPage = keptFreeTextSource.addPage([200, 100])
const keptFreeTextAppearance = keptFreeTextSource.context.register(
  keptFreeTextSource.context.stream(
    '0 0 1 rg 0 0 100 20 re f',
    { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 20], Resources: {} }))
keptFreeTextPage.node.addAnnot(keptFreeTextSource.context.register(
  keptFreeTextSource.context.obj({
    Type: 'Annot', Subtype: 'FreeText', Rect: [60, 40, 160, 60],
    Contents: PDFHexString.fromText('Approved'),
    T: PDFHexString.fromText('Reviewer'),
    C: [0, 0, 1], Q: 2,
    DA: PDFString.of('/Helv 12 Tf 0 g'),
    AP: { N: keptFreeTextAppearance },
  })))
const keptFreeTextBytes = await keptFreeTextSource.save()
const keptFreeTextLayer = (content: string): Layer => {
  const layer = makeLayer({
    kind: 'text',
    name: 'PDF P1 · Free text: Approved',
    text: makeText({ content, x: 62, y: 42, fontSize: 12, color: '#0000ff' }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationFreeText',
      sourceAnnotationSubtype: 'FreeText',
      sourceWidgetRect: [60, 40, 100, 20],
      sourcePdfRect: [60, 40, 160, 60],
      sourceColor: '#0000ff', sourceFontSize: 12,
      sourceContents: 'Approved', sourceTitle: 'Reviewer',
      sourceTextX: 62, sourceTextY: 42,
      defaultHidden: true,
    },
  })
  const imported = {
    ...layer,
    text: makeText({ content: 'Approved', x: 62, y: 42, fontSize: 12, color: '#0000ff' }),
  }
  return { ...layer, pdfSource: { ...layer.pdfSource, sourceShapeKey: pdfLayerKey(imported) } }
}
const keptFreeTextDocument = {
  pdfSource: {
    bytes: new Uint8Array(keptFreeTextBytes), fileName: 'freetext.pdf',
    pageCount: 1, importedPages: [0],
  },
}
const keptFreeTextResult = await documentToVectorPdf(makeDoc(
  [keptFreeTextLayer('Approved')], keptFreeTextDocument), options())
assert.equal(keptFreeTextResult.freeTextAnnotations, 1,
  'the free text is written as an annotation')
const keptFreeTextDoc = await loadPdf(keptFreeTextResult.blob)
const keptFreeTextAnnot = keptFreeTextDoc.context.lookup(
  keptFreeTextDoc.getPage(0).node.Annots()!.get(0), PDFDict)!
const keptFreeTextStream = keptFreeTextDoc.context.lookup(
  keptFreeTextAnnot.lookup(PDFName.of('AP'), PDFDict)!.lookup(PDFName.of('N')))
assert.ok(keptFreeTextStream instanceof PDFRawStream, 'the appearance is a stream')
assert.match(new TextDecoder('latin1').decode(
  decodePDFRawStream(keptFreeTextStream).decode()), /0 0 1 rg/,
  'the unchanged free text keeps the appearance of the source')
assert.equal(keptFreeTextAnnot.lookup(PDFName.of('Q'), PDFNumber)?.asNumber(), 2,
  'the justification of the source survives the export')
assert.equal(keptFreeTextAnnot.lookup(PDFName.of('T'), PDFHexString)?.decodeText(), 'Reviewer',
  'the author of the free text survives the export')
// A free text the user wrote is drawn by the export instead.
const changedFreeTextResult = await documentToVectorPdf(makeDoc(
  [keptFreeTextLayer('Rejected')], keptFreeTextDocument), options())
const changedFreeTextDoc = await loadPdf(changedFreeTextResult.blob)
const changedFreeTextAnnot = changedFreeTextDoc.context.lookup(
  changedFreeTextDoc.getPage(0).node.Annots()!.get(0), PDFDict)!
const changedFreeTextStream = changedFreeTextDoc.context.lookup(
  changedFreeTextAnnot.lookup(PDFName.of('AP'), PDFDict)!.lookup(PDFName.of('N')))
assert.ok(changedFreeTextStream instanceof PDFRawStream, 'the appearance is a stream')
assert.match(new TextDecoder('latin1').decode(
  decodePDFRawStream(changedFreeTextStream).decode()), /Tj/,
  'the changed free text is drawn by the export')

// Recovered ink and geometric annotations are written back as real PDF
// annotations instead of plain page graphics.
const inkAnchors = [
  { x: 10, y: 10, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
  { x: 50, y: 10, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
  { x: 50, y: 30, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
]
const importedInkLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Ink 1: Signed',
  shape: makeShape({
    shape: 'path', x: 10, y: 10, w: 40, h: 20,
    fill: null, fillOpacity: 0,
    stroke: '#cc0000', strokeWidth: 2, strokeOpacity: 100,
    pathAnchors: inkAnchors, pathClosed: false,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'annotationInk',
    sourceObjectKey: 'pdf:p1:ink0:0',
    sourceAnnotationSubtype: 'Ink',
    sourceWidgetRect: [10, 10, 40, 20],
    sourceColor: '#cc0000',
    sourceOpacity: 1,
    sourceStrokeWidth: 2,
    sourceContents: 'Signed',
    sourceTitle: 'Reviewer',
  },
})
const inkResult = await documentToVectorPdf(makeDoc([importedInkLayer]), options())
assert.equal(inkResult.drawingAnnotations, 1, 'a recovered ink stroke becomes an annotation')
assert.equal(inkResult.vectorLayers, 0, 'the ink is not drawn twice as page graphics')
const inkDoc = await loadPdf(inkResult.blob)
const inkAnnots = inkDoc.getPage(0).node.Annots()
assert.ok(inkAnnots && inkAnnots.size() === 1, 'ink annotation is attached to the page')
const inkAnnot = inkDoc.context.lookup(inkAnnots.get(0), PDFDict)
assert.equal(inkAnnot?.get(PDFName.of('Subtype'))?.toString(), '/Ink')
assert.equal(inkAnnot?.get(PDFName.of('F'))?.toString(), '4', 'ink annotations are printable')
assert.equal(inkAnnot?.lookup(PDFName.of('Contents'), PDFHexString)?.decodeText(), 'Signed')
assert.equal(inkAnnot?.lookup(PDFName.of('T'), PDFHexString)?.decodeText(), 'Reviewer')
assert.ok(inkAnnot?.get(PDFName.of('OC')), 'ink visibility follows the layer group')
const inkList = inkAnnot?.lookup(PDFName.of('InkList'), PDFArray)
assert.ok(inkList && inkList.size() === 1, 'the ink stroke is written as one ink list')
const inkStroke = inkList!.get(0) as PDFArray
assert.equal(inkStroke.size(), 6, 'the ink stroke keeps its three points')
assert.equal(Math.round(Number(inkStroke.get(0).toString()) * 100) / 100, 7.2,
  'ink points use PDF page coordinates')
assert.equal(Math.round(Number(inkStroke.get(1).toString()) * 100) / 100, 64.8,
  'ink points are flipped into PDF space')
const inkBorder = inkAnnot?.lookup(PDFName.of('BS'), PDFDict)
assert.equal(Math.round(Number(inkBorder?.lookup(PDFName.of('W'))?.toString()) * 100) / 100, 1.44,
  'the ink border width scales with the page')
assert.ok(inkAnnot?.lookup(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N')),
  'ink has a generated appearance')
const inkAppearanceRef = inkAnnot?.lookup(PDFName.of('AP'), PDFDict)?.lookup(PDFName.of('N'))
const inkAppearance = inkAppearanceRef ? inkDoc.context.lookup(inkAppearanceRef) : null
assert.ok(inkAppearance instanceof PDFRawStream, 'the ink appearance is a stream')
const inkAppearanceText = new TextDecoder('latin1').decode(
  decodePDFRawStream(inkAppearance as PDFRawStream).decode())
assert.match(inkAppearanceText, /m\n/, 'the ink appearance starts a path')
assert.match(inkAppearanceText, /S\n/, 'the ink appearance strokes the path')
const inkReaders = await pdfjsAnnotations(inkResult.blob)
assert.equal(inkReaders.length, 1)
assert.equal(inkReaders[0].subtype, 'Ink')
assert.equal(inkReaders[0].contentsObj?.str, 'Signed',
  'readers still show the ink comment')
assert.equal(inkReaders[0].inkLists?.length, 1, 'readers recover the ink stroke')
assert.equal(inkReaders[0].inkLists?.[0]?.length, 6,
  'readers recover the three ink points')
assert.equal(Math.round((inkReaders[0].borderStyle?.width ?? 0) * 100) / 100, 1.44,
  'readers keep the ink stroke width')

// A polygon keeps its vertices and interior color.
const polygonAnchors = [
  { x: 20, y: 20, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
  { x: 80, y: 20, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
  { x: 50, y: 60, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
]
const importedPolygonLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Polygon: Area',
  shape: makeShape({
    shape: 'path', x: 20, y: 20, w: 60, h: 40,
    fill: '#00aa00', fillOpacity: 100,
    stroke: '#003300', strokeWidth: 1, strokeOpacity: 100,
    pathAnchors: polygonAnchors, pathClosed: true,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'annotationShape',
    sourceObjectKey: 'pdf:p1:poly:1',
    sourceAnnotationSubtype: 'Polygon',
    sourceWidgetRect: [20, 20, 60, 40],
    sourceColor: '#003300',
    sourceInteriorColor: '#00aa00',
    sourceOpacity: 1,
    sourceStrokeWidth: 1,
  },
})
const polygonResult = await documentToVectorPdf(makeDoc([importedPolygonLayer]), options())
assert.equal(polygonResult.drawingAnnotations, 1)
const polygonDoc = await loadPdf(polygonResult.blob)
const polygonAnnot = polygonDoc.context.lookup(
  polygonDoc.getPage(0).node.Annots()!.get(0), PDFDict)
assert.equal(polygonAnnot?.get(PDFName.of('Subtype'))?.toString(), '/Polygon')
const polygonVertices = polygonAnnot?.lookup(PDFName.of('Vertices'), PDFArray)
assert.ok(polygonVertices && polygonVertices.size() === 6,
  'the polygon keeps its three vertices')
const polygonInterior = polygonAnnot?.lookup(PDFName.of('IC'), PDFArray)
assert.ok(polygonInterior && polygonInterior.size() === 3,
  'the polygon keeps its interior color')
assert.equal(Math.round(Number(polygonInterior!.get(0).toString()) * 100) / 100, 0,
  'the interior color is stored as PDF color components')
const polygonReaders = await pdfjsAnnotations(polygonResult.blob)
assert.equal(polygonReaders[0].subtype, 'Polygon')
assert.equal(polygonReaders[0].vertices?.length, 6,
  'readers recover the polygon vertices')

// A line annotation keeps its endpoints.
const importedLineLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Line: Arrow',
  shape: makeShape({
    shape: 'path', x: 10, y: 40, w: 60, h: 0,
    fill: null, fillOpacity: 0,
    stroke: '#000000', strokeWidth: 1, strokeOpacity: 100,
    pathAnchors: [
      { x: 10, y: 40, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
      { x: 70, y: 40, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
    ],
    pathClosed: false,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'annotationShape',
    sourceObjectKey: 'pdf:p1:line:2',
    sourceAnnotationSubtype: 'Line',
    sourceWidgetRect: [10, 40, 60, 0],
    sourceColor: '#000000',
    sourceOpacity: 1,
    sourceStrokeWidth: 1,
  },
})
const drawingLineResult = await documentToVectorPdf(makeDoc([importedLineLayer]), options())
assert.equal(drawingLineResult.drawingAnnotations, 1)
const drawingLineDoc = await loadPdf(drawingLineResult.blob)
const drawingLineAnnot = drawingLineDoc.context.lookup(
  drawingLineDoc.getPage(0).node.Annots()!.get(0), PDFDict)
assert.equal(drawingLineAnnot?.get(PDFName.of('Subtype'))?.toString(), '/Line')
const drawingLineCoords = drawingLineAnnot?.lookup(PDFName.of('L'), PDFArray)
assert.ok(drawingLineCoords && drawingLineCoords.size() === 4,
  'the line keeps its two endpoints')
const drawingLineReaders = await pdfjsAnnotations(drawingLineResult.blob)
assert.equal(drawingLineReaders[0].subtype, 'Line')
assert.equal(drawingLineReaders[0].lineCoordinates?.length, 4,
  'readers recover the line endpoints')

// A hidden drawing layer is not re-emitted; its pixels stay in the reference.
const hiddenInkResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
  }),
  { ...importedInkLayer, visible: false },
]), options())
assert.equal(hiddenInkResult.drawingAnnotations, 0)

// Layer opacity carries over to the drawing annotation.
const translucentInkResult = await documentToVectorPdf(
  makeDoc([{ ...importedInkLayer, opacity: 40 }]), options())
assert.equal(translucentInkResult.drawingAnnotations, 1)
const translucentInkDoc = await loadPdf(translucentInkResult.blob)
const translucentInkAnnot = translucentInkDoc.context.lookup(
  translucentInkDoc.getPage(0).node.Annots()!.get(0), PDFDict)
assert.equal(Number(translucentInkAnnot?.lookup(PDFName.of('CA'))?.toString()), 0.4,
  'drawing opacity follows the layer opacity')

// Unknown or non-standard icon names fall back to the standard Note icon.
const oddIconResult = await documentToVectorPdf(makeDoc([{
  ...importedNoteLayer,
  pdfSource: { ...importedNoteLayer.pdfSource, sourceIcon: 'NoIcon' },
}]), options())
assert.equal(oddIconResult.noteAnnotations, 1)
const oddIconDoc = await loadPdf(oddIconResult.blob)
const oddIconAnnot = oddIconDoc.context.lookup(oddIconDoc.getPage(0).node.Annots()!.get(0), PDFDict)
assert.equal(oddIconAnnot?.get(PDFName.of('Name'))?.toString(), '/Note')

// A hidden note layer is not re-emitted; its pixels stay in the reference.
const hiddenNoteResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
  }),
  { ...importedNoteLayer, visible: false },
]), options())
assert.equal(hiddenNoteResult.noteAnnotations, 0)

// Layer opacity carries over to the note annotation.
const translucentNoteResult = await documentToVectorPdf(
  makeDoc([{ ...importedNoteLayer, opacity: 40 }]), options())
assert.equal(translucentNoteResult.noteAnnotations, 1)
const translucentNoteDoc = await loadPdf(translucentNoteResult.blob)
const translucentNoteAnnot = translucentNoteDoc.context.lookup(
  translucentNoteDoc.getPage(0).node.Annots()!.get(0), PDFDict)
assert.equal(Number(translucentNoteAnnot?.lookup(PDFName.of('CA'))?.toString()), 0.4,
  'note opacity follows the layer opacity')

// Recovered text markup is written back as real markup annotations.
const importedMarkupLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Highlight: Important',
  blendMode: 'multiply',
  shape: makeShape({
    shape: 'rect', x: 20, y: 30, w: 100, h: 20,
    fill: '#ffff00', fillOpacity: 50, stroke: null, strokeWidth: 0, strokeOpacity: 0,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'annotationMarkup',
    sourceObjectKey: 'pdf:p1:annot:2:0',
    sourceAnnotationSubtype: 'Highlight',
    sourceWidgetRect: [20, 30, 100, 20],
    sourceColor: '#ffff00',
    sourceOpacity: 0.5,
    sourceContents: 'Important',
    sourceTitle: 'Reviewer',
    sourceModificationDate: 'D:20260301120000Z',
    sourceCreationDate: 'D:20260228120000Z',
  },
})
const fixtureMarkupResult = await documentToVectorPdf(makeDoc([importedMarkupLayer]), options())
assert.equal(fixtureMarkupResult.markupAnnotations, 1)
assert.equal(fixtureMarkupResult.vectorLayers, 0)
const fixtureMarkupDoc = await loadPdf(fixtureMarkupResult.blob)
const fixtureMarkupAnnots = fixtureMarkupDoc.getPage(0).node.Annots()
assert.ok(fixtureMarkupAnnots && fixtureMarkupAnnots.size() === 1, 'markup annotation is attached to the page')
const fixtureMarkupAnnot = fixtureMarkupDoc.context.lookup(fixtureMarkupAnnots.get(0), PDFDict)
assert.ok(fixtureMarkupAnnot, 'markup annotation dictionary is present')
assert.equal(fixtureMarkupAnnot.get(PDFName.of('Subtype'))?.toString(), '/Highlight')
assert.equal(fixtureMarkupAnnot.get(PDFName.of('F'))?.toString(), '4', 'markup annotations are printable')
assert.equal(fixtureMarkupAnnot.lookup(PDFName.of('Contents'), PDFHexString)?.decodeText(), 'Important')
assert.equal(fixtureMarkupAnnot.lookup(PDFName.of('T'), PDFHexString)?.decodeText(), 'Reviewer')
assert.equal(fixtureMarkupAnnot.get(PDFName.of('M'))?.toString(), '(D:20260301120000Z)')
assert.equal(fixtureMarkupAnnot.get(PDFName.of('CreationDate'))?.toString(), '(D:20260228120000Z)')
assert.equal(Number(fixtureMarkupAnnot.lookup(PDFName.of('CA'))?.toString()), 0.5,
  'markup opacity combines layer and fill opacity')
assert.ok(fixtureMarkupAnnot.get(PDFName.of('OC')), 'markup visibility follows the layer group')
const fixtureMarkupRect = fixtureMarkupAnnot.lookup(PDFName.of('Rect'), PDFArray)!.asArray()
  .map(value => Math.round(Number(value.toString()) * 100) / 100)
assert.deepEqual(fixtureMarkupRect, [14.4, 36, 86.4, 50.4])
const fixtureMarkupQuads = fixtureMarkupAnnot.lookup(PDFName.of('QuadPoints'), PDFArray)!.asArray()
  .map(value => Math.round(Number(value.toString()) * 100) / 100)
assert.deepEqual(fixtureMarkupQuads, [14.4, 50.4, 86.4, 50.4, 14.4, 36, 86.4, 36],
  'quad points use upper-left, upper-right, lower-left, lower-right order')
const fixtureMarkupAppearance = fixtureMarkupAnnot.lookup(PDFName.of('AP'), PDFDict)
const fixtureMarkupAppearanceStream = fixtureMarkupDoc.context.lookup(
  fixtureMarkupAppearance?.get(PDFName.of('N'))!, PDFStream)
const fixtureMarkupResources = fixtureMarkupAppearanceStream?.dict.lookupMaybe(
  PDFName.of('Resources'), PDFDict)
const fixtureMarkupExtGState = fixtureMarkupResources?.lookupMaybe(
  PDFName.of('ExtGState'), PDFDict)
const fixtureMarkupGs = fixtureMarkupExtGState?.lookupMaybe(PDFName.of('GS0'), PDFDict)
assert.equal(fixtureMarkupGs?.get(PDFName.of('BM'))?.toString(), '/Multiply',
  'highlight appearance keeps its multiply blend')
const fixtureMarkupAnnotations = await pdfjsAnnotations(fixtureMarkupResult.blob)
assert.equal(fixtureMarkupAnnotations.length, 1)
assert.equal(fixtureMarkupAnnotations[0].subtype, 'Highlight')
assert.equal(fixtureMarkupAnnotations[0].contentsObj?.str, 'Important',
  'readers can still read the markup comment')
assert.deepEqual(Array.from(fixtureMarkupAnnotations[0].quadPoints ?? [],
  value => Math.round(value * 100) / 100), [14.4, 50.4, 86.4, 50.4, 14.4, 36, 86.4, 36],
  'readers receive the full highlight quad')

// Each quad of one source annotation becomes an annotation, but the shared
// comment is written only once.
const secondMarkupQuad = {
  ...importedMarkupLayer,
  id: 'markup-quad-2',
  shape: makeShape({
    shape: 'rect', x: 20, y: 55, w: 100, h: 20,
    fill: '#ffff00', fillOpacity: 50, stroke: null, strokeWidth: 0, strokeOpacity: 0,
  }),
  pdfSource: {
    ...importedMarkupLayer.pdfSource,
    sourceObjectKey: 'pdf:p1:annot:2:1',
    sourceWidgetRect: [20, 55, 100, 20],
  },
}
const multiMarkupResult = await documentToVectorPdf(
  makeDoc([importedMarkupLayer, secondMarkupQuad]), options())
assert.equal(multiMarkupResult.markupAnnotations, 2)
const multiMarkupDoc = await loadPdf(multiMarkupResult.blob)
const multiMarkupAnnots = multiMarkupDoc.getPage(0).node.Annots()!
const firstMarkupAnnot = multiMarkupDoc.context.lookup(multiMarkupAnnots.get(0), PDFDict)
const secondMarkupAnnot = multiMarkupDoc.context.lookup(multiMarkupAnnots.get(1), PDFDict)
assert.equal(firstMarkupAnnot?.lookup(PDFName.of('Contents'), PDFHexString)?.decodeText(), 'Important')
assert.equal(secondMarkupAnnot?.get(PDFName.of('Contents')), undefined,
  'the shared comment is written once across quads')

// Underlines keep their annotation type and do not carry a blend state.
const importedUnderlineLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Underline',
  shape: makeShape({
    shape: 'rect', x: 20, y: 30, w: 100, h: 2.4,
    fill: '#0000ff', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
  }),
  pdfSource: {
    sourceFormat: 'pdf',
    editableObject: 'annotationMarkup',
    sourceObjectKey: 'pdf:p1:annot:3:0',
    sourceAnnotationSubtype: 'Underline',
    sourceWidgetRect: [20, 30, 100, 2.4],
    sourceColor: '#0000ff',
    sourceContents: 'Underlined',
    sourceTitle: 'Reviewer',
  },
})
const underlineResult = await documentToVectorPdf(makeDoc([importedUnderlineLayer]), options())
assert.equal(underlineResult.markupAnnotations, 1)
const underlineDoc = await loadPdf(underlineResult.blob)
const underlineAnnot = underlineDoc.context.lookup(
  underlineDoc.getPage(0).node.Annots()!.get(0), PDFDict)
assert.equal(underlineAnnot?.get(PDFName.of('Subtype'))?.toString(), '/Underline')
assert.equal(underlineAnnot?.get(PDFName.of('CA')), undefined)
const underlineAppearance = underlineAnnot?.lookup(PDFName.of('AP'), PDFDict)
const underlineStream = underlineDoc.context.lookup(
  underlineAppearance?.get(PDFName.of('N'))!, PDFStream)
const underlineResources = underlineStream?.dict.lookupMaybe(
  PDFName.of('Resources'), PDFDict)
assert.equal(underlineResources?.get(PDFName.of('ExtGState')), undefined,
  'normal-blend markup has no blend state')

// A hidden markup layer is not re-emitted; its pixels stay in the reference.
const hiddenMarkupResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
  }),
  { ...importedMarkupLayer, visible: false },
  makeLayer({ kind: 'shape', shape: makeShape({ x: 10, y: 10, w: 20, h: 20 }) }),
]), options())
assert.equal(hiddenMarkupResult.markupAnnotations, 0)
assert.equal(hiddenMarkupResult.vectorLayers, 1)

// Unsupported annotation subtypes stay vector shapes instead of annotations.
const unsupportedMarkupResult = await documentToVectorPdf(makeDoc([{
  ...importedMarkupLayer,
  pdfSource: { ...importedMarkupLayer.pdfSource, sourceAnnotationSubtype: 'Caret' },
}]), options())
assert.equal(unsupportedMarkupResult.markupAnnotations, 0)
assert.equal(unsupportedMarkupResult.vectorLayers, 1)

// Flattened fallbacks keep links clickable on top of the raster page.
const flattenedLinkResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'adjustment', adjustment: { type: 'brightness-contrast', params: {} } }),
  makeLayer({
    kind: 'shape', name: recoveredLink.name, shape: makeShape(recoveredLink.shape ?? {}),
    visible: true, pdfSource: recoveredLink.metadata,
  }),
]), options())
assert.equal(flattenedLinkResult.flattened, true)
assert.equal(flattenedLinkResult.linkAnnotations, 1)
const flattenedLinkAnnots = (await loadPdf(flattenedLinkResult.blob)).getPage(0).node.Annots()
assert.ok(flattenedLinkAnnots && flattenedLinkAnnots.size() === 1,
  'flattened page retains its clickable link')

// Recovered highlights are written back as real Highlight annotations.
const recoveredMarkup = pdfEditableMarkupAnnotations([{
  subtype: 'Highlight', color: [255, 255, 0], opacity: 0.5,
  quadPoints: [20, 30, 120, 30, 20, 50, 120, 50],
  contents: 'Review', rect: [20, 30, 120, 50],
}], [1, 0, 0, -1, 0, 100], 200, 100, 1)[0]
const recoveredMarkupResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape', name: recoveredMarkup.name,
    shape: makeShape(recoveredMarkup.shape ?? {}),
    blendMode: recoveredMarkup.blendMode as Layer['blendMode'],
    pdfSource: recoveredMarkup.metadata,
  }),
]), options())
assert.equal(recoveredMarkupResult.flattened, false)
assert.equal(recoveredMarkupResult.markupAnnotations, 1)
assert.equal(recoveredMarkupResult.vectorLayers, 0)
assert.equal(recoveredMarkupResult.rasterLayers, 0)
const recoveredMarkupDoc = await loadPdf(recoveredMarkupResult.blob)
const recoveredMarkupAnnot = recoveredMarkupDoc.context.lookup(
  recoveredMarkupDoc.getPage(0).node.Annots()!.get(0), PDFDict)
assert.equal(recoveredMarkupAnnot?.get(PDFName.of('Subtype'))?.toString(), '/Highlight')
assert.equal(recoveredMarkupAnnot?.lookup(PDFName.of('Contents'), PDFHexString)?.decodeText(),
  'Review')
const recoveredMarkupContent = contentStream(recoveredMarkupDoc.getPage(0))
assert.doesNotMatch(recoveredMarkupContent, /1 1 0 rg/,
  'highlight is not duplicated as page paint')

// The import remembers how a recovered mark looked, so the export knows whether
// the user changed it. The engine fills the parts a parser left out with its
// defaults, so the key of the recovered layer is the key of the layer the
// editor works with.
const recoveredKey = pdfLayerKey({
  kind: recoveredMarkup.kind,
  opacity: recoveredMarkup.opacity,
  shape: recoveredMarkup.shape,
})
const recoveredEngineKey = pdfLayerKey({
  kind: 'shape',
  opacity: Math.max(0, Math.min(100, Math.round(Number(recoveredMarkup.opacity ?? 100)))),
  shape: { ...DEFAULT_SHAPE, ...recoveredMarkup.shape },
})
assert.ok(recoveredKey, 'a recovered mark has a key')
assert.equal(recoveredEngineKey, recoveredKey,
  'the key of a recovered mark survives the defaults of the engine')

// Decorated or translucent text is not editable; it stays static real text.
const ineligibleFieldResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'text', text: makeText({ underline: true }) }),
  makeLayer({ kind: 'text', text: makeText({ content: 'Faded' }), opacity: 60 }),
]), { ...options(), textFields: true })
assert.equal(ineligibleFieldResult.textFields, 0)
assert.equal(ineligibleFieldResult.textLayers, 2)
const ineligibleDoc = await loadPdf(ineligibleFieldResult.blob)
assert.equal(ineligibleDoc.catalog.get(PDFName.of('AcroForm')), undefined,
  'ineligible text does not create an empty AcroForm')

// A flattened fallback cannot carry fillable fields.
const flattenedFieldResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'adjustment', adjustment: { type: 'brightness-contrast', params: {} } }),
]), { ...options(), textFields: true })
assert.equal(flattenedFieldResult.flattened, true)
assert.equal(flattenedFieldResult.textFields, 0)
assert.equal(flattenedFieldResult.buttonFields, 0)
assert.equal(flattenedFieldResult.choiceFields, 0)

// ---------- optional signature widget is a real AcroForm field ----------
const signedResult = await documentToVectorPdf(makeDoc([shapeLayer]), {
  ...options(),
  signatureField: { name: 'Approval', width: 160, height: 48, margin: 12 },
})
assert.equal(signedResult.flattened, false)
assert.equal(signedResult.signatureFields, 1)
const signedDoc = await loadPdf(signedResult.blob)
const signedPage = signedDoc.getPages()[0]
const annots = signedPage.node.Annots()
assert.ok(annots, 'signature widget is attached to the page')
assert.equal(annots.size(), 1)
const widget = signedDoc.context.lookup(annots.get(0), PDFDict)
assert.ok(widget, 'signature widget dictionary is present')
assert.equal(widget.get(PDFName.of('FT'))?.toString(), '/Sig')
const fieldName = widget.get(PDFName.of('T'))
assert.ok(fieldName instanceof PDFString, 'signature field name is a PDF string')
assert.equal(fieldName.decodeText(), 'Approval')
assert.equal(widget.get(PDFName.of('F'))?.toString(), '4', 'signature widget is printable')
assert.ok(widget.lookup(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N')), 'signature widget has an appearance')
const signatureForm = signedDoc.getForm().acroForm
assert.equal(signatureForm.getFields().length, 1, 'signature field is registered in AcroForm')
assert.equal(signatureForm.dict.lookup(PDFName.of('SigFlags'))?.toString(), '1', 'AcroForm marks signatures as present')
const signatureAnnotations = await pdfjsAnnotations(signedResult.blob)
assert.equal(signatureAnnotations.length, 1)
assert.equal(signatureAnnotations[0].subtype, 'Widget')
assert.equal(signatureAnnotations[0].fieldType, 'Sig')
assert.equal(signatureAnnotations[0].fieldName, 'Approval')

// A flattened fallback can still carry the signature widget.
const flattenedSignedResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'adjustment', adjustment: { type: 'brightness-contrast', params: {} } }),
]), { ...options(), signatureField: true })
assert.equal(flattenedSignedResult.flattened, true)
assert.equal(flattenedSignedResult.signatureFields, 1)
assert.equal(flattenedSignedResult.layerGroups, 0, 'flattened pages have no optional-content layers')
const flattenedSignedDoc = await loadPdf(flattenedSignedResult.blob)
const flattenedSignedPage = flattenedSignedDoc.getPages()[0]
assert.equal(flattenedSignedPage.node.Annots()?.size(), 1, 'flattened page carries the signature widget')
assert.equal(flattenedSignedDoc.catalog.get(PDFName.of('OCProperties')), undefined)
assert.deepEqual(await pdfjsLayerNames(flattenedSignedResult.blob), [])

// ---------- a masked shape rasterizes while another shape stays vector ----------
let maskedPrepared = 0
const maskedResult = await documentToVectorPdf(makeDoc([
  shapeLayer,
  makeLayer({
    kind: 'shape',
    shape: makeShape({ x: 120 }),
    mask: fakeCanvas(200, 100),
    maskEnabled: true,
  }),
]), options(() => {
  maskedPrepared++
  return fakeCanvas(200, 100)
}))
assert.equal(maskedResult.flattened, false)
assert.equal(maskedResult.vectorLayers, 1)
assert.equal(maskedResult.rasterLayers, 1)
assert.equal(maskedPrepared, 1)
assert.equal(imageXObjectCount((await loadPdf(maskedResult.blob)).getPages()[0]), 1)

// ---------- fill+stroke with layer opacity/blend rasterizes just that layer ----------
let paintPrepared = 0
const paintResult = await documentToVectorPdf(makeDoc([
  shapeLayer,
  makeLayer({ kind: 'shape', shape: makeShape({ x: 120 }), opacity: 50 }),
  makeLayer({ kind: 'shape', shape: makeShape({ x: 140 }), blendMode: 'multiply' }),
]), options(() => {
  paintPrepared++
  return fakeCanvas(200, 100)
}))
assert.equal(paintResult.flattened, false)
assert.equal(paintResult.vectorLayers, 1)
assert.equal(paintResult.rasterLayers, 2)
assert.equal(paintPrepared, 2)
assert.equal(imageXObjectCount((await loadPdf(paintResult.blob)).getPages()[0]), 2)

// A line is a single paint operation, so layer opacity/blend stay vector.
const lineResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape',
    shape: makeShape({ shape: 'line', fill: null, stroke: '#ff0000' }),
    opacity: 40,
    blendMode: 'multiply',
  }),
]), options())
assert.equal(lineResult.flattened, false)
assert.equal(lineResult.vectorLayers, 1)
assert.equal(lineResult.rasterLayers, 0)
assert.equal(imageXObjectCount((await loadPdf(lineResult.blob)).getPages()[0]), 0)

// Arrowheads are a second paint operation, so translucent/blended ones rasterize.
const arrowResult = await documentToVectorPdf(makeDoc([
  shapeLayer,
  makeLayer({
    kind: 'shape',
    shape: makeShape({ shape: 'line', fill: null, stroke: '#ff0000', arrowEnd: true }),
    opacity: 40,
  }),
]), options(() => fakeCanvas(200, 100)))
assert.equal(arrowResult.flattened, false)
assert.equal(arrowResult.vectorLayers, 1)
assert.equal(arrowResult.rasterLayers, 1)

// ---------- unsupported CSS colors rasterize instead of rendering black ----------
const namedColorResult = await documentToVectorPdf(makeDoc([
  shapeLayer,
  makeLayer({ kind: 'shape', shape: makeShape({ x: 120, fill: 'rebeccapurple' }) }),
]), options(() => fakeCanvas(200, 100)))
assert.equal(namedColorResult.flattened, false)
assert.equal(namedColorResult.vectorLayers, 1)
assert.equal(namedColorResult.rasterLayers, 1)

// ---------- inside/outside strokes are rasterized, not lost ----------
const insideResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'shape', shape: makeShape({ strokeAlign: 'inside' }) }),
]), options(() => fakeCanvas(200, 100)))
assert.equal(insideResult.flattened, true)
assert.match(insideResult.reason ?? '', /no visible layer/)

// ---------- compositing constructs force a flattened fallback ----------
const blendIf: BlendIfSettings = {
  channel: 'gray',
  thisLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 },
  underLayer: { lo: 0, loSoft: 0, hi: 255, hiSoft: 0 },
}
const fallbackCases: Array<[string, Layer[], RegExp]> = [
  ['adjustment', [
    shapeLayer,
    makeLayer({ kind: 'adjustment', adjustment: { type: 'brightness-contrast', params: {} } }),
  ], /adjustment layers/],
  ['clipped', [
    shapeLayer,
    makeLayer({ kind: 'raster', clipped: true, canvas: fakeCanvas(10, 10) }),
  ], /clipped layers/],
  ['blend-if', [
    makeLayer({ kind: 'shape', shape: makeShape(), blendIf }),
  ], /Blend If/],
  ['unsupported blend', [
    makeLayer({ kind: 'shape', shape: makeShape(), blendMode: 'linear-dodge' }),
  ], /linear-dodge/],
]
for (const [name, layers, reason] of fallbackCases) {
  const result = await documentToVectorPdf(makeDoc(layers), options())
  assert.equal(result.flattened, true, name)
  assert.match(result.reason ?? '', reason, name)
  const page = (await loadPdf(result.blob)).getPages()[0]
  assert.equal(imageXObjectCount(page), 1, name)
}
assert.ok(opaqueFill && opaqueDraw, 'flattened fallback composites onto white before encoding')

// An imported page image keeps its text as an invisible text layer, so a flat
// export is still selectable, searchable and copyable.
const importedPageImage = makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
})
const importedPageText = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Text: Searchable',
  visible: false,
  text: makeText({ content: 'Searchable PDF text', x: 10, y: 20, fontSize: 12 }),
  pdfSource: {
    sourceFormat: 'pdf', editableObject: 'text', sourceObjectKey: 'pdf:p1:text:0',
    defaultHidden: true, sourceCanvasRect: [10, 20, 120, 12],
  },
})
const importedPageResult = await documentToVectorPdf(
  makeDoc([importedPageImage, importedPageText]), options())
assert.equal(importedPageResult.flattened, true, 'the imported page image stays a page image')
assert.match(await extractedText(importedPageResult.blob), /Searchable PDF text/,
  'the page image keeps a selectable text layer')
const importedPageDoc = await loadPdf(importedPageResult.blob)
const importedPageContent = contentStream(importedPageDoc.getPages()[0])
assert.ok(importedPageContent.includes('3 Tr'),
  'the recovered text is written with the invisible text rendering mode')
const visiblePageResult = await documentToVectorPdf(
  makeDoc([importedPageImage, makeLayer({
    kind: 'text',
    name: 'PDF P1 · Text: Searchable',
    visible: true,
    text: makeText({ content: 'Searchable PDF text', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', editableObject: 'text', sourceObjectKey: 'pdf:p1:text:0',
    },
  })]), options())
const visiblePageText = await extractedText(visiblePageResult.blob)
assert.equal((visiblePageText.match(/Searchable PDF text/g) ?? []).length, 1,
  'visible recovered text is not duplicated by the invisible layer')

// ---------- An untouched imported page keeps the original PDF content ----------
const contentSource = await PDFDocument.create()
const contentPage = contentSource.addPage([200, 100])
const contentFont = await contentSource.embedFont(StandardFonts.Helvetica)
contentPage.drawText('Original page content', {
  x: 20, y: 60, size: 12, font: contentFont,
})
contentPage.drawRectangle({ x: 10, y: 10, width: 40, height: 20, color: rgb(0.2, 0.4, 0.8) })
const contentBytes = await contentSource.save()
const contentSourcePdfId = 'content-source'
const contentPageImage = await bindPdfVisualReference(makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
}), contentSourcePdfId)
const contentRecoveredText = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Text: Recovered',
  visible: false,
  text: makeText({ content: 'Recovered structure text', x: 10, y: 20, fontSize: 12 }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'text',
    sourceObjectKey: 'pdf:p1:text:0', defaultHidden: true,
    sourcePdfId: contentSourcePdfId,
  },
})
const contentResult = await documentToVectorPdf(makeDoc(
  [contentPageImage, contentRecoveredText], {
    pdfSource: {
      bytes: new Uint8Array(contentBytes),
      fileName: 'content.pdf',
      sourcePdfId: contentSourcePdfId,
      pageCount: 1,
      importedPages: [0],
    },
  }), options())
assert.equal(contentResult.flattened, false,
  'an untouched imported page is written from the original content')
assert.equal(contentResult.sourcePages, 1,
  'the export reports the pages it wrote from the original content')
const contentDoc = await loadPdf(contentResult.blob)
assert.equal(imageXObjectCount(contentDoc.getPages()[0]), 0,
  'the page image is not embedded when the original content is written')
const contentForms = formXObjects(contentDoc.getPages()[0])
assert.equal(contentForms.length, 1, 'the original page content is a form of the export')
assert.equal(contentForms[0].dict.lookup(PDFName.of('Subtype'))?.toString(), '/Form',
  'the original content keeps its form type')
const contentMatrix = contentForms[0].dict.lookup(PDFName.of('Matrix'))
assert.ok(contentMatrix instanceof PDFArray, 'the form carries the matrix of the page')
assert.match(await extractedText(contentResult.blob), /Original page content/,
  'the text of the original page is selectable in the export')
assert.ok(!(await extractedText(contentResult.blob)).includes('Recovered structure text'),
  'the hidden recovered text is not written twice')
const contentPageSize = contentDoc.getPages()[0]
assert.ok(Math.abs(contentPageSize.getWidth() - 200) < 0.01,
  'the exported page keeps the size of the imported page')
assert.ok(Math.abs(contentPageSize.getHeight() - 100) < 0.01,
  'the exported page keeps the height of the imported page')
const contentTextItems = await extractedTextItems(contentResult.blob)
const contentRun = contentTextItems.find(item => item.text.includes('Original page content'))
assert.ok(contentRun, 'the original text is found in the export')
// The text sits at (20, 60) of the source page, which is scaled into the
// exported page.
assert.ok(Math.abs(contentRun!.x - 20) < 0.5,
  `the original text keeps its place on the page (${contentRun!.x})`)
assert.ok(Math.abs(contentRun!.y - 60) < 0.5,
  `the original text keeps its height on the page (${contentRun!.y})`)

// A page the user changed keeps its image, because the image is the only
// complete picture of the source.
const changedPageResult = await documentToVectorPdf(makeDoc([
  contentPageImage,
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Text: Revealed',
    visible: true,
    text: makeText({ content: 'Revealed structure text', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'text',
      sourceObjectKey: 'pdf:p1:text:0', defaultHidden: true,
      sourcePdfId: contentSourcePdfId,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(contentBytes),
    fileName: 'content.pdf',
    sourcePdfId: contentSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(changedPageResult.sourcePages, 0,
  'a page the user changed is not written from the original content')
assert.equal(changedPageResult.rasterLayers, 1, 'the page image stays the page')

// A page with a form field keeps its image: the appearance of the field lives
// in its widget, not in the content of the page.
const formSource = await PDFDocument.create()
const formPage = formSource.addPage([200, 100])
const formWidget = formSource.getForm().createTextField('name')
formWidget.addToPage(formPage, { x: 20, y: 60, width: 80, height: 20 })
formWidget.setText('Ada')
const formBytes = await formSource.save()
const formWidgetRect = formWidget.acroField.getWidgets()[0].getRectangle()
const formPageResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: name',
    visible: false,
    text: makeText({ content: 'Ada', x: 20, y: 62, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf',
      editableObject: 'formText',
      sourceFieldName: 'name',
      sourceWidgetRect: [20, 60, 80, 20],
      sourcePdfRect: [
        formWidgetRect.x, formWidgetRect.y,
        formWidgetRect.x + formWidgetRect.width,
        formWidgetRect.y + formWidgetRect.height,
      ],
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(formBytes),
    fileName: 'form.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(formPageResult.sourcePages, 0,
  'a page with a form field keeps its image')

// An imported form that the user did not touch keeps its fields: the page is
// written from the original content and every widget becomes a real field.
const formContentSource = await PDFDocument.create()
const formContentPage = formContentSource.addPage([200, 100])
const formContentFont = await formContentSource.embedFont(StandardFonts.Helvetica)
formContentPage.drawText('Form page content', {
  x: 20, y: 85, size: 10, font: formContentFont,
})
const formContentWidget = formContentSource.getForm().createTextField('full name')
formContentWidget.addToPage(formContentPage, { x: 20, y: 60, width: 120, height: 20 })
formContentWidget.setText('Ada Lovelace')
const formContentBytes = await formContentSource.save()
// The import keeps the rectangle of the widget in the points of the source and
// in the pixels of the rendered page.
const formContentRect = formContentWidget.acroField.getWidgets()[0].getRectangle()
const formContentPdfRect = [
  formContentRect.x, formContentRect.y,
  formContentRect.x + formContentRect.width, formContentRect.y + formContentRect.height,
]
const formContentCanvasRect = [
  formContentRect.x, 100 - (formContentRect.y + formContentRect.height),
  formContentRect.width, formContentRect.height,
]
const formContentSourcePdfId = 'form-content-source'
const formContentResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), formContentSourcePdfId),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: full name',
    visible: false,
    text: makeText({ content: 'Ada Lovelace', x: 22, y: 22, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formText',
      sourceObjectKey: 'pdf:p1:widget:0', sourceFieldName: 'full name',
      sourceText: 'Ada Lovelace', sourceWidgetRect: formContentCanvasRect,
      sourcePdfRect: formContentPdfRect, defaultHidden: true,
      sourcePdfId: formContentSourcePdfId,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(formContentBytes),
    fileName: 'form.pdf',
    sourcePdfId: formContentSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
assert.equal(formContentResult.sourcePages, 1,
  'a form page is written from the original content')
assert.equal(formContentResult.textFields, 1,
  'the imported field is written as a fillable field')
assert.equal(formContentResult.rasterLayers, 0,
  'the page image is not needed when the fields are real')
const formContentDoc = await loadPdf(formContentResult.blob)
const formContentField = formContentDoc.getForm().getTextField('full name')
assert.equal(formContentField.getText(), 'Ada Lovelace',
  'the imported field keeps its value')
assert.equal(imageXObjectCount(formContentDoc.getPages()[0]), 0,
  'the page image is not embedded')
assert.equal(formXObjects(formContentDoc.getPages()[0]).length, 1,
  'the original content of the page is a form of the export')
assert.match(await extractedText(formContentResult.blob), /Form page content/,
  'the text of the form page is selectable')
const formContentWidgetDict = formContentField.acroField.getWidgets()[0]
const formContentAppearance = formContentWidgetDict.dict.lookupMaybe(PDFName.of('AP'), PDFDict)
const formContentNormal = formContentAppearance?.get(PDFName.of('N'))
assert.ok(formContentNormal instanceof PDFRef,
  'the imported field has a normal appearance')
const formContentStream = formContentDoc.context.lookup(formContentNormal)
assert.ok(formContentStream instanceof PDFRawStream, 'the appearance is a stream')
const formContentStreamText = Buffer.from(
  decodePDFRawStream(formContentStream).decode()).toString('latin1')
assert.match(formContentStreamText, /Helvetica/,
  'the field keeps the font of the imported widget')
assert.match(formContentStreamText, /416461204C6F76656C616365/,
  'the field keeps the value of the imported widget')

// Without fillable fields the form page keeps its image, because the fields
// of the source cannot be written as real fields.
const formImageResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), formContentSourcePdfId),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: full name',
    visible: false,
    text: makeText({ content: 'Ada Lovelace', x: 22, y: 22, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formText',
      sourceObjectKey: 'pdf:p1:widget:0', sourceFieldName: 'full name',
      sourceText: 'Ada Lovelace', sourceWidgetRect: formContentCanvasRect,
      sourcePdfRect: formContentPdfRect, defaultHidden: true,
      sourcePdfId: formContentSourcePdfId,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(formContentBytes),
    fileName: 'form.pdf',
    sourcePdfId: formContentSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(formImageResult.sourcePages, 1,
  'a form page without fillable fields keeps its original content')
assert.equal(formImageResult.flattened, false,
  'a form page without fillable fields is not flattened')
assert.equal(formImageResult.textFields, 0,
  'a form page without fillable fields has no fields')
const formImageDoc = await loadPdf(formImageResult.blob)
assert.equal(formXObjects(formImageDoc.getPages()[0]).length, 2,
  'the page keeps the original content and the appearance of the control')
assert.match(await extractedText(formImageResult.blob), /Form page content/,
  'the text of the form page stays selectable')
// The appearance of the control is drawn at the place of the imported widget:
// the widget starts at (19.5, 19.5) of the page and the page keeps the size
// of the source.
const formImageContent = contentStream(formImageDoc.getPages()[0])
assert.match(formImageContent, /\/SourceWidget[\w-]* Do/,
  'the page draws the appearance of the control')
assert.match(formImageContent, /1 0 0 1 19\.5 59\.5 cm/,
  'the appearance of the control is placed on the page')

// A field whose text the bundled fonts cannot lay out keeps the appearance of
// the imported widget, so the page does not lose the control.
const cjkResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), formContentSourcePdfId),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: full name',
    visible: false,
    text: makeText({ content: '名前', x: 22, y: 22, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formText',
      sourceObjectKey: 'pdf:p1:widget:0', sourceFieldName: 'full name',
      sourceText: 'Ada Lovelace', sourceWidgetRect: formContentCanvasRect,
      sourcePdfRect: formContentPdfRect, defaultHidden: true,
      sourcePdfId: formContentSourcePdfId,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(formContentBytes),
    fileName: 'form.pdf',
    sourcePdfId: formContentSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
assert.equal(cjkResult.sourcePages, 1,
  'a form page with text the fonts cannot lay out keeps its content')
assert.equal(cjkResult.textFields, 0, 'the field cannot be written as a field')
const cjkDoc = await loadPdf(cjkResult.blob)
assert.equal(formXObjects(cjkDoc.getPages()[0]).length, 2,
  'the page keeps the original content and the appearance of the widget')

// A page with a note keeps its original content: the popup of the note is the
// window of the comment, not a mark on the page.
const popupSource = await PDFDocument.create()
const popupPage = popupSource.addPage([200, 100])
const popupFont = await popupSource.embedFont(StandardFonts.Helvetica)
popupPage.drawText('Page with a note', { x: 20, y: 85, size: 10, font: popupFont })
const popupNote = popupSource.context.obj({
  Type: 'Annot', Subtype: 'Text', Rect: [20, 60, 40, 80], F: 4, H: 'N',
  Contents: PDFString.of('A note on the page'), T: PDFString.of('Reviewer'),
})
const popup = popupSource.context.obj({
  Type: 'Annot', Subtype: 'Popup', Rect: [40, 60, 240, 120], F: 4,
  Parent: popupSource.context.register(popupNote),
})
popupPage.node.addAnnot(popupSource.context.register(popupNote))
popupPage.node.addAnnot(popupSource.context.register(popup))
const popupBytes = await popupSource.save()
const popupSourcePdfId = 'popup-source'
const popupResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), popupSourcePdfId),
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Note',
    visible: false,
    shape: makeShape({ shape: 'rect', x: 20, y: 20, w: 20, h: 20 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationNote',
      sourceObjectKey: 'pdf:p1:note:0', sourcePdfRect: [20, 60, 40, 80],
      sourceAnnotationSubtype: 'Text',
      sourceContents: 'A note on the page', sourceTitle: 'Reviewer',
      defaultHidden: true, sourcePdfId: popupSourcePdfId,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(popupBytes),
    fileName: 'popup.pdf',
    sourcePdfId: popupSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(popupResult.sourcePages, 1,
  'a page with a note keeps the original content')
assert.equal(popupResult.noteAnnotations, 1,
  'the note is written back as a real annotation')
const popupDoc = await loadPdf(popupResult.blob)
const popupAnnots = popupDoc.getPage(0).node.Annots()
const popupOut = popupAnnots?.asArray().map(ref => popupDoc.context.lookup(ref, PDFDict))
  .find(dict => dict?.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'Text')
assert.equal(popupOut?.lookupMaybe(PDFName.of('H'), PDFName)?.decodeText(), 'N',
  'the highlighting mode of an imported note survives')

// An explicit user hide clears the import marker. A normal export must not
// bring the hidden annotation or form control back when it reuses source
// content, because the original page content cannot remove those objects.
const explicitHiddenSource = await PDFDocument.create()
const explicitHiddenPage = explicitHiddenSource.addPage([200, 100])
const explicitHiddenFont = await explicitHiddenSource.embedFont(StandardFonts.Helvetica)
explicitHiddenPage.drawText('Page with hidden objects', {
  x: 20, y: 85, size: 10, font: explicitHiddenFont,
})
const explicitHiddenWidget = explicitHiddenSource.getForm().createTextField('private name')
explicitHiddenWidget.addToPage(explicitHiddenPage, { x: 20, y: 60, width: 120, height: 20 })
explicitHiddenWidget.setText('Ada Lovelace')
explicitHiddenPage.node.addAnnot(explicitHiddenSource.context.register(explicitHiddenSource.context.obj({
  Type: 'Annot', Subtype: 'Text', Rect: [160, 60, 180, 80], F: 4,
  Contents: PDFString.of('Hidden note'), T: PDFString.of('Reviewer'),
})))
const explicitHiddenBytes = await explicitHiddenSource.save()
const explicitHiddenWidgetRect = explicitHiddenWidget.acroField.getWidgets()[0].getRectangle()
const explicitHiddenPdfRect = [
  explicitHiddenWidgetRect.x, explicitHiddenWidgetRect.y,
  explicitHiddenWidgetRect.x + explicitHiddenWidgetRect.width,
  explicitHiddenWidgetRect.y + explicitHiddenWidgetRect.height,
]
const explicitHiddenResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: private name',
    visible: false,
    text: makeText({ content: 'Ada Lovelace', x: 22, y: 22, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formText',
      sourceObjectKey: 'pdf:p1:widget:0', sourceFieldName: 'private name',
      sourceText: 'Ada Lovelace', sourceWidgetRect: [20, 20, 120, 20],
      sourcePdfRect: explicitHiddenPdfRect, defaultHidden: false,
    },
  }),
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Note',
    visible: false,
    shape: makeShape({
      shape: 'rect', x: 160, y: 20, w: 20, h: 20,
      fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationNote',
      sourceObjectKey: 'pdf:p1:note:0', sourceAnnotationSubtype: 'Text',
      sourceAnnotationRect: [160, 20, 20, 20],
      sourcePdfRect: [160, 60, 180, 80], sourceContents: 'Hidden note',
      sourceTitle: 'Reviewer', defaultHidden: false,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(explicitHiddenBytes),
    fileName: 'explicitly-hidden.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
assert.equal(explicitHiddenResult.sourcePages, 0,
  'a page with an explicitly hidden recovered object does not reuse the original content')
assert.equal(explicitHiddenResult.textFields, 0,
  'an explicitly hidden recovered form field is not restored')
assert.equal(explicitHiddenResult.noteAnnotations, 0,
  'an explicitly hidden recovered annotation is not restored')
const explicitHiddenDoc = await loadPdf(explicitHiddenResult.blob)
assert.equal(explicitHiddenDoc.getForm().getFields().length, 0,
  'the export has no hidden form field')
const explicitHiddenAnnots = explicitHiddenDoc.getPage(0).node.Annots()?.asArray() ?? []
assert.equal(explicitHiddenAnnots.filter(entry => {
  const dict = explicitHiddenDoc.context.lookup(entry)
  return dict instanceof PDFDict &&
    dict.get(PDFName.of('Subtype'))?.toString() === '/Text'
}).length, 0, 'the export has no hidden note annotation')

// An annotation that the import did not recover is written back as an
// annotation of the export, so it keeps its own appearance and its own place.
const markSource = await PDFDocument.create()
const markPage = markSource.addPage([200, 100])
const markFont = await markSource.embedFont(StandardFonts.Helvetica)
markPage.drawText('Page with a printer mark', { x: 20, y: 85, size: 10, font: markFont })
const markAppearance = markSource.context.stream(
  '0 0 1 rg 0 0 60 20 re f',
  { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 60, 20], Resources: {} },
)
// A printer mark stays in the page image of the import, but it carries an
// appearance that can be written back into the export.
markPage.node.addAnnot(markSource.context.register(markSource.context.obj({
  Type: 'Annot', Subtype: 'PrinterMark', Rect: [20, 40, 80, 60], F: 4,
  AP: { N: markSource.context.register(markAppearance) },
})))
const markBytes = await markSource.save()
const markSourcePdfId = 'mark-source'
const markResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), markSourcePdfId),
], {
  pdfSource: {
    bytes: new Uint8Array(markBytes),
    fileName: 'mark.pdf',
    sourcePdfId: markSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(markResult.sourcePages, 1,
  'a page with an unrecovered mark keeps its original content')
assert.equal(markResult.flattened, false, 'the page with the mark is not flattened')
assert.equal(markResult.carriedAnnotations, 1, 'the unrecovered mark is written back')
const markDoc = await loadPdf(markResult.blob)
assert.equal(imageXObjectCount(markDoc.getPages()[0]), 0,
  'the page image is not embedded')
assert.equal(formXObjects(markDoc.getPages()[0]).length, 1,
  'the page keeps its own content')
const markAnnots = markDoc.getPages()[0].node.Annots()
assert.equal(markAnnots?.size() ?? 0, 1, 'the mark is an annotation of the page')
const markAnnot = markDoc.context.lookup(markAnnots!.get(0), PDFDict)
assert.equal(markAnnot?.get(PDFName.of('Subtype'))?.toString(), '/PrinterMark',
  'the mark keeps its kind')
assert.ok(markAnnot?.lookupMaybe(PDFName.of('AP'), PDFDict),
  'the mark keeps its appearance')
assert.match(await extractedText(markResult.blob), /Page with a printer mark/,
  'the text of the page stays selectable')

// The annotations the editor cannot edit survive the flattened export as well.
// The page is a picture then, but the annotation stays an annotation of the
// page, so a multimedia annotation or a redaction is not lost.
const markFlatResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), markSourcePdfId),
], {
  pdfSource: {
    bytes: new Uint8Array(markBytes),
    fileName: 'mark.pdf',
    sourcePdfId: markSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
  // A channel target makes every page of the document a picture.
  channelTarget: 'r',
}), options())
assert.equal(markFlatResult.flattened, true, 'a channel target flattens the document')
assert.equal(markFlatResult.carriedAnnotations, 1,
  'the unrecovered mark is written back into the flattened export')
const markFlatDoc = await loadPdf(markFlatResult.blob)
const markFlatAnnots = markFlatDoc.getPages()[0].node.Annots()
assert.equal(markFlatAnnots?.size() ?? 0, 1, 'the mark is an annotation of the page')
const markFlatAnnot = markFlatDoc.context.lookup(markFlatAnnots!.get(0), PDFDict)
assert.equal(markFlatAnnot?.get(PDFName.of('Subtype'))?.toString(), '/PrinterMark',
  'the mark keeps its kind')
const markFlatNormal = markFlatAnnot?.lookupMaybe(PDFName.of('AP'), PDFDict)
  ?.lookup(PDFName.of('N'))
const markFlatStream = markFlatNormal ? markFlatDoc.context.lookup(markFlatNormal) : null
assert.ok(markFlatStream instanceof PDFRawStream, 'the mark keeps an appearance')
assert.equal(decodePDFRawStream(markFlatStream).decode().length, 0,
  'the appearance of the mark is empty, because the picture shows it already')

// The scripts of an annotation only run inside a reader, so they are written
// back only when the user asks for the scripts of the document.
const actionSource = await PDFDocument.create()
const actionPage = actionSource.addPage([200, 100])
const actionFont = await actionSource.embedFont(StandardFonts.Helvetica)
actionPage.drawText('Page with a script', { x: 20, y: 85, size: 10, font: actionFont })
actionPage.node.addAnnot(actionSource.context.register(actionSource.context.obj({
  Type: 'Annot', Subtype: 'RichMedia', Rect: [20, 40, 80, 60], F: 4,
  A: actionSource.context.register(actionSource.context.obj({
    S: 'JavaScript',
    JS: actionSource.context.register(actionSource.context.stream(
      new TextEncoder().encode('app.alert("hello");'), {})),
  })),
})))
const actionBytes = await actionSource.save()
const actionLayers = [makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})]
const actionSourceInfo = {
  pdfSource: {
    bytes: new Uint8Array(actionBytes),
    fileName: 'script.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}
const actionResult = await documentToVectorPdf(makeDoc(actionLayers, actionSourceInfo), options())
assert.equal(actionResult.carriedAnnotations, 1, 'the annotation is written back')
const actionDoc = await loadPdf(actionResult.blob)
const actionAnnots = actionDoc.getPages()[0].node.Annots()
assert.equal(actionAnnots?.size() ?? 0, 1, 'the annotation is an annotation of the page')
const actionAnnot = actionDoc.context.lookup(actionAnnots!.get(0), PDFDict)
assert.equal(actionAnnot?.get(PDFName.of('Subtype'))?.toString(), '/RichMedia',
  'the annotation keeps its kind')
assert.equal(actionAnnot?.get(PDFName.of('A')), undefined,
  'the script of the annotation is not kept')
assert.equal(javascriptActions(actionDoc), 0, 'the export holds no script')

const actionKeptResult = await documentToVectorPdf(makeDoc(actionLayers, actionSourceInfo), {
  ...options(), formActions: true,
})
const actionKeptDoc = await loadPdf(actionKeptResult.blob)
const actionKeptAnnots = actionKeptDoc.getPages()[0].node.Annots()
const actionKeptAnnot = actionKeptDoc.context.lookup(actionKeptAnnots!.get(0), PDFDict)
assert.ok(actionKeptAnnot?.get(PDFName.of('A')),
  'the script of the annotation is kept when the user asks for it')
assert.equal(javascriptActions(actionKeptDoc), 1, 'the export holds the script of the annotation')

// A jump of an annotation the editor cannot edit points at a page of the
// export and not at a page of the source, so the source pages never travel
// into the export.
const jumpSource = await PDFDocument.create()
const jumpFirst = jumpSource.addPage([200, 100])
const jumpSecond = jumpSource.addPage([200, 100])
const jumpFont = await jumpSource.embedFont(StandardFonts.Helvetica)
jumpFirst.drawText('First page', { x: 20, y: 85, size: 10, font: jumpFont })
jumpSecond.drawText('Second page', { x: 20, y: 85, size: 10, font: jumpFont })
jumpFirst.node.addAnnot(jumpSource.context.register(jumpSource.context.obj({
  Type: 'Annot', Subtype: 'RichMedia', Rect: [20, 40, 80, 60], F: 4,
  A: jumpSource.context.register(jumpSource.context.obj({
    S: 'GoTo', D: jumpSource.context.obj([jumpSecond.ref, PDFName.of('Fit')]),
  })),
})))
const jumpBytes = await jumpSource.save()
const jumpLayers = [0, 1].map(index => makeLayer({
  kind: 'raster',
  name: `PDF Page ${index + 1} · Visual reference`,
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: index + 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
}))
const jumpResult = await documentToVectorPdf(makeDoc(jumpLayers, {
  pdfSource: {
    bytes: new Uint8Array(jumpBytes),
    fileName: 'jump.pdf',
    pageCount: 2,
    importedPages: [0, 1],
  },
}), options())
assert.equal(jumpResult.carriedAnnotations, 1, 'the annotation is written back')
const jumpDoc = await loadPdf(jumpResult.blob)
const jumpAnnots = jumpDoc.getPages()[0].node.Annots()
assert.equal(jumpAnnots?.size() ?? 0, 1, 'the annotation is an annotation of the page')
const jumpAnnot = jumpDoc.context.lookup(jumpAnnots!.get(0), PDFDict)
const jumpAction = jumpAnnot?.lookupMaybe(PDFName.of('A'), PDFDict)
const jumpDestination = jumpAction?.lookupMaybe(PDFName.of('D'), PDFArray)
assert.ok(jumpDestination, 'the jump of the annotation is kept')
assert.equal(jumpDestination?.get(0).toString(), jumpDoc.getPage(1).ref.toString(),
  'the jump points at the second page of the export')
// A page of the source that is dragged into the export would show up as a page
// object outside the page tree of the document.
const jumpPageObjects = [...jumpDoc.context.enumerateIndirectObjects()]
  .filter(([, object]) => object instanceof PDFDict &&
    object.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText() === 'Page')
assert.equal(jumpPageObjects.length, 2, 'the export holds no page of the source')

// A jump to a page that is not part of the export is left out, so the export
// never points at a page it does not have.
const jumpOneResult = await documentToVectorPdf(makeDoc([jumpLayers[0]], {
  pdfSource: {
    bytes: new Uint8Array(jumpBytes),
    fileName: 'jump.pdf',
    pageCount: 2,
    importedPages: [0],
  },
}), options())
assert.equal(jumpOneResult.carriedAnnotations, 1, 'the annotation is written back')
const jumpOneDoc = await loadPdf(jumpOneResult.blob)
const jumpOneAnnots = jumpOneDoc.getPages()[0].node.Annots()
const jumpOneAnnot = jumpOneDoc.context.lookup(jumpOneAnnots!.get(0), PDFDict)
assert.equal(jumpOneAnnot?.get(PDFName.of('A')), undefined,
  'the jump to a page outside the export is left out')
const jumpOnePageObjects = [...jumpOneDoc.context.enumerateIndirectObjects()]
  .filter(([, object]) => object instanceof PDFDict &&
    object.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText() === 'Page')
assert.equal(jumpOnePageObjects.length, 1, 'the export holds no page of the source')

// The color profile of an imported PDF is kept, so a reader shows the colors of
// the source the way the author intended.
const intentSource = await PDFDocument.create()
const intentPage = intentSource.addPage([200, 100])
const intentFont = await intentSource.embedFont(StandardFonts.Helvetica)
intentPage.drawText('Page with a color profile', { x: 20, y: 85, size: 10, font: intentFont })
const intentProfile = intentSource.context.flateStream(
  new TextEncoder().encode('the color profile of the source'), { N: 4 })
intentSource.catalog.set(PDFName.of('OutputIntents'), intentSource.context.obj([
  intentSource.context.register(intentSource.context.obj({
    Type: 'OutputIntent',
    S: 'GTS_PDFA1',
    OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'),
    Info: PDFString.of('sRGB IEC61966-2.1'),
    DestOutputProfile: intentSource.context.register(intentProfile),
  })),
]))
const intentBytes = await intentSource.save()
const intentResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(intentBytes),
    fileName: 'intent.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(intentResult.outputIntents, 1, 'the color profile of the source is kept')
const intentDoc = await loadPdf(intentResult.blob)
const intentList = intentDoc.catalog.lookupMaybe(PDFName.of('OutputIntents'), PDFArray)
assert.equal(intentList?.size() ?? 0, 1, 'the export holds the output intent')
const intentEntry = intentDoc.context.lookupMaybe(intentList?.get(0), PDFDict)
assert.equal(intentEntry?.get(PDFName.of('S'))?.toString(), '/GTS_PDFA1',
  'the output intent keeps its kind')
const intentProfileRef = intentEntry?.get(PDFName.of('DestOutputProfile'))
const intentProfileStream = intentProfileRef ? intentDoc.context.lookup(intentProfileRef) : null
assert.ok(intentProfileStream instanceof PDFRawStream, 'the color profile is a stream')
assert.equal(Buffer.from(
  decodePDFRawStream(intentProfileStream as PDFRawStream).decode()).toString('latin1'),
  'the color profile of the source',
  'the color profile of the source travels into the export')

// The base URI of the document is kept, so a relative link of the source still
// finds its target.
const baseSource = await PDFDocument.create()
const basePage = baseSource.addPage([200, 100])
const baseFont = await baseSource.embedFont(StandardFonts.Helvetica)
basePage.drawText('Page with a relative link', { x: 20, y: 85, size: 10, font: baseFont })
baseSource.catalog.set(PDFName.of('URI'), baseSource.context.obj({
  Base: PDFString.of('https://example.com/handbook/'),
}))
const baseBytes = await baseSource.save()
const baseResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(baseBytes),
    fileName: 'base.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
const baseDoc = await loadPdf(baseResult.blob)
const baseUri = baseDoc.catalog.lookupMaybe(PDFName.of('URI'), PDFDict)
assert.ok(baseUri, 'the export carries the base URI of the document')
assert.equal(baseUri?.lookup(PDFName.of('Base'), PDFString).decodeText(),
  'https://example.com/handbook/', 'the base URI of the source is kept')

// The legal notice and the private data of the document are kept, so the
// export says the same about itself as the source.
const detailSource = await PDFDocument.create()
const detailPage = detailSource.addPage([200, 100])
const detailFont = await detailSource.embedFont(StandardFonts.Helvetica)
detailPage.drawText('Page with a notice', { x: 20, y: 85, size: 10, font: detailFont })
detailSource.catalog.set(PDFName.of('Legal'), PDFString.of('Copyright the example studio'))
detailSource.catalog.set(PDFName.of('PieceInfo'), detailSource.context.obj({
  Type: 'PieceInfo',
  LastModified: PDFString.of("D:20260101120000Z"),
  Private: detailSource.context.obj({ Owner: PDFString.of('Example studio') }),
}))
const detailBytes = await detailSource.save()
const detailResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(detailBytes),
    fileName: 'details.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(detailResult.documentDetails, 2, 'the notice and the private data are kept')
const detailDoc = await loadPdf(detailResult.blob)
assert.equal(detailDoc.catalog.lookup(PDFName.of('Legal'), PDFString).decodeText(),
  'Copyright the example studio', 'the legal notice of the source is kept')
const detailPiece = detailDoc.catalog.lookupMaybe(PDFName.of('PieceInfo'), PDFDict)
assert.ok(detailPiece, 'the export carries the private data of the document')
assert.equal(detailPiece?.lookup(PDFName.of('LastModified'), PDFString).decodeText(),
  'D:20260101120000Z', 'the private data keeps its date')
assert.equal(detailPiece?.lookupMaybe(PDFName.of('Private'), PDFDict)
  ?.lookup(PDFName.of('Owner'), PDFString).decodeText(), 'Example studio',
  'the private data of the source is kept')

// The files that belong to the document are kept, so the model behind a
// three-dimensional annotation travels with the export.
const associatedSource = await PDFDocument.create()
const associatedPage = associatedSource.addPage([200, 100])
const associatedFont = await associatedSource.embedFont(StandardFonts.Helvetica)
associatedPage.drawText('Page with a model', { x: 20, y: 85, size: 10, font: associatedFont })
const associatedFile = associatedSource.context.flateStream(
  new TextEncoder().encode('the model of the source'), {
    Type: 'EmbeddedFile', Subtype: 'application#2Foctet-stream', Params: { Size: 18 },
  })
const associatedSpec = associatedSource.context.register(associatedSource.context.obj({
  Type: 'Filespec', F: PDFString.of('model.u3d'), UF: PDFString.of('model.u3d'),
  EF: { F: associatedSource.context.register(associatedFile) },
}))
associatedSource.catalog.set(PDFName.of('AF'), associatedSource.context.obj([associatedSpec]))
const associatedBytes = await associatedSource.save()
const associatedResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(associatedBytes),
    fileName: 'associated.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(associatedResult.associatedFiles, 1, 'the associated file of the source is kept')
const associatedDoc = await loadPdf(associatedResult.blob)
const associatedList = associatedDoc.catalog.lookupMaybe(PDFName.of('AF'), PDFArray)
assert.equal(associatedList?.size(), 1, 'the export lists the associated file')
const associatedCopy = associatedDoc.context.lookup(associatedList!.get(0))
assert.ok(associatedCopy instanceof PDFDict, 'the associated file is a dictionary')
assert.equal(associatedCopy.lookup(PDFName.of('UF'), PDFString).decodeText(), 'model.u3d',
  'the associated file keeps its name')
const associatedStream = associatedDoc.context.lookup(
  associatedCopy.lookupMaybe(PDFName.of('EF'), PDFDict)?.get(PDFName.of('F')))
assert.ok(associatedStream instanceof PDFRawStream, 'the file of the annotation is copied')
assert.equal(new TextDecoder().decode(decodePDFRawStream(associatedStream).decode()),
  'the model of the source', 'the associated file keeps its content')

// The settings of a page are kept, so the page of the export is described the
// same way as the page of the source.
const settingsSource = await PDFDocument.create()
const settingsPage = settingsSource.addPage([200, 100])
const settingsFont = await settingsSource.embedFont(StandardFonts.Helvetica)
settingsPage.drawText('Page with settings', { x: 20, y: 85, size: 10, font: settingsFont })
settingsPage.node.set(PDFName.of('Tabs'), PDFName.of('S'))
settingsPage.node.set(PDFName.of('LastModified'), PDFString.of('D:20260101120000Z'))
settingsPage.node.set(PDFName.of('PZ'), PDFNumber.of(1.5))
settingsPage.node.set(PDFName.of('TemplateInstantiated'), PDFName.of('Slide'))
settingsPage.node.set(PDFName.of('PieceInfo'), settingsSource.context.obj({
  Type: 'PieceInfo',
  Private: settingsSource.context.obj({ Owner: PDFString.of('Example studio') }),
}))
settingsPage.node.set(PDFName.of('VP'), settingsSource.context.obj([
  settingsSource.context.obj({ Name: 'View', Rotate: 0, Zoom: 1.5 }),
]))
settingsPage.node.set(PDFName.of('SeparationInfo'), settingsSource.context.obj({
  Type: 'SeparationInfo',
  SeparationType: 'All',
}))
settingsPage.node.set(PDFName.of('PresSteps'), settingsSource.context.obj({ Entry: 'First' }))
const settingsBytes = await settingsSource.save()
const settingsResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(settingsBytes),
    fileName: 'settings.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
const settingsDoc = await loadPdf(settingsResult.blob)
const settingsPageNode = settingsDoc.getPages()[0].node
assert.equal(settingsPageNode.get(PDFName.of('Tabs'))?.toString(), '/S',
  'the tabs of the page are kept')
assert.equal(settingsPageNode.lookup(PDFName.of('LastModified'), PDFString).decodeText(),
  'D:20260101120000Z', 'the date of the page is kept')
assert.equal(settingsPageNode.get(PDFName.of('PZ'))?.toString(), '1.5',
  'the preferred zoom of the page is kept')
assert.equal(settingsPageNode.get(PDFName.of('TemplateInstantiated'))?.toString(), '/Slide',
  'the template of the page is kept')
assert.equal(settingsPageNode.lookupMaybe(PDFName.of('PieceInfo'), PDFDict)
  ?.lookupMaybe(PDFName.of('Private'), PDFDict)
  ?.lookup(PDFName.of('Owner'), PDFString).decodeText(), 'Example studio',
  'the private data of the page is kept')
const settingsViewport = settingsPageNode.lookupMaybe(PDFName.of('VP'), PDFArray)
assert.equal(settingsViewport?.size(), 1, 'the viewport of the page is kept')
assert.equal(settingsViewport?.lookupMaybe(0, PDFDict)?.get(PDFName.of('Zoom'))?.toString(),
  '1.5', 'the viewport keeps its zoom')
assert.equal(settingsPageNode.lookupMaybe(PDFName.of('SeparationInfo'), PDFDict)
  ?.get(PDFName.of('SeparationType'))?.toString(), '/All',
  'the separation information of the page is kept')
assert.equal(settingsPageNode.lookupMaybe(PDFName.of('PresSteps'), PDFDict)
  ?.get(PDFName.of('Entry'))?.toString(), '/First',
  'the steps of the page are kept')

// The boxes of a page tell a printer where the bleed, the trim and the art of
// the page are. They are moved onto the page of the export.
const boxSource = await PDFDocument.create()
const boxPage = boxSource.addPage([200, 100])
const boxFont = await boxSource.embedFont(StandardFonts.Helvetica)
boxPage.drawText('Page with boxes', { x: 20, y: 85, size: 10, font: boxFont })
boxPage.node.set(PDFName.of('CropBox'), boxSource.context.obj([10, 10, 190, 90]))
boxPage.node.set(PDFName.of('BleedBox'), boxSource.context.obj([5, 5, 195, 95]))
boxPage.node.set(PDFName.of('TrimBox'), boxSource.context.obj([12, 12, 188, 88]))
boxPage.node.set(PDFName.of('ArtBox'), boxSource.context.obj([20, 20, 180, 80]))
const boxBytes = await boxSource.save()
const boxResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(180, 80),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(boxBytes),
    fileName: 'boxes.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
const boxDoc = await loadPdf(boxResult.blob)
const boxPageNode = boxDoc.getPages()[0].node
assert.equal(boxPageNode.get(PDFName.of('MediaBox'))?.toString(), '[ 0 0 180 80 ]',
  'the page of the export shows the cut box of the source')
const boxBleed = boxPageNode.lookupMaybe(PDFName.of('BleedBox'), PDFArray)
assert.ok(boxBleed, 'the bleed box of the page is kept')
assert.deepEqual(boxBleed!.asArray().map(value => Number(value.toString())), [-5, -5, 185, 85],
  'the bleed box is moved onto the page of the export')
const boxTrim = boxPageNode.lookupMaybe(PDFName.of('TrimBox'), PDFArray)
assert.deepEqual(boxTrim?.asArray().map(value => Number(value.toString())), [2, 2, 178, 78],
  'the trim box is moved onto the page of the export')
const boxArt = boxPageNode.lookupMaybe(PDFName.of('ArtBox'), PDFArray)
assert.deepEqual(boxArt?.asArray().map(value => Number(value.toString())), [10, 10, 170, 70],
  'the art box is moved onto the page of the export')

// The XMP packet of the document and the version it was written for are kept.
const packetSource = await PDFDocument.create()
const packetPage = packetSource.addPage([200, 100])
const packetFont = await packetSource.embedFont(StandardFonts.Helvetica)
packetPage.drawText('Page with a packet', { x: 20, y: 85, size: 10, font: packetFont })
packetSource.catalog.set(PDFName.of('Metadata'), packetSource.context.register(
  packetSource.context.stream(new TextEncoder().encode('<x:xmpmeta><rdf/></x:xmpmeta>'), {
    Type: 'Metadata', Subtype: 'XML',
  })))
packetSource.catalog.set(PDFName.of('Version'), PDFString.of('2.0'))
const packetBytes = await packetSource.save()
const packetResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(packetBytes),
    fileName: 'packet.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
const packetDoc = await loadPdf(packetResult.blob)
const packetStream = packetDoc.context.lookup(packetDoc.catalog.get(PDFName.of('Metadata')))
assert.ok(packetStream instanceof PDFRawStream, 'the export keeps the packet of the document')
assert.match(new TextDecoder().decode(packetStream.getContents()), /<x:xmpmeta/,
  'the packet of the document keeps its content')
assert.equal(packetDoc.catalog.lookup(PDFName.of('Version'), PDFString).decodeText(), '2.0',
  'the export names the version of the document')

// The web-capture information and the thumbnail of a page are kept.
const spiderSource = await PDFDocument.create()
const spiderPage = spiderSource.addPage([200, 100])
const spiderFont = await spiderSource.embedFont(StandardFonts.Helvetica)
spiderPage.drawText('Captured page', { x: 20, y: 85, size: 10, font: spiderFont })
spiderPage.node.set(PDFName.of('Thumb'), spiderSource.context.obj({
  Width: 20, Height: 10, ColorSpace: 'DeviceGray', BitsPerComponent: 8,
}))
spiderSource.catalog.set(PDFName.of('SpiderInfo'), spiderSource.context.obj({
  Type: 'SpiderInfo',
  Fonts: spiderSource.context.obj([spiderSource.context.obj({
    Type: 'Font', Name: 'Body', FontFamily: 'Helvetica',
  })]),
}))
const spiderBytes = await spiderSource.save()
const spiderResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(spiderBytes),
    fileName: 'spider.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
const spiderDoc = await loadPdf(spiderResult.blob)
const spiderInfo = spiderDoc.catalog.lookupMaybe(PDFName.of('SpiderInfo'), PDFDict)
assert.ok(spiderInfo, 'the export keeps the web-capture information')
assert.equal(spiderInfo?.lookupMaybe(PDFName.of('Fonts'), PDFArray)?.size(), 1,
  'the web-capture information keeps its faces')
const spiderThumb = spiderDoc.getPages()[0].node.lookupMaybe(PDFName.of('Thumb'), PDFDict)
assert.ok(spiderThumb, 'the thumbnail of the page is kept')
assert.equal(spiderThumb?.get(PDFName.of('Width'))?.toString(), '20',
  'the thumbnail keeps its width')

// The portfolio of the document is kept, together with the files it holds.
const portfolioSource = await PDFDocument.create()
const portfolioPage = portfolioSource.addPage([200, 100])
const portfolioFont = await portfolioSource.embedFont(StandardFonts.Helvetica)
portfolioPage.drawText('Page with a portfolio', { x: 20, y: 85, size: 10, font: portfolioFont })
const portfolioFile = portfolioSource.context.flateStream(
  new TextEncoder().encode('the sheet of the source'), { Type: 'EmbeddedFile' })
portfolioSource.catalog.set(PDFName.of('Collection'), portfolioSource.context.register(
  portfolioSource.context.obj({
    Type: 'Collection',
    View: 'D',
    D: portfolioSource.context.register(portfolioSource.context.obj({
      Type: 'CollectionDetails', Name: PDFString.of('The collection'), Size: 1,
    })),
    Schema: portfolioSource.context.register(portfolioSource.context.obj({
      Type: 'CollectionSchema',
      Items: portfolioSource.context.obj([portfolioSource.context.register(
        portfolioSource.context.obj({
          Type: 'Filespec',
          N: PDFString.of('sheet.csv'),
          FS: portfolioSource.context.register(portfolioSource.context.obj({
            Type: 'Filespec', F: PDFString.of('sheet.csv'),
          })),
          EF: portfolioSource.context.obj({ F: portfolioSource.context.register(portfolioFile) }),
        }))]),
    })),
  })))
const portfolioBytes = await portfolioSource.save()
const portfolioResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(portfolioBytes),
    fileName: 'portfolio.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
const portfolioDoc = await loadPdf(portfolioResult.blob)
const portfolio = portfolioDoc.catalog.lookupMaybe(PDFName.of('Collection'), PDFDict)
assert.ok(portfolio, 'the export keeps the portfolio of the document')
assert.equal(portfolio?.get(PDFName.of('View'))?.toString(), '/D',
  'the portfolio keeps the way it is shown')
const portfolioDetails = portfolio?.lookupMaybe(PDFName.of('D'), PDFDict)
assert.equal(portfolioDetails?.lookup(PDFName.of('Name'), PDFString).decodeText(),
  'The collection', 'the portfolio keeps its details')
const portfolioSchema = portfolio?.lookupMaybe(PDFName.of('Schema'), PDFDict)
const portfolioItems = portfolioSchema?.lookupMaybe(PDFName.of('Items'), PDFArray)
assert.equal(portfolioItems?.size(), 1, 'the portfolio keeps its items')
const portfolioItem = portfolioDoc.context.lookup(portfolioItems!.get(0))
assert.ok(portfolioItem instanceof PDFDict, 'the item of the portfolio is a dictionary')
assert.equal(portfolioItem.lookup(PDFName.of('N'), PDFString).decodeText(), 'sheet.csv',
  'the item of the portfolio keeps its name')
const portfolioStream = portfolioDoc.context.lookup(
  portfolioItem.lookupMaybe(PDFName.of('EF'), PDFDict)?.get(PDFName.of('F')))
assert.ok(portfolioStream instanceof PDFRawStream, 'the file of the portfolio is copied')
assert.equal(new TextDecoder().decode(decodePDFRawStream(portfolioStream).decode()),
  'the sheet of the source', 'the file of the portfolio keeps its content')

// The transparency group, the XMP packet, the files and the scripts of a page
// are kept as well.
const groupSource = await PDFDocument.create()
const groupPage = groupSource.addPage([200, 100])
const groupFont = await groupSource.embedFont(StandardFonts.Helvetica)
groupPage.drawText('Page with a group', { x: 20, y: 85, size: 10, font: groupFont })
groupPage.node.set(PDFName.of('Group'), groupSource.context.obj({
  Type: 'Group', S: 'Transparency', CS: 'DeviceRGB', I: true, K: false,
}))
groupPage.node.set(PDFName.of('Metadata'), groupSource.context.register(
  groupSource.context.stream(new TextEncoder().encode('<x:xmpmeta/>'), {
    Type: 'Metadata', Subtype: 'XML',
  })))
const groupFile = groupSource.context.flateStream(
  new TextEncoder().encode('the model of the page'), { Type: 'EmbeddedFile' })
groupPage.node.set(PDFName.of('AF'), groupSource.context.obj([
  groupSource.context.register(groupSource.context.obj({
    Type: 'Filespec', F: PDFString.of('page.u3d'), UF: PDFString.of('page.u3d'),
    EF: { F: groupSource.context.register(groupFile) },
  })),
]))
groupPage.node.set(PDFName.of('AA'), groupSource.context.register(groupSource.context.obj({
  WC: groupSource.context.register(groupSource.context.obj({
    S: 'JavaScript', JS: groupSource.context.register(groupSource.context.stream(
      new TextEncoder().encode('app.alert("page");'), {})),
  })),
})))
const groupBytes = await groupSource.save()
const groupResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(groupBytes),
    fileName: 'group.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
const groupDoc = await loadPdf(groupResult.blob)
const groupNode = groupDoc.getPages()[0].node
const groupGroup = groupNode.lookupMaybe(PDFName.of('Group'), PDFDict)
assert.ok(groupGroup, 'the transparency group of the page is kept')
assert.equal(groupGroup?.get(PDFName.of('S'))?.toString(), '/Transparency',
  'the group keeps its kind')
assert.equal(groupGroup?.get(PDFName.of('CS'))?.toString(), '/DeviceRGB',
  'the group keeps its color space')
assert.equal(groupGroup?.get(PDFName.of('I'))?.toString(), 'true',
  'the group keeps its isolation')
const groupPacket = groupDoc.context.lookup(groupNode.get(PDFName.of('Metadata')))
assert.ok(groupPacket instanceof PDFRawStream, 'the XMP packet of the page is copied')
assert.match(new TextDecoder().decode(groupPacket.getContents()), /<x:xmpmeta/,
  'the XMP packet of the page keeps its content')
const groupFiles = groupNode.lookupMaybe(PDFName.of('AF'), PDFArray)
assert.equal(groupFiles?.size(), 1, 'the files of the page are kept')
const groupFileSpec = groupDoc.context.lookup(groupFiles!.get(0))
assert.ok(groupFileSpec instanceof PDFDict, 'the file of the page is a dictionary')
assert.equal(groupFileSpec.lookup(PDFName.of('UF'), PDFString).decodeText(), 'page.u3d',
  'the file of the page keeps its name')
assert.equal(groupNode.get(PDFName.of('AA')), undefined,
  'the scripts of the page are only kept when the user asks for them')

// The scripts of the page are kept when the user asks for them.
const groupScripted = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(groupBytes),
    fileName: 'group.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), formActions: true })
const groupScriptedDoc = await loadPdf(groupScripted.blob)
const groupActions = groupScriptedDoc.getPages()[0].node.lookupMaybe(PDFName.of('AA'), PDFDict)
assert.ok(groupActions, 'the export keeps the actions of the page')
const groupScript = groupScriptedDoc.context.lookup(
  groupActions?.lookupMaybe(PDFName.of('WC'), PDFDict)?.get(PDFName.of('JS')))
assert.ok(groupScript instanceof PDFRawStream, 'the script of the page is a stream')
assert.match(new TextDecoder().decode(decodePDFRawStream(groupScript).decode()), /app\.alert/,
  'the action of the page keeps its script')

// The media of a multimedia annotation belongs to the document, so it is listed
// with the embedded files and a reader finds it in the attachment panel.
const mediaSource = await PDFDocument.create()
const mediaPage = mediaSource.addPage([200, 100])
const mediaFont = await mediaSource.embedFont(StandardFonts.Helvetica)
mediaPage.drawText('Page with a model', { x: 20, y: 85, size: 10, font: mediaFont })
const mediaFile = mediaSource.context.flateStream(
  new TextEncoder().encode('the model of the source'), {
    Type: 'EmbeddedFile', Subtype: 'application#2Foctet-stream', Params: { Size: 18 },
  })
const mediaSpec = mediaSource.context.register(mediaSource.context.obj({
  Type: 'Filespec', F: PDFString.of('model.u3d'), UF: PDFString.of('model.u3d'),
  EF: { F: mediaSource.context.register(mediaFile) },
}))
mediaPage.node.addAnnot(mediaSource.context.register(mediaSource.context.obj({
  Type: 'Annot', Subtype: 'RichMedia', Rect: [20, 40, 80, 60], F: 4,
  RichMediaContent: { Assets: { Names: mediaSource.context.obj([PDFString.of('model.u3d'), mediaSpec]) } },
})))
const mediaBytes = await mediaSource.save()
const mediaResult = await documentToVectorPdf(makeDoc([makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    sourceUserUnit: 1,
  },
})], {
  pdfSource: {
    bytes: new Uint8Array(mediaBytes),
    fileName: 'media.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(mediaResult.attachments, 1, 'the media of the annotation is an embedded file')
const mediaDoc = await loadPdf(mediaResult.blob)
const mediaFiles = mediaDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  ?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
  ?.lookupMaybe(PDFName.of('Names'), PDFArray)
assert.equal(mediaFiles?.size() ?? 0, 2, 'the export lists the file of the document')
const mediaEntry = mediaFiles ? mediaDoc.context.lookup(mediaFiles.get(1)) : null
assert.ok(mediaEntry instanceof PDFDict, 'the file of the document is a dictionary')
const mediaStream = mediaEntry instanceof PDFDict
  ? mediaEntry.lookupMaybe(PDFName.of('EF'), PDFDict)?.lookupMaybe(PDFName.of('F'), PDFStream)
  : null
assert.ok(mediaStream instanceof PDFRawStream, 'the file of the document keeps its content')
assert.equal(Buffer.from(
  decodePDFRawStream(mediaStream as PDFRawStream).decode()).toString('latin1'),
  'the model of the source', 'the media of the annotation travels into the export')
// The annotation and the attachment panel name the same file, so the file is
// stored only once.
const mediaAnnots = mediaDoc.getPages()[0].node.Annots()
const mediaAnnot = mediaAnnots ? mediaDoc.context.lookup(mediaAnnots.get(0), PDFDict) : null
const mediaAssets = mediaAnnot?.lookupMaybe(PDFName.of('RichMediaContent'), PDFDict)
  ?.lookupMaybe(PDFName.of('Assets'), PDFDict)
  ?.lookupMaybe(PDFName.of('Names'), PDFArray)
const mediaAsset = mediaAssets ? mediaDoc.context.lookup(mediaAssets.get(1)) : null
assert.equal(mediaAsset, mediaEntry, 'the annotation and the attachment panel share the file')

// An annotation that the import did not recover and that has no appearance
// cannot be drawn, so the page keeps its image.
const caretSource = await PDFDocument.create()
const caretPage = caretSource.addPage([200, 100])
const caretFont = await caretSource.embedFont(StandardFonts.Helvetica)
caretPage.drawText('Page with a caret', { x: 20, y: 85, size: 10, font: caretFont })
caretPage.node.addAnnot(caretSource.context.register(caretSource.context.obj({
  Type: 'Annot', Subtype: 'Caret', Rect: [20, 40, 80, 60], F: 4,
})))
const caretBytes = await caretSource.save()
const caretSourcePdfId = 'caret-source'
const caretResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), caretSourcePdfId),
  makeLayer({
    kind: 'shape',
    name: 'Editor shape',
    visible: true,
    shape: makeShape({ shape: 'rect', x: 10, y: 10, w: 20, h: 20 }),
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(caretBytes),
    fileName: 'caret.pdf',
    sourcePdfId: caretSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(caretResult.sourcePages, 1,
  'a page with an unrecovered mark without an appearance keeps its content')
assert.equal(caretResult.carriedAnnotations, 1,
  'the unrecovered mark is written back as an annotation')
assert.equal(caretResult.rasterLayers, 0,
  'the page image is not needed when the mark is carried over')
assert.equal(caretResult.flattened, false, 'the page with the caret is not flattened')

// A rotated source page is written the way the source showed it.
const rotatedSource = await PDFDocument.create()
const rotatedPage = rotatedSource.addPage([200, 100])
rotatedPage.setRotation(degrees(90))
const rotatedFont = await rotatedSource.embedFont(StandardFonts.Helvetica)
rotatedPage.drawText('Rotated page content', {
  x: 20, y: 60, size: 12, font: rotatedFont,
})
const rotatedBytes = await rotatedSource.save()
const rotatedSourcePdfId = 'rotated-source'
const rotatedResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(100, 200),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), rotatedSourcePdfId),
], {
  pdfSource: {
    bytes: new Uint8Array(rotatedBytes),
    fileName: 'rotated.pdf',
    sourcePdfId: rotatedSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(rotatedResult.sourcePages, 1, 'a rotated page keeps the original content')
const rotatedDoc = await loadPdf(rotatedResult.blob)
assert.ok(Math.abs(rotatedDoc.getPages()[0].getWidth() - 100) < 0.01,
  'the rotated page keeps the width of the import')
assert.ok(Math.abs(rotatedDoc.getPages()[0].getHeight() - 200) < 0.01,
  'the rotated page keeps the height of the import')
const rotatedRun = (await extractedTextItems(rotatedResult.blob))
  .find(item => item.text.includes('Rotated page content'))
assert.ok(rotatedRun, 'the text of the rotated page is found in the export')
assert.ok(Math.abs(rotatedRun!.x - 60) < 0.5,
  `the text of the rotated page keeps its place (${rotatedRun!.x})`)
assert.ok(Math.abs(rotatedRun!.y - 180) < 0.5,
  `the text of the rotated page keeps its height (${rotatedRun!.y})`)

// A page with a link keeps the original content, and the link is written as a
// clickable annotation.
const linkContentSource = await PDFDocument.create()
const linkContentPage = linkContentSource.addPage([200, 100])
const linkContentFont = await linkContentSource.embedFont(StandardFonts.Helvetica)
linkContentPage.drawText('Page with a link', {
  x: 20, y: 60, size: 12, font: linkContentFont,
})
linkContentPage.node.addAnnot(linkContentSource.context.register(linkContentSource.context.obj({
  Type: 'Annot', Subtype: 'Link', Rect: [20, 60, 120, 80], F: 4, H: 'O',
  Contents: PDFString.of('Documentation link'), T: PDFString.of('Example'),
  NM: PDFString.of('documentation-link'), Subj: PDFString.of('Documentation'),
  QuadPoints: [
    25, 75, 60, 75, 25, 65, 60, 65,
    65, 75, 115, 75, 65, 65, 115, 65,
  ],
  A: { S: 'URI', URI: PDFString.of('https://example.com/docs') },
})))
const linkContentBytes = await linkContentSource.save()
const linkContentBlob = new Blob(
  [linkContentBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
const linkContentAnnotations = await pdfjsAnnotations(linkContentBlob)
const linkContentRecovered = pdfEditableLinkAnnotations(
  linkContentAnnotations as never, [1, 0, 0, -1, 0, 100], 200, 100, 1)
assert.equal(linkContentRecovered.length, 1, 'the link of the source is recovered')
assert.deepEqual(linkContentRecovered[0]?.metadata?.sourceQuadPoints, [
  25, 25, 60, 25, 25, 35, 60, 35,
  65, 25, 115, 25, 65, 35, 115, 35,
], 'the clickable quads of the link are recovered in page pixels')
assert.equal(linkContentRecovered[0]?.metadata?.sourceContents, 'Documentation link',
  'the comment of the link is recovered')
// PDF.js does not report the title of this link; the export reads it from the
// retained source bytes instead.
const linkContentSourcePdfId = 'link-content-source'
const linkContentResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), linkContentSourcePdfId),
  makeLayer({
    kind: 'shape',
    name: linkContentRecovered[0].name,
    visible: true,
    shape: makeShape(linkContentRecovered[0].shape ?? {}),
    pdfSource: {
      ...linkContentRecovered[0].metadata,
      sourcePdfId: linkContentSourcePdfId,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(linkContentBytes),
    fileName: 'link.pdf',
    sourcePdfId: linkContentSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(linkContentResult.sourcePages, 1,
  'a page with a link keeps the original content')
assert.equal(linkContentResult.linkAnnotations, 1,
  'the link of the page is written as an annotation')
const linkContentDoc = await loadPdf(linkContentResult.blob)
const linkContentAnnots = linkContentDoc.getPage(0).node.Annots()
const linkContentAnnot = linkContentAnnots
  ? linkContentDoc.context.lookup(linkContentAnnots.get(0), PDFDict)
  : undefined
assert.equal(linkContentAnnot?.lookupMaybe(PDFName.of('H'), PDFName)?.decodeText(), 'O',
  'the highlighting mode of the source link survives without painting the page')
assert.equal(linkContentAnnot?.lookupMaybe(PDFName.of('Contents'), PDFHexString)?.decodeText(),
  'Documentation link', 'the comment of the source link survives')
assert.equal(linkContentAnnot?.lookupMaybe(PDFName.of('T'), PDFHexString)?.decodeText(),
  'Example', 'the title of the source link survives')
assert.equal(linkContentAnnot?.lookupMaybe(PDFName.of('NM'), PDFString)?.decodeText(),
  'documentation-link', 'the unique name of the source link survives')
assert.equal(linkContentAnnot?.lookupMaybe(PDFName.of('Subj'), PDFString)?.decodeText(),
  'Documentation', 'the subject of the source link survives')
const linkContentQuads = linkContentAnnot?.lookupMaybe(PDFName.of('QuadPoints'), PDFArray)
assert.deepEqual(linkContentQuads?.asArray().map(value => Number(value.toString())), [
  25, 75, 60, 75, 25, 65, 60, 65,
  65, 75, 115, 75, 65, 65, 115, 65,
], 'the clickable quads of the source link survive in the user space of the export')
assert.match(await extractedText(linkContentResult.blob), /Page with a link/,
  'the text of a page with a link is selectable')

// The structure export writes the recovered structure, so it never uses the
// original content of the page.
const structureContentResult = await documentToVectorPdf(makeDoc(
  [contentPageImage, contentRecoveredText], {
    pdfSource: {
      bytes: new Uint8Array(contentBytes),
      fileName: 'content.pdf',
      sourcePdfId: contentSourcePdfId,
      pageCount: 1,
      importedPages: [0],
    },
  }), { ...options(), preferPdfStructure: true })
assert.equal(structureContentResult.sourcePages, 0,
  'the structure export does not write the original content')

// ---------- structure export replaces the imported page image ----------
const structurePageImage = makeLayer({
  kind: 'raster',
  name: 'PDF Page 1 · Visual reference',
  visible: true,
  canvas: fakeCanvas(200, 100),
  pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
})
const structureText = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Text: Recovered',
  visible: false,
  text: makeText({ content: 'Recovered structure text', x: 10, y: 20, fontSize: 12 }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'text',
    sourceObjectKey: 'pdf:p1:text:0', defaultHidden: true,
  },
})
const structureResult = await documentToVectorPdf(
  makeDoc([structurePageImage, structureText]), { ...options(), preferPdfStructure: true })
assert.equal(structureResult.flattened, false,
  'the recovered structure is written instead of the imported page image')
assert.equal(structureResult.textLayers, 1, 'the recovered text becomes real PDF text')
assert.equal(structureResult.rasterLayers, 0, 'the imported page image is not embedded')
const structureDoc = await loadPdf(structureResult.blob)
const structurePage = structureDoc.getPages()[0]
assert.equal(imageXObjectCount(structurePage), 0, 'the page image is not embedded as an image')
const structureContent = contentStream(structurePage)
assert.ok(!structureContent.includes('3 Tr'),
  'the recovered text is visible text, not an invisible overlay')
assert.match(await extractedText(structureResult.blob), /Recovered structure text/,
  'the recovered text is selectable in the structure export')

// A page without recovered structure keeps its image so nothing is lost.
const structureOnlyImage = await documentToVectorPdf(
  makeDoc([makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 2, visualReference: true },
  })]), { ...options(), preferPdfStructure: true })
assert.equal(structureOnlyImage.flattened, true,
  'a page without recovered structure keeps its image')
assert.equal(imageXObjectCount((await loadPdf(structureOnlyImage.blob)).getPages()[0]), 1,
  'the page image survives a structure export')

// A layer the user hid after the import stays hidden in a structure export.
const userHiddenText = makeLayer({
  kind: 'text',
  name: 'PDF P1 · Text: Hidden by the user',
  visible: false,
  text: makeText({ content: 'User hidden text', x: 10, y: 40, fontSize: 12 }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'text',
    sourceObjectKey: 'pdf:p1:text:1', defaultHidden: false,
    sourceCanvasRect: [10, 40, 100, 12],
  },
})
const userHiddenResult = await documentToVectorPdf(
  makeDoc([structurePageImage, structureText, userHiddenText]),
  { ...options(), preferPdfStructure: true })
assert.equal(userHiddenResult.textLayers, 1,
  'a layer the user hid is not written by a structure export')
assert.ok(!(await extractedText(userHiddenResult.blob)).includes('User hidden text'),
  'the hidden text stays out of the export')

// A multi-page import writes one PDF page per imported page, each with its
// own recovered structure.
const multiPageResult = await documentToVectorPdf(makeDoc([
  structurePageImage,
  structureText,
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: false,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 2, visualReference: true },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P2 · Text: Recovered',
    visible: false,
    text: makeText({ content: 'Second page text', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, editableObject: 'text',
      sourceObjectKey: 'pdf:p2:text:0', defaultHidden: true,
    },
  }),
]), { ...options(), preferPdfStructure: true })
assert.equal(multiPageResult.textLayers, 2, 'every imported page is written')
const multiPageDoc = await loadPdf(multiPageResult.blob)
assert.equal(multiPageDoc.getPageCount(), 2, 'the export has one page per imported page')
assert.match(await extractedText(multiPageResult.blob, 1), /Recovered structure text/)
assert.match(await extractedText(multiPageResult.blob, 2), /Second page text/)
assert.ok(!(await extractedText(multiPageResult.blob, 1)).includes('Second page text'),
  'the structure of another imported page is not stacked on the export')

// Without a structure export every imported page keeps its page image.
const multiPageImageResult = await documentToVectorPdf(makeDoc([
  structurePageImage,
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: false,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, defaultHidden: true,
    },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P2 · Text: Recovered',
    visible: false,
    text: makeText({ content: 'Second page text', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, editableObject: 'text',
      sourceObjectKey: 'pdf:p2:text:0', defaultHidden: true,
    },
  }),
]), options())
assert.equal(multiPageImageResult.flattened, false,
  'the imported pages are written as PDF pages')
const multiPageImageDoc = await loadPdf(multiPageImageResult.blob)
assert.equal(multiPageImageDoc.getPageCount(), 2, 'both imported pages are exported')
assert.equal(imageXObjectCount(multiPageImageDoc.getPages()[0]), 1,
  'the first page keeps its page image')
assert.equal(imageXObjectCount(multiPageImageDoc.getPages()[1]), 1,
  'the second page keeps its own page image')
assert.match(await extractedText(multiPageImageResult.blob, 2), /Second page text/,
  'the second page keeps its recovered text as an invisible text layer')

// Every imported page keeps its own size and raster scale.
const scaledPageResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
    },
  }),
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: false,
    canvas: fakeCanvas(100, 50),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, defaultHidden: true,
      rasterScale: 2,
    },
  }),
], { resolutionPpi: 72 }), { ...options() })
const scaledPageDoc = await loadPdf(scaledPageResult.blob)
assert.equal(scaledPageDoc.getPageCount(), 2, 'both pages are exported')
assert.deepEqual(scaledPageDoc.getPage(0).getSize(), { width: 200, height: 100 },
  'the first page keeps the size of its own raster scale')
assert.deepEqual(scaledPageDoc.getPage(1).getSize(), { width: 50, height: 25 },
  'the second page keeps the size of its own raster scale')

// A page image the user hid is left out of its page.
const userHiddenPageResult = await documentToVectorPdf(makeDoc([
  structurePageImage,
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: false,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, defaultHidden: false,
    },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P2 · Text: Recovered',
    visible: false,
    text: makeText({ content: 'Second page text', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, editableObject: 'text',
      sourceObjectKey: 'pdf:p2:text:0', defaultHidden: true,
    },
  }),
]), { ...options(), preferPdfStructure: true })
const userHiddenPageDoc = await loadPdf(userHiddenPageResult.blob)
assert.equal(userHiddenPageDoc.getPageCount(), 2, 'the page is still exported')
assert.equal(imageXObjectCount(userHiddenPageDoc.getPage(1)), 0,
  'a page image the user hid is not written back')

// Every page keeps its own optional-content groups, and the catalog lists
// the layers of all pages in one Layers panel.
const multiPageGroupResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'shape', name: 'Page 1 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1 },
  }),
  makeLayer({
    kind: 'shape', name: 'Page 2 shape', shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 2 },
  }),
]), options())
assert.equal(multiPageGroupResult.layerGroups, 2, 'each page contributes its own layer group')
const multiPageGroupDoc = await loadPdf(multiPageGroupResult.blob)
assert.equal(multiPageGroupDoc.getPageCount(), 2)
const multiPageOcgs = multiPageGroupDoc.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
  ?.lookupMaybe(PDFName.of('OCGs'), PDFArray)
assert.equal(multiPageOcgs?.size(), 2, 'the catalog lists the layers of every page')
for (const page of multiPageGroupDoc.getPages()) {
  const properties = page.node.normalizedEntries().Resources
    .lookupMaybe(PDFName.of('Properties'), PDFDict)
  assert.equal(properties?.entries().length, 1,
    'each page maps its own layer group in its resources')
}
assert.deepEqual(await pdfjsLayerNames(multiPageGroupResult.blob),
  ['Page 1 shape', 'Page 2 shape'],
  'the Layers panel shows the layers of every exported page')

// A fallback of a multi-page import keeps every imported page: each page is
// flattened on its own and keeps its own recovered text.
const flattenCalls: Array<{ layers: readonly Layer[]; width: number; height: number }> = []
const multiPageFallbackResult = await documentToVectorPdf(makeDoc([
  structurePageImage,
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Text: Recovered',
    visible: false,
    text: makeText({ content: 'First page words', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'text',
      sourceObjectKey: 'pdf:p1:text:0', defaultHidden: true,
    },
  }),
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: false,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, defaultHidden: true,
    },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P2 · Text: Recovered',
    visible: false,
    text: makeText({ content: 'Second page words', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, editableObject: 'text',
      sourceObjectKey: 'pdf:p2:text:0', defaultHidden: true,
    },
  }),
], { channelTarget: 'r' }), {
  ...options(),
  flattenPage: (layers, width, height) => {
    flattenCalls.push({ layers, width, height })
    return fakeCanvas(width, height)
  },
})
assert.equal(multiPageFallbackResult.flattened, true, 'the fallback flattens the pages')
assert.equal(multiPageFallbackResult.pages, 2, 'the fallback keeps every imported page')
assert.equal(flattenCalls.length, 2, 'every imported page is flattened on its own')
assert.ok(flattenCalls[1]?.layers.some(layer =>
  layer.pdfSource?.visualReference === true && layer.visible),
  'a page image the import hid is still drawn on its own page')
const multiPageFallbackDoc = await loadPdf(multiPageFallbackResult.blob)
assert.equal(multiPageFallbackDoc.getPageCount(), 2, 'the flattened export has both pages')
assert.equal(imageXObjectCount(multiPageFallbackDoc.getPage(0)), 1,
  'the first flattened page keeps its image')
assert.equal(imageXObjectCount(multiPageFallbackDoc.getPage(1)), 1,
  'the second flattened page keeps its image')
assert.match(await extractedText(multiPageFallbackResult.blob, 1), /First page words/,
  'the first flattened page keeps its recovered text searchable')
assert.match(await extractedText(multiPageFallbackResult.blob, 2), /Second page words/,
  'the second flattened page keeps its recovered text searchable')

// A page that carries something PDF cannot write is rasterized on its own: the
// other pages of the document keep their structure.
const twoPageSource = await PDFDocument.create()
const twoPageFirst = twoPageSource.addPage([200, 100])
const twoPageSecond = twoPageSource.addPage([200, 100])
const twoPageFont = await twoPageSource.embedFont(StandardFonts.Helvetica)
twoPageFirst.drawText('First page text', { x: 10, y: 40, size: 12, font: twoPageFont })
twoPageSecond.drawText('Second page text', { x: 10, y: 40, size: 12, font: twoPageFont })
const twoPageBytes = await twoPageSource.save()
const twoPageSourcePdfId = 'two-page-source'
const perPageResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }), twoPageSourcePdfId, 1),
  makeLayer({
    kind: 'adjustment',
    name: 'Curves 1',
    visible: true,
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, sourcePdfId: twoPageSourcePdfId },
  }),
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: false,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, defaultHidden: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }), twoPageSourcePdfId, 2),
], {
  pdfSource: {
    bytes: new Uint8Array(twoPageBytes),
    fileName: 'two-pages.pdf',
    sourcePdfId: twoPageSourcePdfId,
    pageCount: 2,
    importedPages: [0, 1],
  },
}), {
  ...options(),
  flattenPage: (layers, width, height) => fakeCanvas(width, height),
})
assert.equal(perPageResult.flattened, false,
  'one page that cannot be written does not flatten the document')
assert.equal(perPageResult.pages, 2, 'every imported page is written')
assert.equal(perPageResult.rasterLayers, 1, 'only the changed page is rasterized')
const perPageDoc = await loadPdf(perPageResult.blob)
assert.equal(perPageDoc.getPageCount(), 2)
assert.equal(imageXObjectCount(perPageDoc.getPage(0)), 1,
  'the page with the adjustment is a picture')
assert.equal(imageXObjectCount(perPageDoc.getPage(1)), 0,
  'the other page keeps the original content of the source')
assert.match(await extractedText(perPageResult.blob, 2), /Second page text/,
  'the page that kept its structure keeps its real text')

// A page that is written as a picture keeps its objects: a comment stays a real
// annotation and a control stays a real field. Their mark is already part of
// the picture, so their appearance is emptied and the mark is not painted a
// second time.
const objectSource = await PDFDocument.create()
const objectFirst = objectSource.addPage([200, 100])
const objectSecond = objectSource.addPage([200, 100])
const objectFont = await objectSource.embedFont(StandardFonts.Helvetica)
objectFirst.drawText('First page text', { x: 10, y: 85, size: 10, font: objectFont })
objectSecond.drawText('Second page text', { x: 10, y: 40, size: 12, font: objectFont })
const objectField = objectSource.getForm().createTextField('customer name')
objectField.addToPage(objectFirst, { x: 20, y: 60, width: 120, height: 20 })
objectField.setText('Ada Lovelace')
const objectHighlight = objectSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [20, 40, 120, 52],
  QuadPoints: [20, 52, 120, 52, 20, 40, 120, 40],
  Contents: PDFHexString.fromText('Important'),
  T: PDFHexString.fromText('Reviewer'),
  C: [1, 1, 0],
})
const objectHighlightRef = objectSource.context.register(objectHighlight)
objectFirst.node.addAnnot(objectHighlightRef)
// A multimedia annotation has no editable form in the editor, so it is carried
// into the export as an annotation of its own.
objectFirst.node.addAnnot(objectSource.context.register(objectSource.context.obj({
  Type: 'Annot', Subtype: 'RichMedia', Rect: [20, 20, 60, 36], F: 4,
  AP: { N: objectSource.context.register(objectSource.context.flateStream(
    new TextEncoder().encode('1 0 0 rg 0 0 40 16 re f'),
    { Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: [0, 0, 40, 16], Resources: {} })) },
})))
const objectBytes = await objectSource.save()
// The import keeps the rectangle of the widget in the points of the source and
// in the pixels of the rendered page.
const objectRect = objectField.acroField.getWidgets()[0].getRectangle()
const objectPdfRect = [
  objectRect.x, objectRect.y,
  objectRect.x + objectRect.width, objectRect.y + objectRect.height,
]
const objectCanvasRect = [
  objectRect.x, 100 - (objectRect.y + objectRect.height),
  objectRect.width, objectRect.height,
]
const objectSourcePdfId = 'object-source'
// The control of the source is recovered by the import, so every export of
// this document has to account for it. A form control is semantic state, so an
// export that drops it without a deletion record fails closed.
const makeObjectWidgetLayer = (sourcePdfId: string) => makeLayer({
  id: `object-widget-${sourcePdfId}`,
  kind: 'text',
  name: 'PDF P1 · Field: customer name',
  visible: false,
  text: makeText({ content: 'Ada Lovelace', x: 22, y: 22, fontSize: 14 }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formText',
    sourceObjectKey: 'pdf:p1:widget:0', sourceFieldName: 'customer name',
    sourceText: 'Ada Lovelace', sourceWidgetRect: objectCanvasRect,
    sourcePdfRect: objectPdfRect, defaultHidden: true,
    sourcePdfId,
  },
})
const objectWidgetLayer = makeObjectWidgetLayer(objectSourcePdfId)
/**
 * A visual reference of one page of the shared object source.
 *
 * A document that owns an imported page keeps a layer for that page, so the
 * export writes one page group per owned page.
 */
const makeObjectPageLayer = (pageNumber: number, sourcePdfId: string) => makeLayer({
  id: `object-page-${pageNumber}-${sourcePdfId}`,
  kind: 'raster',
  name: `PDF Page ${pageNumber} · Visual reference`,
  visible: false,
  canvas: fakeCanvas(200, 100),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber, visualReference: true,
    rasterScale: 1, sourceUserUnit: 1, defaultHidden: true, sourcePdfId,
  },
})
const objectResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }), objectSourcePdfId, 1),
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Highlight: Important',
    visible: false,
    shape: makeShape({
      shape: 'rect', x: 20, y: 48, w: 100, h: 12,
      fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
      sourceObjectKey: 'pdf:p1:annot:0:0', sourceAnnotationSubtype: 'Highlight',
      sourceWidgetRect: [20, 48, 100, 12], sourcePdfRect: [20, 40, 120, 52],
      sourceColor: '#ffff00', sourceContents: 'Important', sourceTitle: 'Reviewer',
      defaultHidden: true, sourcePdfId: objectSourcePdfId,
    },
  }),
  objectWidgetLayer,
  makeLayer({
    kind: 'adjustment',
    name: 'Curves 1',
    visible: true,
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, sourcePdfId: objectSourcePdfId },
  }),
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: false,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, defaultHidden: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }), objectSourcePdfId, 2),
], {
  pdfSource: {
    bytes: new Uint8Array(objectBytes),
    fileName: 'objects.pdf',
    sourcePdfId: objectSourcePdfId,
    pageCount: 2,
    importedPages: [0, 1],
  },
}), {
  ...options(),
  textFields: true,
  flattenPage: (layers, width, height) => fakeCanvas(width, height),
})
assert.equal(objectResult.flattened, false,
  'the page with the adjustment does not flatten the document')
assert.equal(objectResult.rasterLayers, 1, 'only the changed page is a picture')
assert.equal(objectResult.markupAnnotations, 1,
  'the comment of the page stays a real annotation')
assert.equal(objectResult.textFields, 1,
  'the control of the page stays a real field')
assert.equal(objectResult.carriedAnnotations, 1,
  'the annotation the editor cannot edit stays an annotation of the page')
const objectDoc = await loadPdf(objectResult.blob)
const objectAnnots = objectDoc.getPage(0).node.Annots()
assert.ok(objectAnnots, 'the page carries its annotations')
const objectDicts = objectAnnots!.asArray().map(entry =>
  entry instanceof PDFDict ? entry : objectDoc.context.lookup(entry))
const objectHighlightDict = objectDicts.find(dict =>
  dict instanceof PDFDict && dict.get(PDFName.of('Subtype'))?.toString() === '/Highlight')
assert.ok(objectHighlightDict instanceof PDFDict, 'the highlight is an annotation of the page')
assert.equal(objectHighlightDict.lookupMaybe(PDFName.of('Contents'), PDFHexString)?.decodeText(),
  'Important', 'the comment of the highlight survives')
const objectHighlightNormal = objectHighlightDict
  .lookupMaybe(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N'))
const objectHighlightStream = objectHighlightNormal
  ? objectDoc.context.lookup(objectHighlightNormal) : null
assert.ok(objectHighlightStream instanceof PDFRawStream,
  'the highlight has an appearance')
assert.equal(Buffer.from(
  decodePDFRawStream(objectHighlightStream as PDFRawStream).decode()).toString('latin1').trim(), '',
  'the highlight does not paint its mark a second time')
const objectFieldExport = objectDoc.getForm().getTextField('customer name')
assert.equal(objectFieldExport.getText(), 'Ada Lovelace',
  'the control of the page keeps its value')
const objectWidget = objectFieldExport.acroField.getWidgets()[0]
const objectWidgetNormal = objectWidget.dict.lookupMaybe(PDFName.of('AP'), PDFDict)
  ?.get(PDFName.of('N'))
const objectWidgetStream = objectWidgetNormal
  ? objectDoc.context.lookup(objectWidgetNormal) : null
assert.ok(objectWidgetStream instanceof PDFRawStream,
  'the control has an appearance')
assert.equal(Buffer.from(
  decodePDFRawStream(objectWidgetStream as PDFRawStream).decode()).toString('latin1').trim(), '',
  'the control does not paint its mark a second time')
const objectText = await extractedText(objectResult.blob, 1)
assert.match(objectText, /Ada Lovelace/,
  'the words of the control stay searchable')
assert.equal(objectText.match(/Ada Lovelace/g)?.length, 1,
  'the words of the control are written once')
// The annotation the editor cannot edit is written onto the picture of the
// page as well. The picture shows its mark already, so its appearance is
// emptied and the mark is not painted a second time.
const objectMediaDict = objectDicts.find(dict =>
  dict instanceof PDFDict && dict.get(PDFName.of('Subtype'))?.toString() === '/RichMedia')
assert.ok(objectMediaDict instanceof PDFDict,
  'the multimedia annotation is an annotation of the page')
const objectMediaNormal = objectMediaDict
  .lookupMaybe(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N'))
const objectMediaStream = objectMediaNormal ? objectDoc.context.lookup(objectMediaNormal) : null
assert.ok(objectMediaStream instanceof PDFRawStream, 'the annotation keeps an appearance')
assert.equal(Buffer.from(
  decodePDFRawStream(objectMediaStream as PDFRawStream).decode()).toString('latin1').trim(), '',
  'the annotation does not paint its mark a second time')

// The words of the editor stay copyable when a page has to be written as a
// picture: the picture carries them as pixels, so they are written again as
// invisible text.
const editorTextResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'raster', name: 'Background', canvas: fakeCanvas(200, 100) }),
  makeLayer({
    kind: 'text', name: 'Caption',
    text: makeText({ content: 'Editor words', x: 10, y: 20, fontSize: 12 }),
  }),
  makeLayer({ kind: 'adjustment', name: 'Curves 1' }),
]), {
  ...options(),
  flattenPage: (layers, width, height) => fakeCanvas(width, height),
})
assert.equal(editorTextResult.flattened, true, 'the page is written as a picture')
assert.match(await extractedText(editorTextResult.blob), /Editor words/,
  'the words of the editor stay copyable in a picture')

// The same holds for a page that is rasterized on its own: the other pages of
// the document keep their structure.
const editorPageResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }),
  objectWidgetLayer,
  makeLayer({
    kind: 'text', name: 'Caption',
    text: makeText({ content: 'Editor words', x: 10, y: 20, fontSize: 12 }),
  }),
  makeLayer({
    kind: 'adjustment', name: 'Curves 1', visible: true,
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1 },
  }),
  makeLayer({
    kind: 'shape', name: 'PDF Page 2 · Shape',
    shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 2 },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(objectBytes),
    fileName: 'objects.pdf',
    sourcePdfId: objectSourcePdfId,
    pageCount: 2,
    importedPages: [0, 1],
  },
}), {
  ...options(),
  flattenPage: (layers, width, height) => fakeCanvas(width, height),
})
assert.equal(editorPageResult.flattened, false,
  'one page that cannot be written does not flatten the document')
assert.equal(editorPageResult.rasterLayers, 1, 'only the changed page is a picture')
assert.match(await extractedText(editorPageResult.blob, 1), /Editor words/,
  'the words of the editor stay copyable in the picture of a page')

// The non-separable PDF blend modes stay structured instead of flattening.
for (const mode of ['hue', 'saturation', 'color', 'luminosity'] as const) {
  const blendResult = await documentToVectorPdf(makeDoc([
    makeLayer({
      kind: 'shape',
      shape: makeShape({ stroke: null, strokeWidth: 0 }),
      blendMode: mode,
    }),
  ]), options())
  assert.equal(blendResult.flattened, false, `${mode} keeps the page structured`)
  assert.equal(blendResult.vectorLayers, 1, `${mode} stays a native vector path`)
  const blendPage = (await loadPdf(blendResult.blob)).getPages()[0]
  const blendStates = blendPage.node.normalizedEntries().Resources
    .lookupMaybe(PDFName.of('ExtGState'), PDFDict)
  const blendNames = blendStates
    ? blendStates.entries().map(([, value]) => value.toString())
    : []
  assert.ok(blendNames.some(name => name.includes(`/${mode[0].toUpperCase()}${mode.slice(1)}`)),
    `${mode} is written as a PDF blend mode`)
}

// Import-hidden recovered structure remains available to a structure export.
// An explicit user hide clears that import marker and removes the structure.
const importHiddenTextResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text', name: 'PDF P1 · Hidden text',
    visible: false,
    text: makeText({ content: 'Import hidden structure', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'text',
      defaultHidden: true,
    },
  }),
]), { ...options(), preferPdfStructure: true })
assert.equal(importHiddenTextResult.textLayers, 1,
  'import-hidden recovered text is available to a structure export')
assert.match(await extractedText(importHiddenTextResult.blob), /Import hidden structure/)

const explicitlyHiddenTextResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 1, visualReference: true },
  }),
  makeLayer({
    kind: 'text', name: 'PDF P1 · Explicitly hidden text',
    visible: false,
    text: makeText({ content: 'Explicit hidden structure', x: 10, y: 20, fontSize: 12 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'text',
      defaultHidden: false, sourceCanvasRect: [10, 20, 100, 12],
    },
  }),
]), { ...options(), preferPdfStructure: true })
assert.doesNotMatch(await extractedText(explicitlyHiddenTextResult.blob), /Explicit hidden structure/,
  'an explicitly hidden recovered layer is not restored by a structure export')

// ---------- hidden/artboard-excluded shapes do not keep a page vector ----------
const hiddenResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'shape', shape: makeShape(), visible: false }),
]), options())
assert.equal(hiddenResult.flattened, true)
assert.match(hiddenResult.reason ?? '', /no visible layer/)

const artboardResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'shape', shape: makeShape(), artboardId: 'other' }),
], { activeArtboardId: 'current' }), options())
assert.equal(artboardResult.flattened, true)
assert.match(artboardResult.reason ?? '', /no visible layer/)

// An explicit artboard inclusion list is the same filter in the Pages tree and
// in the exporter. Both layers are shared; only the included one is written.
const includedArtboardLayer = makeLayer({
  id: 'included-artboard-layer', kind: 'shape', name: 'Included artboard layer',
  shape: makeShape(),
})
const excludedArtboardLayer = makeLayer({
  id: 'excluded-artboard-layer', kind: 'shape', name: 'Excluded artboard layer',
  shape: makeShape({ fill: '#00ff00', stroke: null }),
})
const includedArtboardResult = await documentToVectorPdf(makeDoc([
  includedArtboardLayer,
  excludedArtboardLayer,
], {
  artboards: [{
    id: 'active-board', name: 'Active board', x: 0, y: 0, width: 200, height: 100,
    visibleLayerIds: [includedArtboardLayer.id],
  }],
  activeArtboardId: 'active-board',
}), options())
assert.equal(includedArtboardResult.flattened, false)
assert.equal(includedArtboardResult.vectorLayers, 1,
  'the active artboard exports only its included vector layer')
assert.deepEqual(await pdfjsLayerNames(includedArtboardResult.blob),
  ['Included artboard layer'],
  'the excluded shared layer is absent from the exported layer groups')

// PDF source pages are grouped before the active artboard is applied. The
// excluded visual reference still supplies the source page's canvas size and
// raster scale.
const scopedSourceResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    id: 'scoped-visual-reference', kind: 'raster', name: 'PDF Page 2 · Visual reference',
    canvas: fakeCanvas(300, 150),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true,
      rasterScale: 2, sourceUserUnit: 1,
    },
  }),
  makeLayer({
    id: 'scoped-source-shape', kind: 'shape', name: 'PDF Page 2 · Shape',
    shape: makeShape(),
    pdfSource: { sourceFormat: 'pdf', pageNumber: 2 },
  }),
], {
  artboards: [{
    id: 'scoped-board', name: 'Scoped board', x: 0, y: 0, width: 200, height: 100,
    visibleLayerIds: ['scoped-source-shape'],
  }],
  activeArtboardId: 'scoped-board',
}), options())
assert.equal(scopedSourceResult.pages, 1)
assert.equal(scopedSourceResult.vectorLayers, 1)
assert.deepEqual((await loadPdf(scopedSourceResult.blob)).getPage(0).getSize(),
  { width: 150, height: 75 },
  'the excluded visual reference still supplies PDF source-page geometry')

// A layer copied from another PDF keeps its provenance in the editor, but its
// source identity must not let it match a same-named field in the destination
// PDF. The foreign layer becomes ordinary editor text for this export.
const foreignFieldResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    id: 'foreign-field', kind: 'text', name: 'Foreign field',
    text: makeText({ content: 'Ada Lovelace', x: 22, y: 22, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formText',
      sourceObjectKey: 'pdf:p1:widget:foreign', sourceFieldName: 'customer name',
      sourceText: 'Ada Lovelace', sourceWidgetRect: objectCanvasRect,
      sourcePdfRect: objectPdfRect, defaultHidden: true, sourcePdfId: 'foreign',
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(objectBytes),
    fileName: 'objects.pdf',
    sourcePdfId: 'destination',
    pageCount: 2,
    // The document owns no imported page of this PDF: every layer of it is
    // foreign. The export therefore writes the foreign layer as ordinary
    // artwork instead of matching it against the fields of the destination.
    importedPages: [],
  },
}), {
  ...options(),
  textFields: true,
})
assert.equal(foreignFieldResult.textFields, 1,
  'a foreign PDF layer remains ordinary editable text when fields are enabled')
assert.equal(foreignFieldResult.textLayers, 1,
  'a foreign PDF layer remains ordinary editable text')
const foreignFieldDoc = await loadPdf(foreignFieldResult.blob)
assert.equal(foreignFieldDoc.getForm().getFields().some(field =>
  field.getName() === 'customer name'), false,
  'the destination PDF field is not attached to foreign provenance')

// An active artboard may omit a recovered annotation. The original source
// content cannot be selectively removed, and the omitted annotation must not
// be carried back as an unplaced object. An unrelated, unrecovered annotation
// is still carried normally.
const excludedRecoveredResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    id: 'excluded-reference', kind: 'raster', name: 'PDF Page 1 · Visual reference',
    visible: true, canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1, sourcePdfId: 'destination',
    },
  }),
  makeLayer({
    id: 'included-marker', kind: 'shape', name: 'Included marker',
    shape: makeShape(),
  }),
  makeObjectWidgetLayer('destination'),
  makeLayer({
    id: 'second-reference', kind: 'raster', name: 'PDF Page 2 · Visual reference',
    visible: false, canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1, defaultHidden: true, sourcePdfId: 'destination',
    },
  }),
  makeLayer({
    id: 'excluded-highlight', kind: 'shape', name: 'PDF P1 · Highlight: Important',
    visible: false,
    shape: makeShape({
      shape: 'rect', x: 20, y: 48, w: 100, h: 12,
      fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
      sourceObjectKey: 'pdf:p1:annot:0:0', sourceAnnotationSubtype: 'Highlight',
      sourceWidgetRect: [20, 48, 100, 12], sourcePdfRect: [20, 40, 120, 52],
      sourceColor: '#ffff00', sourceContents: 'Important', sourceTitle: 'Reviewer',
      defaultHidden: true, sourcePdfId: 'destination',
    },
  }),
], {
  artboards: [{
    id: 'annotation-board', name: 'Annotation board', x: 0, y: 0, width: 200, height: 100,
    visibleLayerIds: ['excluded-reference', 'included-marker'],
  }],
  activeArtboardId: 'annotation-board',
  pdfSource: {
    bytes: new Uint8Array(objectBytes),
    fileName: 'objects.pdf',
    sourcePdfId: 'destination',
    pageCount: 2,
    importedPages: [0, 1],
  },
}), options())
assert.equal(excludedRecoveredResult.carriedAnnotations, 1,
  'only the genuinely unrecovered source annotation is carried')
const excludedRecoveredDoc = await loadPdf(excludedRecoveredResult.blob)
const excludedRecoveredAnnots = excludedRecoveredDoc.getPage(0).node.Annots()
assert.ok(excludedRecoveredAnnots, 'the output page has annotations')
const excludedRecoveredDicts = excludedRecoveredAnnots!.asArray().map(entry =>
  entry instanceof PDFDict ? entry : excludedRecoveredDoc.context.lookup(entry))
assert.equal(excludedRecoveredDicts.some(dict =>
  dict instanceof PDFDict && dict.get(PDFName.of('Subtype'))?.toString() === '/Highlight'), false,
  'the excluded recovered annotation is not carried back')
assert.equal(excludedRecoveredDicts.some(dict =>
  dict instanceof PDFDict && dict.get(PDFName.of('Subtype'))?.toString() === '/RichMedia'), true,
  'an unrelated unrecovered annotation is still carried')

// ---------- the structure tree of an imported PDF is copied into the export ----------
const taggedSource = await PDFDocument.create()
const taggedPage = taggedSource.addPage([200, 100])
const taggedFont = await taggedSource.embedFont(StandardFonts.Helvetica)
// The name of the font resource is fixed, so the marked content can use it.
taggedPage.node.setFontDictionary(PDFName.of('F1'), taggedFont.ref)
// The content of a tagged page holds marked content with a number.
const markedContent = [
  '/P <</MCID 0>> BDC',
  'BT /F1 12 Tf 20 60 Td (Tagged heading) Tj ET',
  'EMC',
  '/P <</MCID 1>> BDC',
  'BT /F1 12 Tf 20 30 Td (Tagged paragraph) Tj ET',
  'EMC',
].join('\n')
const markedStream = taggedSource.context.flateStream(
  new TextEncoder().encode(markedContent), {})
taggedPage.node.set(PDFName.of('Contents'),
  taggedSource.context.obj([taggedSource.context.register(markedStream)]))
const taggedHeading = taggedSource.context.obj({
  Type: 'StructElem', S: 'H1', T: PDFString.of('Heading'), Pg: taggedPage.ref,
  K: taggedSource.context.obj([0]),
})
const taggedHeadingRef = taggedSource.context.register(taggedHeading)
const taggedParagraph = taggedSource.context.obj({
  Type: 'StructElem', S: 'P', T: PDFString.of('Paragraph'), Pg: taggedPage.ref,
  K: taggedSource.context.obj([1]),
})
const taggedParagraphRef = taggedSource.context.register(taggedParagraph)
const taggedDocument = taggedSource.context.obj({
  Type: 'StructElem', S: 'Document',
  K: taggedSource.context.obj([taggedHeadingRef, taggedParagraphRef]),
})
const taggedDocumentRef = taggedSource.context.register(taggedDocument)
taggedSource.catalog.set(PDFName.of('StructTreeRoot'), taggedSource.context.register(
  taggedSource.context.obj({
    Type: 'StructTreeRoot',
    K: taggedSource.context.obj([taggedDocumentRef]),
    ParentTree: taggedSource.context.register(taggedSource.context.obj({
      Nums: taggedSource.context.obj([
        0, taggedSource.context.obj([taggedHeadingRef, taggedParagraphRef]),
      ]),
    })),
  })))
taggedSource.catalog.set(PDFName.of('MarkInfo'), taggedSource.context.obj({ Marked: true }))
taggedPage.node.set(PDFName.of('StructParents'), taggedSource.context.obj(0))
const taggedBytes = await taggedSource.save()
const taggedSourcePdfId = 'tagged-source'

const taggedResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), taggedSourcePdfId),
], {
  pdfSource: {
    bytes: new Uint8Array(taggedBytes),
    fileName: 'tagged.pdf',
    sourcePdfId: taggedSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(taggedResult.flattened, false, 'a tagged page is written from the original content')
assert.equal(taggedResult.sourcePages, 1, 'the tagged page keeps its original content')
assert.equal(taggedResult.structureElements, 3,
  'the elements of the structure tree are copied')
assert.equal(taggedResult.structurePages, 1, 'the page keeps its structure')
assert.match(await extractedText(taggedResult.blob), /Tagged heading/,
  'the text of the tagged page is still selectable')

const taggedDoc = await loadPdf(taggedResult.blob)
const taggedRoot = taggedDoc.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)
assert.ok(taggedRoot, 'the export carries the structure tree')
assert.equal(taggedDoc.catalog.lookupMaybe(PDFName.of('MarkInfo'), PDFDict)
  ?.lookup(PDFName.of('Marked'))?.toString(), 'true', 'the export is a marked document')
const taggedRootKids = taggedRoot.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(taggedRootKids?.size(), 1, 'the tree keeps its document element')
const taggedDocumentElement = taggedDoc.context.lookup(taggedRootKids!.get(0))
assert.ok(taggedDocumentElement instanceof PDFDict, 'the document element is a dictionary')
assert.equal(taggedDocumentElement.lookup(PDFName.of('S'))?.toString(), '/Document',
  'the document element keeps its role')
const taggedElementKids = taggedDocumentElement.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(taggedElementKids?.size(), 2, 'the document element keeps its children')
const taggedHeadingElement = taggedDoc.context.lookup(taggedElementKids!.get(0))
assert.ok(taggedHeadingElement instanceof PDFDict, 'the heading is a dictionary')
assert.equal(taggedHeadingElement.lookup(PDFName.of('S'))?.toString(), '/H1',
  'the heading keeps its role')
assert.equal(taggedHeadingElement.lookup(PDFName.of('T'))?.toString(), '(Heading)',
  'the heading keeps its title')
assert.equal(taggedHeadingElement.get(PDFName.of('Pg'))?.toString(),
  taggedDoc.getPages()[0].ref.toString(), 'the heading points at the page of the export')
const taggedMarkedKids = taggedHeadingElement.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(taggedMarkedKids?.size(), 1, 'the heading keeps its marked content')
assert.equal(taggedMarkedKids!.get(0).toString(), '0',
  'the marked content keeps its number')
assert.equal(taggedHeadingElement.get(PDFName.of('P'))?.toString(),
  taggedRootKids!.get(0).toString(), 'the heading points at its parent')
const taggedParentTree = taggedRoot.lookupMaybe(PDFName.of('ParentTree'), PDFDict)
assert.ok(taggedParentTree, 'the export carries the parent tree')
const taggedNums = taggedParentTree.lookupMaybe(PDFName.of('Nums'), PDFArray)
assert.equal(taggedNums?.size(), 2, 'the parent tree holds the page')
const taggedTreeArray = taggedDoc.context.lookup(taggedNums!.get(1))
assert.ok(taggedTreeArray instanceof PDFArray, 'the parent tree entry is a list')
assert.equal(taggedTreeArray.size(), 2, 'the parent tree holds every marked content')
assert.equal(taggedDoc.context.lookup(taggedTreeArray.get(0)), taggedHeadingElement,
  'the parent tree points at the element of the marked content')
assert.equal(taggedDoc.getPages()[0].node.get(PDFName.of('StructParents'))?.toString(), '0',
  'the page points at its entry of the parent tree')
const taggedForms = formXObjects(taggedDoc.getPages()[0])
assert.equal(taggedForms.length, 1, 'the tagged page keeps its content')
const taggedFormText = new TextDecoder('latin1').decode(
  decodePDFRawStream(taggedForms[0]).decode())
assert.match(taggedFormText, /\/MCID 0/, 'the marked content of the source is kept')

// ---------- a carried annotation joins the structure tree of the export ----------
const markedSource = await PDFDocument.create()
const markedPage = markedSource.addPage([200, 100])
const markedFont = await markedSource.embedFont(StandardFonts.Helvetica)
markedPage.node.setFontDictionary(PDFName.of('F1'), markedFont.ref)
const markedContentStream = markedSource.context.flateStream(new TextEncoder().encode(
  '/P <</MCID 0>> BDC\nBT /F1 12 Tf 20 60 Td (Marked) Tj ET\nEMC'), {})
markedPage.node.set(PDFName.of('Contents'),
  markedSource.context.obj([markedSource.context.register(markedContentStream)]))
const markedElement = markedSource.context.obj({
  Type: 'StructElem', S: 'Figure', T: PDFString.of('The mark'), Pg: markedPage.ref,
})
const markedElementRef = markedSource.context.register(markedElement)
// A printer mark has no editable form in the editor, so it is carried over as
// an annotation of the export. It belongs to an element of the structure.
const markedAppearance = markedSource.context.flateStream(
  new TextEncoder().encode('0 0 1 rg 0 0 10 10 re f'),
  { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] })
const markedAnnot = markedSource.context.register(markedSource.context.obj({
  Type: 'Annot', Subtype: 'PrinterMark', Rect: [20, 40, 60, 60],
  P: markedPage.ref,
  StructParent: 1,
  AP: { N: markedSource.context.register(markedAppearance) },
}))
// The element names the annotation as an object of its page.
markedElement.set(PDFName.of('K'), markedSource.context.obj([
  0,
  markedSource.context.obj({ Type: 'OBJR', Obj: markedAnnot, Pg: markedPage.ref }),
]))
markedPage.node.set(PDFName.of('Annots'), markedSource.context.obj([markedAnnot]))
markedSource.catalog.set(PDFName.of('StructTreeRoot'), markedSource.context.register(
  markedSource.context.obj({
    Type: 'StructTreeRoot',
    K: markedSource.context.obj([markedElementRef]),
    ParentTree: markedSource.context.register(markedSource.context.obj({
      Nums: markedSource.context.obj([
        0, markedSource.context.obj([markedElementRef]),
        1, markedElementRef,
      ]),
    })),
  })))
markedSource.catalog.set(PDFName.of('MarkInfo'), markedSource.context.obj({ Marked: true }))
markedPage.node.set(PDFName.of('StructParents'), markedSource.context.obj(0))
const markedBytes = await markedSource.save()
const markedSourcePdfId = 'marked-source'

const markedResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), markedSourcePdfId),
], {
  pdfSource: {
    bytes: new Uint8Array(markedBytes),
    fileName: 'marked.pdf',
    sourcePdfId: markedSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(markedResult.carriedAnnotations, 1, 'the printer mark is carried over')
assert.equal(markedResult.structureAnnotations, 1,
  'the printer mark is put back into the structure')
const markedDoc = await loadPdf(markedResult.blob)
const markedAnnots = markedDoc.getPages()[0].node.lookupMaybe(PDFName.of('Annots'), PDFArray)
assert.equal(markedAnnots?.size(), 1, 'the export carries the printer mark')
const markedOutput = markedDoc.context.lookup(markedAnnots!.get(0))
assert.ok(markedOutput instanceof PDFDict, 'the printer mark is a dictionary')
const markedParent = markedOutput.lookup(PDFName.of('StructParent'), PDFNumber)
assert.ok(markedParent, 'the printer mark names its place in the structure')
const markedNums = markedDoc.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)
  ?.lookupMaybe(PDFName.of('ParentTree'), PDFDict)
  ?.lookupMaybe(PDFName.of('Nums'), PDFArray)
assert.equal(markedNums?.size(), 4, 'the parent tree holds the page and the annotation')
assert.equal(markedDoc.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)
  ?.get(PDFName.of('ParentTreeNextKey'))?.toString(), '2',
  'the parent tree names the next free number')
const markedEntry = markedDoc.context.lookup(markedNums!.get(3))
assert.ok(markedEntry instanceof PDFDict, 'the entry of the annotation is an element')
assert.equal(markedEntry.lookup(PDFName.of('S'))?.toString(), '/Figure',
  'the annotation belongs to the element of the source')
// The element names the annotation as an object of its page. The export wrote
// its own annotation, so the reference has to point at that one and not at a
// copy of the annotation of the source.
const markedElementOut = markedDoc.context.lookup(
  markedDoc.catalog.lookupMaybe(PDFName.of('StructTreeRoot'), PDFDict)!
    .lookupMaybe(PDFName.of('K'), PDFArray)!.get(0))
assert.ok(markedElementOut instanceof PDFDict, 'the element of the export is a dictionary')
const markedKids = markedElementOut.lookupMaybe(PDFName.of('K'), PDFArray)
assert.equal(markedKids?.size(), 2, 'the element keeps its marked content and its object')
const markedObject = markedDoc.context.lookup(markedKids!.get(1))
assert.ok(markedObject instanceof PDFDict, 'the object of the element is a dictionary')
assert.equal(markedObject.lookup(PDFName.of('Type'))?.toString(), '/OBJR',
  'the element names an object of its page')
assert.equal(markedObject.get(PDFName.of('Obj'))?.toString(), markedAnnots!.get(0).toString(),
  'the structure names the annotation that is on the page')
assert.equal(markedObject.get(PDFName.of('Pg'))?.toString(), markedDoc.getPages()[0].ref.toString(),
  'the object of the element points at the page of the export')
// A copy of the page of the source would travel into the export with the
// annotation of the source.
const markedPages = new Set(markedDoc.getPages().map(page => page.ref.toString()))
let markedOrphans = 0
for (const [ref, object] of markedDoc.context.enumerateIndirectObjects()) {
  if (object instanceof PDFPageLeaf && !markedPages.has(ref.toString())) markedOrphans++
}
assert.equal(markedOrphans, 0, 'the export holds no page of the source')

// ---------- the article threads of an imported PDF are copied into the export ----------
const threadSource = await PDFDocument.create()
const threadFirst = threadSource.addPage([200, 100])
const threadSecond = threadSource.addPage([200, 100])
const threadFont = await threadSource.embedFont(StandardFonts.Helvetica)
threadFirst.drawText('First column', { x: 10, y: 40, size: 12, font: threadFont })
threadSecond.drawText('Second column', { x: 10, y: 40, size: 12, font: threadFont })
// A thread is an article that runs through the pages: every bead points at the
// page and the place on the page the article is shown on.
const threadInfoRef = threadSource.context.register(threadSource.context.obj({
  Title: PDFString.of('The article'),
  Author: PDFString.of('Ada Lovelace'),
}))
const firstBeadRef = threadSource.context.register(threadSource.context.obj({
  Type: 'Bead', P: threadFirst.ref, R: [10, 40, 190, 60],
}))
const secondBeadRef = threadSource.context.register(threadSource.context.obj({
  Type: 'Bead', P: threadSecond.ref, R: [10, 40, 190, 60],
}))
const threadRef = threadSource.context.register(threadSource.context.obj({
  Type: 'Thread', F: firstBeadRef, I: threadInfoRef,
}))
// The beads of a thread form a ring.
for (const [bead, next, previous] of [
  [firstBeadRef, secondBeadRef, secondBeadRef],
  [secondBeadRef, firstBeadRef, firstBeadRef],
] as Array<[PDFRef, PDFRef, PDFRef]>) {
  const dict = threadSource.context.lookup(bead, PDFDict)
  assert.ok(dict, 'the bead of the thread is a dictionary')
  dict.set(PDFName.of('T'), threadRef)
  dict.set(PDFName.of('N'), next)
  dict.set(PDFName.of('V'), previous)
}
threadSource.catalog.set(PDFName.of('Threads'), threadSource.context.obj([threadRef]))
const threadBytes = await threadSource.save()

const threadResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(threadBytes),
    fileName: 'threads.pdf',
    pageCount: 2,
    importedPages: [0, 1],
  },
}), options())
assert.equal(threadResult.flattened, false, 'the pages keep their original content')
assert.equal(threadResult.threads, 1, 'the thread of the imported document is copied')

const threadDoc = await loadPdf(threadResult.blob)
const copiedThreads = threadDoc.catalog.lookupMaybe(PDFName.of('Threads'), PDFArray)
assert.equal(copiedThreads?.size(), 1, 'the export carries the thread')
// The threads are a feature of PDF 2.0, so the document says which version it
// is: the header of the file names version 1.7.
assert.equal(threadDoc.catalog.lookup(PDFName.of('Version'), PDFString).decodeText(), '2.0',
  'the export names the version of the document')
const copiedThread = threadDoc.context.lookup(copiedThreads!.get(0))
assert.ok(copiedThread instanceof PDFDict, 'the thread is a dictionary')
const copiedInfo = copiedThread.lookupMaybe(PDFName.of('I'), PDFDict)
assert.equal(copiedInfo?.lookup(PDFName.of('Title'))?.toString(), '(The article)',
  'the thread keeps its title')
const copiedFirst = threadDoc.context.lookup(copiedThread.get(PDFName.of('F')))
assert.ok(copiedFirst instanceof PDFDict, 'the first bead is a dictionary')
assert.equal(copiedFirst.get(PDFName.of('P'))?.toString(),
  threadDoc.getPages()[0].ref.toString(), 'the bead points at the page of the export')
assert.equal(copiedFirst.get(PDFName.of('T'))?.toString(), copiedThreads!.get(0).toString(),
  'the bead points at its thread')
const copiedNext = threadDoc.context.lookup(copiedFirst.get(PDFName.of('N')))
assert.ok(copiedNext instanceof PDFDict, 'the next bead is a dictionary')
assert.equal(copiedNext.get(PDFName.of('P'))?.toString(),
  threadDoc.getPages()[1].ref.toString(), 'the next bead points at the second page')
const copiedPrevious = threadDoc.context.lookup(copiedFirst.get(PDFName.of('V')))
assert.ok(copiedPrevious instanceof PDFDict, 'the bead before it is a dictionary')
assert.equal(copiedPrevious.get(PDFName.of('P'))?.toString(),
  threadDoc.getPages()[1].ref.toString(), 'the bead before it is the last bead of the ring')
const copiedRect = copiedFirst.lookupMaybe(PDFName.of('R'), PDFArray)
assert.ok(copiedRect, 'the bead keeps its place on the page')
const copiedRectValues = [0, 1, 2, 3].map(index =>
  copiedRect.lookupMaybe(index, PDFNumber)?.asNumber() ?? NaN)
assert.deepEqual(copiedRectValues, [10, 40, 190, 60],
  'the place of the bead is moved onto the page of the export')

// A page of the thread that is not in the export is left out, and the ring is
// closed around the beads that stayed.
const threadPartial = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(threadBytes),
    fileName: 'threads.pdf',
    pageCount: 2,
    importedPages: [1],
  },
}), options())
assert.equal(threadPartial.threads, 1, 'the thread survives without its first page')
const threadPartialDoc = await loadPdf(threadPartial.blob)
const partialThreads = threadPartialDoc.catalog.lookupMaybe(PDFName.of('Threads'), PDFArray)
assert.equal(partialThreads?.size(), 1, 'the export carries the thread')
const partialThread = threadPartialDoc.context.lookup(partialThreads!.get(0))
assert.ok(partialThread instanceof PDFDict, 'the thread is a dictionary')
const partialBead = threadPartialDoc.context.lookup(partialThread.get(PDFName.of('F')))
assert.ok(partialBead instanceof PDFDict, 'the first bead is a dictionary')
assert.equal(partialBead.get(PDFName.of('P'))?.toString(),
  threadPartialDoc.getPages()[0].ref.toString(), 'the bead points at the page of the export')
assert.equal(partialBead.get(PDFName.of('N'))?.toString(), partialBead.get(PDFName.of('V'))?.toString(),
  'the ring is closed around the bead that stayed')

// ---------- the article beads of the pages of an imported PDF are copied ----------
// A document of PDF 1.6 and older keeps its articles in its pages: every page
// lists its beads under `/B`, and every bead points at the bead that follows.
const beadSource = await PDFDocument.create()
const beadFirst = beadSource.addPage([200, 100])
const beadSecond = beadSource.addPage([200, 100])
const beadFont = await beadSource.embedFont(StandardFonts.Helvetica)
beadFirst.drawText('First column', { x: 10, y: 40, size: 12, font: beadFont })
beadSecond.drawText('Second column', { x: 10, y: 40, size: 12, font: beadFont })
const beadOneRef = beadSource.context.register(beadSource.context.obj({
  Type: 'Bead', P: beadFirst.ref, R: [10, 40, 190, 60],
}))
const beadTwoRef = beadSource.context.register(beadSource.context.obj({
  Type: 'Bead', P: beadSecond.ref, R: [10, 40, 190, 60],
}))
// The beads of an article form a chain that runs through the pages.
const beadOne = beadSource.context.lookup(beadOneRef, PDFDict)
const beadTwo = beadSource.context.lookup(beadTwoRef, PDFDict)
assert.ok(beadOne && beadTwo, 'the beads of the article are dictionaries')
beadOne.set(PDFName.of('N'), beadTwoRef)
beadOne.set(PDFName.of('V'), beadTwoRef)
beadTwo.set(PDFName.of('N'), beadOneRef)
beadTwo.set(PDFName.of('V'), beadOneRef)
beadFirst.node.set(PDFName.of('B'), beadSource.context.obj([beadOneRef]))
beadSecond.node.set(PDFName.of('B'), beadSource.context.obj([beadTwoRef]))
const beadBytes = await beadSource.save()

const beadResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(beadBytes),
    fileName: 'beads.pdf',
    pageCount: 2,
    importedPages: [0, 1],
  },
}), options())
assert.equal(beadResult.flattened, false, 'the pages keep their original content')
assert.equal(beadResult.beads, 2, 'the beads of the imported document are copied')

const beadDoc = await loadPdf(beadResult.blob)
const copiedBeadList = beadDoc.getPages()[0].node.lookupMaybe(PDFName.of('B'), PDFArray)
assert.equal(copiedBeadList?.size(), 1, 'the page lists its bead')
const copiedBead = beadDoc.context.lookup(copiedBeadList!.get(0))
assert.ok(copiedBead instanceof PDFDict, 'the bead is a dictionary')
assert.equal(copiedBead.get(PDFName.of('P'))?.toString(),
  beadDoc.getPages()[0].ref.toString(), 'the bead points at the page of the export')
const copiedBeadRect = copiedBead.lookupMaybe(PDFName.of('R'), PDFArray)
assert.ok(copiedBeadRect, 'the bead keeps its place on the page')
const copiedBeadRectValues = [0, 1, 2, 3].map(index =>
  copiedBeadRect.lookupMaybe(index, PDFNumber)?.asNumber() ?? NaN)
assert.deepEqual(copiedBeadRectValues, [10, 40, 190, 60],
  'the place of the bead is moved onto the page of the export')
const copiedBeadNext = beadDoc.context.lookup(copiedBead.get(PDFName.of('N')))
assert.ok(copiedBeadNext instanceof PDFDict, 'the next bead is a dictionary')
assert.equal(copiedBeadNext.get(PDFName.of('P'))?.toString(),
  beadDoc.getPages()[1].ref.toString(), 'the next bead points at the second page')
const copiedBeadPrevious = beadDoc.context.lookup(copiedBead.get(PDFName.of('V')))
assert.ok(copiedBeadPrevious instanceof PDFDict, 'the bead before it is a dictionary')
assert.equal(copiedBeadPrevious.get(PDFName.of('P'))?.toString(),
  beadDoc.getPages()[1].ref.toString(), 'the bead before it is the last bead of the chain')

// A page of the article that is not in the export is left out, and the chain is
// closed around the beads that stayed.
const beadPartial = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 2 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(beadBytes),
    fileName: 'beads.pdf',
    pageCount: 2,
    importedPages: [1],
  },
}), options())
assert.equal(beadPartial.beads, 1, 'the bead of the article survives without its first page')
const beadPartialDoc = await loadPdf(beadPartial.blob)
const partialBeadList = beadPartialDoc.getPages()[0].node.lookupMaybe(PDFName.of('B'), PDFArray)
assert.equal(partialBeadList?.size(), 1, 'the page lists its bead')
const loneBead = beadPartialDoc.context.lookup(partialBeadList!.get(0))
assert.ok(loneBead instanceof PDFDict, 'the bead is a dictionary')
assert.equal(loneBead.get(PDFName.of('N'))?.toString(), loneBead.get(PDFName.of('V'))?.toString(),
  'the chain is closed around the bead that stayed')

// ---------- the layers of an imported PDF keep their visibility ----------
const layeredSource = await PDFDocument.create()
const layeredPage = layeredSource.addPage([200, 100])
const layeredFont = await layeredSource.embedFont(StandardFonts.Helvetica)
layeredPage.node.setFontDictionary(PDFName.of('F1'), layeredFont.ref)
// A group that is shown and a group that is hidden.
const shownGroup = layeredSource.context.obj({
  Type: 'OCG', Name: PDFString.of('Shown'),
})
const shownGroupRef = layeredSource.context.register(shownGroup)
const hiddenGroup = layeredSource.context.obj({
  Type: 'OCG', Name: PDFString.of('Hidden'),
})
const hiddenGroupRef = layeredSource.context.register(hiddenGroup)
layeredSource.catalog.set(PDFName.of('OCProperties'), layeredSource.context.obj({
  OCGs: layeredSource.context.obj([shownGroupRef, hiddenGroupRef]),
  D: layeredSource.context.obj({
    Order: layeredSource.context.obj([shownGroupRef, hiddenGroupRef]),
    ON: layeredSource.context.obj([shownGroupRef]),
    OFF: layeredSource.context.obj([hiddenGroupRef]),
  }),
}))
// The page names its groups in the properties of its resources.
const layeredResources = layeredPage.node.Resources()
assert.ok(layeredResources, 'the page has resources')
layeredResources.set(PDFName.of('Properties'), layeredSource.context.obj({
  Shown: layeredSource.context.obj({ Type: 'OCMD', OC: shownGroupRef }),
  Hidden: layeredSource.context.obj({ Type: 'OCMD', OC: hiddenGroupRef }),
}))
const layeredContent = [
  '/OC /Shown BDC',
  'BT /F1 12 Tf 20 60 Td (Visible layer) Tj ET',
  'EMC',
  '/OC /Hidden BDC',
  'BT /F1 12 Tf 20 30 Td (Hidden layer) Tj ET',
  'EMC',
].join('\n')
const layeredStream = layeredSource.context.flateStream(
  new TextEncoder().encode(layeredContent), {})
layeredPage.node.set(PDFName.of('Contents'),
  layeredSource.context.obj([layeredSource.context.register(layeredStream)]))
const layeredBytes = await layeredSource.save()

const layeredSourcePdfId = 'layered-source'
const layeredResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), layeredSourcePdfId),
  makeLayer({ kind: 'shape', shape: makeShape({ x: 150, y: 10, w: 40, h: 20 }) }),
], {
  pdfSource: {
    bytes: new Uint8Array(layeredBytes),
    fileName: 'layered.pdf',
    sourcePdfId: layeredSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(layeredResult.flattened, false, 'a page with layers is written as a PDF')
assert.equal(layeredResult.sourcePages, 1,
  'a page with layers keeps the original content of the source')
assert.equal(layeredResult.rasterLayers, 0, 'the page image is not embedded')
const layeredDoc = await loadPdf(layeredResult.blob)
const layeredProperties = layeredDoc.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
assert.ok(layeredProperties, 'the export carries the layers of the source')
const layeredGroups = layeredProperties.lookupMaybe(PDFName.of('OCGs'), PDFArray)
assert.equal(layeredGroups?.size(), 3, 'the layers of the source and of the export are listed')
const layeredConfig = layeredProperties.lookupMaybe(PDFName.of('D'), PDFDict)
assert.ok(layeredConfig, 'the layers keep their state')
const layeredOn = layeredConfig.lookupMaybe(PDFName.of('ON'), PDFArray)
const layeredOff = layeredConfig.lookupMaybe(PDFName.of('OFF'), PDFArray)
assert.equal(layeredOn?.size(), 2, 'the shown layer and the layer of the export are shown')
assert.equal(layeredOff?.size(), 1, 'the hidden layer of the source stays hidden')
const copiedHidden = layeredDoc.context.lookup(layeredOff!.get(0))
assert.ok(copiedHidden instanceof PDFDict, 'the hidden layer is a group')
assert.equal(copiedHidden.lookup(PDFName.of('Name'), PDFString).decodeText(), 'Hidden',
  'the hidden layer keeps its name')
const copiedShown = layeredDoc.context.lookup(layeredOn!.get(0))
assert.ok(copiedShown instanceof PDFDict, 'the shown layer is a group')
assert.equal(copiedShown.lookup(PDFName.of('Name'), PDFString).decodeText(), 'Shown',
  'the shown layer keeps its name')
const layeredText = await extractedText(layeredResult.blob)
assert.match(layeredText, /Visible layer/, 'the text of the page stays selectable')
// The group of the page that is hidden is the group that the state hides.
const layeredForms = formXObjects(layeredDoc.getPages()[0])
assert.equal(layeredForms.length, 1, 'the content of the page is a form')
const formResources = layeredForms[0].dict.lookupMaybe(PDFName.of('Resources'), PDFDict)
assert.ok(formResources, 'the form carries the resources of the page')
const layeredPageProperties = formResources.lookupMaybe(PDFName.of('Properties'), PDFDict)
assert.ok(layeredPageProperties, 'the page keeps the properties of its groups')
const hiddenProperty = layeredPageProperties.lookupMaybe(PDFName.of('Hidden'), PDFDict)
assert.ok(hiddenProperty, 'the page names the hidden group')
assert.equal(hiddenProperty.get(PDFName.of('OC'))?.toString(), layeredOff!.get(0).toString(),
  'the hidden group of the page is the group that stays hidden')

// A revealed annotation keeps the page written from the original content, so
// the annotation is drawn once and not twice.
const revealedSource = await PDFDocument.create()
const revealedPage = revealedSource.addPage([200, 100])
const revealedFont = await revealedSource.embedFont(StandardFonts.Helvetica)
revealedPage.drawText('Page content', { x: 20, y: 60, size: 10, font: revealedFont })
const revealedAppearance = revealedSource.context.stream(
  '0 1 0 rg 0 0 100 40 re f',
  { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40], Resources: {} },
)
revealedPage.node.addAnnot(revealedSource.context.register(revealedSource.context.obj({
  Type: 'Annot', Subtype: 'Stamp', Rect: [20, 60, 120, 100], F: 4,
  Contents: PDFHexString.fromText('APPROVED'),
  AP: { N: revealedSource.context.register(revealedAppearance) },
})))
const revealedBytes = await revealedSource.save()
const revealedSourcePdfId = 'revealed-source'
const revealedStampResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), revealedSourcePdfId),
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Stamp: APPROVED',
    shape: makeShape({ shape: 'rect', x: 20, y: 20, w: 100, h: 40 }),
    visible: true,
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1,
      editableObject: 'annotationStamp',
      sourceAnnotationSubtype: 'Stamp',
      sourceWidgetRect: [20, 20, 100, 40],
      sourcePdfRect: [20, 60, 120, 100],
      sourceColor: '#00ff00',
      sourceContents: 'APPROVED',
      defaultHidden: true, sourcePdfId: revealedSourcePdfId,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(revealedBytes),
    fileName: 'revealed.pdf',
    sourcePdfId: revealedSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(revealedStampResult.flattened, false, 'a revealed stamp is not flattened')
assert.equal(revealedStampResult.sourcePages, 1,
  'a revealed stamp keeps the original content of the page')
assert.equal(revealedStampResult.rasterLayers, 0,
  'the page image is not embedded when a stamp is revealed')
assert.equal(revealedStampResult.stampAnnotations, 1, 'the stamp is written as an annotation')
const revealedStampDoc = await loadPdf(revealedStampResult.blob)
assert.equal(imageXObjectCount(revealedStampDoc.getPages()[0]), 0,
  'the page has no picture of the source')
assert.equal(formXObjects(revealedStampDoc.getPages()[0]).length, 1,
  'the page keeps the original content of the source')
assert.match(await extractedText(revealedStampResult.blob), /Page content/,
  'the text of the page stays selectable')

// ---------- a lost link does not flatten the page ----------
// A link with a script is not recovered, because the export only writes safe
// links. The link paints nothing, so the page keeps its original content and
// stays selectable.
const scriptedLinkSource = await PDFDocument.create()
const scriptedLinkPage = scriptedLinkSource.addPage([200, 100])
const scriptedLinkFont = await scriptedLinkSource.embedFont(StandardFonts.Helvetica)
scriptedLinkPage.drawText('Page with a link', { x: 20, y: 60, size: 10, font: scriptedLinkFont })
scriptedLinkPage.node.addAnnot(scriptedLinkSource.context.register(scriptedLinkSource.context.obj({
  Type: 'Annot', Subtype: 'Link', Rect: [20, 58, 120, 72], F: 4,
  A: { S: 'JavaScript', JS: scriptedLinkSource.context.obj('app.alert("hello")') },
})))
const scriptedLinkBytes = await scriptedLinkSource.save()
const scriptedLinkSourcePdfId = 'scripted-link-source'
await assert.rejects(
  documentToVectorPdf(makeDoc([
    await bindPdfVisualReference(makeLayer({
      kind: 'raster',
      name: 'PDF Page 1 · Visual reference',
      visible: true,
      canvas: fakeCanvas(200, 100),
      pdfSource: {
        sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
        sourceUserUnit: 1,
      },
    }), scriptedLinkSourcePdfId),
  ], {
    pdfSource: {
      bytes: new Uint8Array(scriptedLinkBytes),
      fileName: 'scripted-link.pdf',
      sourcePdfId: scriptedLinkSourcePdfId,
      pageCount: 1,
      importedPages: [0],
    },
  }), options()),
  /source Link on page 1 was not recovered/,
  'a link that cannot be recovered safely fails PDF export closed',
)

// ---------- a signed signature keeps the page out of the raster ----------
// A signed field cannot be re-registered, because its signature covers the
// bytes of the source document. The mark of the signature is copied instead,
// so the page stays a PDF page and not a picture.
const signedMarkSource = await PDFDocument.create()
const signedMarkPage = signedMarkSource.addPage([200, 100])
const signedMarkFont = await signedMarkSource.embedFont(StandardFonts.Helvetica)
signedMarkPage.drawText('Signed page', { x: 20, y: 70, size: 10, font: signedMarkFont })
const signedAppearance = signedMarkSource.context.stream(
  '0 0 1 rg 0 0 60 20 re f',
  { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 60, 20], Resources: {} },
)
signedMarkPage.node.addAnnot(signedMarkSource.context.register(signedMarkSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', Rect: [20, 30, 80, 50], F: 4,
  FT: 'Sig',
  T: PDFString.of('Approval'),
  AP: { N: signedMarkSource.context.register(signedAppearance) },
})))
const signedBytes = await signedMarkSource.save()
const signedSourcePdfId = 'signed-source'
const signedMarkResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), signedSourcePdfId),
  // The import recovers the signed field as a signature layer. The signature
  // itself cannot travel into a new document, but its mark is copied.
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Signature (signed): Approval',
    visible: false,
    shape: makeShape({ shape: 'rect', x: 20, y: 50, w: 60, h: 20 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formSignature',
      sourceObjectClass: 'form', sourceObjectKey: 'pdf:p1:widget:0',
      sourceFieldName: 'Approval', sourceWidgetRect: [20, 50, 60, 20],
      sourcePdfRect: [20, 30, 80, 50], sourceSignedSignature: true,
      defaultHidden: true, sourcePdfId: signedSourcePdfId,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(signedBytes),
    fileName: 'signed.pdf',
    sourcePdfId: signedSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(signedMarkResult.flattened, false, 'a signed signature does not flatten the page')
assert.equal(signedMarkResult.sourcePages, 1,
  'a page with a signed signature keeps the original content of the source')
assert.equal(signedMarkResult.rasterLayers, 0,
  'the page image is not embedded when a signature is signed')
assert.match(await extractedText(signedMarkResult.blob), /Signed page/,
  'the text of a signed page stays selectable')
const signedMarkDoc = await loadPdf(signedMarkResult.blob)
assert.equal(formXObjects(signedMarkDoc.getPage(0)).length, 2,
  'the page keeps the original content and the mark of the signature')
assert.match(contentStream(signedMarkDoc.getPage(0)), /SourceWidget/,
  'the mark of the signature is drawn on the page')

// ---------- a signed signature of an imported PDF can be signed again ----------
// The signature of the source covers the bytes of the source document, so it
// cannot travel into the export. The field itself can: the import recovers the
// widget, and the export writes it as an empty signature field that keeps the
// mark of the source.
const signedFieldLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Signature: Approval',
  visible: false,
  shape: makeShape({
    shape: 'rect', x: 20, y: 50, w: 60, h: 20,
    fill: '#ffffff', fillOpacity: 100,
    stroke: '#8a8a8a', strokeWidth: 1, strokeOpacity: 100,
  }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formSignature',
    sourceFieldName: 'Approval',
    sourceWidgetRect: [20, 50, 60, 20],
    sourcePdfRect: [20, 30, 80, 50],
    sourceSignedSignature: true,
    defaultHidden: true, sourcePdfId: signedSourcePdfId,
  },
})
const signedFieldResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), signedSourcePdfId),
  signedFieldLayer,
], {
  pdfSource: {
    bytes: new Uint8Array(signedBytes),
    fileName: 'signed.pdf',
    sourcePdfId: signedSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
assert.equal(signedFieldResult.flattened, false,
  'a signed signature field does not flatten the page')
assert.equal(signedFieldResult.signatureFields, 1,
  'the signed signature is written as a signature field')
const signedFieldDoc = await loadPdf(signedFieldResult.blob)
const signedField = signedFieldDoc.getForm().getSignature('Approval')
assert.ok(signedField, 'the signed signature keeps its field name')
const [signedFieldWidget] = signedField.acroField.getWidgets()
assert.equal(signedFieldWidget.dict.get(PDFName.of('V')), undefined,
  'the signature of the source does not travel into the export')
const signedFieldAppearance = signedFieldDoc.context.lookup(
  signedFieldWidget.dict.lookup(PDFName.of('AP'), PDFDict)!.get(PDFName.of('N')))
assert.ok(signedFieldAppearance instanceof PDFRawStream,
  'the signature field has an appearance')
assert.match(new TextDecoder('latin1').decode(
  decodePDFRawStream(signedFieldAppearance).decode()), /0 0 1 rg/,
  'the signature field keeps the mark of the source')

// A signature field can constrain the next signature: its lock names the
// fields that are locked when it is signed, and its seed value names the
// signature handler and the reasons a signer may choose. Those rules survive.
const signatureRulesSource = await PDFDocument.create()
const signatureRulesPage = signatureRulesSource.addPage([200, 100])
const signatureRulesName = signatureRulesSource.getForm().createTextField('Name')
signatureRulesName.setText('Ada')
signatureRulesName.addToPage(signatureRulesPage, { x: 20, y: 70, width: 80, height: 20 })
const signatureRulesWidget = signatureRulesSource.context.register(signatureRulesSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFString.of('Approval'),
  Rect: [20, 30, 80, 50], F: 4,
  Lock: {
    Action: 'Include',
    Fields: [PDFString.of('Name'), PDFString.of('Missing')],
    P: 2,
  },
  SV: {
    Type: 'SigSeedValue', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached',
    V: 2, Ff: 1, Reasons: [PDFString.of('Approved')],
  },
}))
signatureRulesPage.node.addAnnot(signatureRulesWidget)
signatureRulesSource.getForm().acroForm.addField(signatureRulesWidget)
const signatureRulesBytes = await signatureRulesSource.save()
const signatureRulesResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Name',
    text: makeText({ content: 'Ada', x: 22, y: 22, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formText',
      sourceFieldName: 'Name', sourceWidgetRect: [20, 20, 80, 20],
      defaultHidden: true,
    },
  }),
  makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Signature: Approval',
    visible: false,
    shape: makeShape({
      shape: 'rect', x: 20, y: 50, w: 60, h: 20,
      fill: '#ffffff', fillOpacity: 100,
      stroke: '#8a8a8a', strokeWidth: 1, strokeOpacity: 100,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'formSignature',
      sourceFieldName: 'Approval', sourceWidgetRect: [20, 50, 60, 20],
      sourcePdfRect: [20, 30, 80, 50], defaultHidden: true,
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(signatureRulesBytes),
    fileName: 'signature-rules.pdf', pageCount: 1, importedPages: [0],
  },
}), { ...options(), textFields: true })
const signatureRulesDoc = await loadPdf(signatureRulesResult.blob)
const signatureRulesField = signatureRulesDoc.getForm().getSignature('Approval')
const signatureRulesLock = signatureRulesField.acroField.dict.lookupMaybe(PDFName.of('Lock'), PDFDict)
assert.equal(signatureRulesLock?.lookupMaybe(PDFName.of('Action'), PDFName)?.decodeText(),
  'Include', 'the signature field keeps the action of its lock')
const signatureRulesLockedFields = signatureRulesLock?.lookupMaybe(PDFName.of('Fields'), PDFArray)
assert.equal(signatureRulesLockedFields?.size(), 1,
  'a lock does not name a field the export did not register')
assert.equal(signatureRulesLockedFields?.lookupMaybe(0, PDFString, PDFHexString)?.decodeText(),
  'Name', 'the lock names the field of the export')
assert.equal(signatureRulesLock?.lookupMaybe(PDFName.of('P'), PDFNumber)?.asNumber(), 2,
  'the access permissions of the lock survive')
assert.equal(signatureRulesDoc.catalog.lookupMaybe(PDFName.of('Version'), PDFString)?.decodeText(),
  '2.0', 'the access permissions of a signature lock name PDF 2.0')
const signatureRulesSeed = signatureRulesField.acroField.dict.lookupMaybe(PDFName.of('SV'), PDFDict)
assert.equal(signatureRulesSeed?.lookupMaybe(PDFName.of('Filter'), PDFName)?.decodeText(),
  'Adobe.PPKLite', 'the seed value keeps the signature handler')
assert.equal(signatureRulesSeed?.lookupMaybe(PDFName.of('SubFilter'), PDFName)?.decodeText(),
  'adbe.pkcs7.detached', 'the seed value keeps the signature format')
assert.equal(signatureRulesSeed?.lookupMaybe(PDFName.of('Reasons'), PDFArray)
  ?.lookupMaybe(0, PDFString, PDFHexString)?.decodeText(), 'Approved',
  'the seed value keeps the reasons for signing')

// ---------- text the source never painted stays invisible ----------
// A scanned page carries its words in a text layer that is not painted. The
// import marks that text, and the export writes it as invisible text again,
// so the words stay searchable without showing over the picture.
const invisibleSource = await PDFDocument.create()
const invisiblePage = invisibleSource.addPage([240, 120])
const invisibleFont = await invisibleSource.embedFont(StandardFonts.Helvetica)
invisiblePage.drawText('Visible heading', { x: 20, y: 90, size: 12, font: invisibleFont })
invisiblePage.node.setFontDictionary(PDFName.of('F1'), invisibleFont.ref)
invisiblePage.pushOperators(
  beginText(),
  setTextRenderingMode(TextRenderingMode.Invisible),
  setFontAndSize('F1', 12),
  rotateAndSkewTextRadiansAndTranslate(0, 0, 0, 20, 50),
  showText(invisibleFont.encodeText('Scanned words')),
  endText(),
)
const invisibleBytes = await invisibleSource.save()
const invisibleLayers = await pdfjsRecoveredTextLayers(invisibleBytes)
assert.equal(invisibleLayers.length, 2, 'the text of the page is recovered')
const invisibleScanned = invisibleLayers.find(layer => layer.text?.content === 'Scanned words')
assert.ok(invisibleScanned, 'the words of the scan are recovered')
assert.equal(invisibleScanned.pdfSource?.sourceInvisibleText, true,
  'the text the source never painted is marked as invisible')
assert.equal(invisibleLayers.find(layer => layer.text?.content === 'Visible heading')
  ?.pdfSource?.sourceInvisibleText, undefined,
  'the painted text is not marked as invisible')
const invisibleResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(240, 120),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  ...invisibleLayers,
], {
  width: 240,
  height: 120,
  pdfSource: {
    bytes: new Uint8Array(invisibleBytes),
    fileName: 'scanned.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), preferPdfStructure: true })
assert.equal(invisibleResult.flattened, false, 'the scanned page is written as PDF')
const invisibleStream = contentStream((await loadPdf(invisibleResult.blob)).getPage(0))
assert.equal((invisibleStream.match(/3 Tr/g) ?? []).length, 1,
  'only the words of the scan are written as invisible text')
assert.match(await extractedText(invisibleResult.blob), /Scanned words/,
  'the words of the scan stay searchable')

// ---------- an annotation the editor cannot edit is carried over ----------
// A multimedia annotation has no editable form in the editor, but the
// annotation itself can be kept: it keeps its action, its dates and the media
// it points at.
const multimediaSource = await PDFDocument.create()
const multimediaPage = multimediaSource.addPage([200, 100])
const multimediaFont = await multimediaSource.embedFont(StandardFonts.Helvetica)
multimediaPage.drawText('Page with a movie', { x: 20, y: 60, size: 10, font: multimediaFont })
const multimediaAppearance = multimediaSource.context.stream(
  '0 0 1 rg 0 0 60 20 re f',
  { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 60, 20], Resources: {} },
)
multimediaPage.node.addAnnot(multimediaSource.context.register(multimediaSource.context.obj({
  Type: 'Annot', Subtype: 'Screen', Rect: [20, 30, 80, 50], F: 4,
  T: PDFString.of('The movie'),
  CreationDate: PDFString.fromDate(new Date(Date.UTC(2026, 0, 2, 3, 4, 5))),
  A: {
    S: 'Rendition',
    OP: 0,
    JS: multimediaSource.context.obj('app.playMovie("clip.mov");'),
  },
  AP: { N: multimediaSource.context.register(multimediaAppearance) },
})))
const multimediaBytes = await multimediaSource.save()
const multimediaSourcePdfId = 'multimedia-source'
const multimediaResult = await documentToVectorPdf(makeDoc([
  await bindPdfVisualReference(makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }), multimediaSourcePdfId),
], {
  pdfSource: {
    bytes: new Uint8Array(multimediaBytes),
    fileName: 'multimedia.pdf',
    sourcePdfId: multimediaSourcePdfId,
    pageCount: 1,
    importedPages: [0],
  },
}), options())
assert.equal(multimediaResult.flattened, false, 'a multimedia annotation does not flatten the page')
assert.equal(multimediaResult.sourcePages, 1,
  'a page with a multimedia annotation keeps the original content of the source')
assert.equal(multimediaResult.rasterLayers, 0,
  'the page image is not embedded when an annotation is carried over')
assert.equal(multimediaResult.carriedAnnotations, 1,
  'the multimedia annotation is written back as an annotation')
const multimediaDoc = await loadPdf(multimediaResult.blob)
const multimediaAnnots = multimediaDoc.getPage(0).node.Annots()
assert.equal(multimediaAnnots?.size() ?? 0, 1, 'the page carries the annotation')
const multimediaAnnot = multimediaDoc.context.lookup(multimediaAnnots!.get(0), PDFDict)
assert.ok(multimediaAnnot, 'the carried annotation is a dictionary')
assert.equal(multimediaAnnot.get(PDFName.of('Subtype'))?.toString(), '/Screen',
  'the annotation keeps its kind')
assert.equal(multimediaAnnot.lookupMaybe(PDFName.of('T'), PDFString)?.decodeText(), 'The movie',
  'the annotation keeps its title')
assert.equal(multimediaAnnot.get(PDFName.of('P'))?.toString(),
  multimediaDoc.getPage(0).ref.toString(), 'the annotation belongs to the page of the export')
const multimediaAction = multimediaAnnot.lookupMaybe(PDFName.of('A'), PDFDict)
assert.equal(multimediaAction?.get(PDFName.of('S'))?.toString(), '/Rendition',
  'the annotation keeps its action')
assert.deepEqual(multimediaAnnot.lookupMaybe(PDFName.of('Rect'), PDFArray)?.asArray()
  .map(value => Number(value.toString())), [20, 30, 80, 50],
  'the rectangle of the annotation follows the page of the export')
assert.ok(multimediaAnnot.lookupMaybe(PDFName.of('AP'), PDFDict),
  'the annotation keeps its appearance')

// ---------- a changed annotation does not keep the appearance of the source ----------
// The appearance of an imported annotation is copied into the export, so the
// exact look of the source survives. When the user changes the mark in the
// editor, the export draws the annotation itself, so the mark of the source
// does not show through the new one.
const changedMarkSource = await PDFDocument.create()
const changedMarkPage = changedMarkSource.addPage([200, 100])
const changedMarkFont = await changedMarkSource.embedFont(StandardFonts.Helvetica)
changedMarkPage.drawText('Marked text', { x: 20, y: 60, size: 10, font: changedMarkFont })
const sourceHighlight = changedMarkSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [20, 40, 120, 52],
  QuadPoints: [20, 52, 120, 52, 20, 40, 120, 40],
  C: [0, 0, 1],
  AP: { N: changedMarkSource.context.register(changedMarkSource.context.stream(
    '0 0 1 rg 0 0 100 12 re f',
    { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 12], Resources: {} })) },
})
changedMarkPage.node.addAnnot(changedMarkSource.context.register(sourceHighlight))
const changedMarkBytes = await changedMarkSource.save()

const highlightLayer = makeLayer({
  kind: 'shape',
  name: 'PDF P1 · Highlight',
  visible: false,
  shape: makeShape({
    shape: 'rect', x: 20, y: 48, w: 100, h: 12,
    fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
  }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
    sourceObjectKey: 'pdf:p1:annot:0:0', sourceAnnotationSubtype: 'Highlight',
    sourceWidgetRect: [20, 48, 100, 12], sourcePdfRect: [20, 40, 120, 52],
    sourceColor: '#ffff00', defaultHidden: true,
  },
})
// The import remembers how the mark looked, so the export knows whether the
// user changed it.
const highlightKey = pdfLayerKey(highlightLayer)
assert.ok(highlightKey, 'the mark of a recovered layer has a key')
const markedHighlight = {
  ...highlightLayer,
  pdfSource: { ...highlightLayer.pdfSource, sourceShapeKey: highlightKey },
}
const appearanceLayers = (markup: Layer): Layer[] => [
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  markup,
]
const appearanceOptions = { ...options() }
const appearanceDocument = {
  pdfSource: {
    bytes: new Uint8Array(changedMarkBytes),
    fileName: 'highlight.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}
const appearanceText = async (result: { blob: Blob }): Promise<string> => {
  const doc = await loadPdf(result.blob)
  const annot = doc.context.lookup(doc.getPage(0).node.Annots()!.get(0), PDFDict)!
  const stream = doc.context.lookup(annot.lookup(PDFName.of('AP'), PDFDict)!.get(PDFName.of('N')))
  assert.ok(stream instanceof PDFRawStream, 'the annotation has an appearance stream')
  return new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode())
}
const keptResult = await documentToVectorPdf(
  makeDoc(appearanceLayers(markedHighlight), appearanceDocument), appearanceOptions)
assert.equal(keptResult.flattened, false, 'the page keeps its original content')
assert.equal(keptResult.markupAnnotations, 1, 'the highlight is written as an annotation')
assert.match(await appearanceText(keptResult), /0 0 1 rg/,
  'the mark of the source is kept while the annotation is unchanged')
// The user changes the color of the highlight: the export draws the annotation
// itself, so the blue mark of the source does not show through the new one.
const recoloredHighlight = {
  ...markedHighlight,
  shape: makeShape({
    shape: 'rect', x: 20, y: 48, w: 100, h: 12,
    fill: '#00ff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
  }),
}
const changedResult = await documentToVectorPdf(
  makeDoc(appearanceLayers(recoloredHighlight), appearanceDocument), appearanceOptions)
assert.equal(changedResult.markupAnnotations, 1, 'the changed highlight is written as an annotation')
const changedAppearance = await appearanceText(changedResult)
assert.doesNotMatch(changedAppearance, /0 0 1 rg/,
  'the mark of the source does not show through the changed one')
assert.match(changedAppearance, /0 1 0 rg/, 'the annotation shows the new color of the mark')

// ---------- the details of an imported annotation survive ----------
// The editor models the mark of an annotation, not every entry of it. The
// subject, the state and the name of the source are copied into the export,
// and the flags that change how the annotation behaves are kept. The flags
// that decide whether the annotation is shown are left out, so an annotation
// the editor shows stays visible.
const detailsSource = await PDFDocument.create()
const detailsPage = detailsSource.addPage([200, 100])
const detailsFont = await detailsSource.embedFont(StandardFonts.Helvetica)
detailsPage.drawText('Reviewed text', { x: 20, y: 60, size: 10, font: detailsFont })
const detailsHighlight = detailsSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [20, 40, 120, 72],
  QuadPoints: [
    20, 72, 120, 72, 20, 60, 120, 60,
    20, 52, 120, 52, 20, 40, 120, 40,
  ],
  C: [0, 0, 1],
  // Print, hidden and locked.
  F: 134,
  Subj: PDFHexString.fromText('Check the wording'),
  NM: PDFHexString.fromText('mark-42'),
  State: PDFName.of('Accepted'),
  StateModel: PDFName.of('Review'),
  Open: true,
  Lang: PDFString.of('en-US'),
  AP: { N: detailsSource.context.register(detailsSource.context.stream(
    '0 0 1 rg 0 0 100 32 re f',
    { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 32], Resources: {} })) },
})
detailsPage.node.addAnnot(detailsSource.context.register(detailsHighlight))
const detailsBytes = await detailsSource.save()

const detailsQuad = (top: number, fill: string, id: string): Layer => makeLayer({
  id,
  kind: 'shape',
  name: 'PDF P1 · Highlight',
  visible: false,
  shape: makeShape({
    shape: 'rect', x: 20, y: top, w: 100, h: 12,
    fill, fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
  }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
    sourceAnnotationSubtype: 'Highlight',
    sourcePdfRect: [20, 40, 120, 72],
    sourceColor: '#ffff00', defaultHidden: true,
  },
})
// The import remembers how the mark looked, so the export knows whether the
// user changed it. The key belongs to the mark of the import, so a layer the
// user changed does not match it.
const detailsLayer = (top: number, fill: string, id: string): Layer => {
  const layer = detailsQuad(top, fill, id)
  const imported = detailsQuad(top, '#ffff00', id)
  return {
    ...layer,
    pdfSource: { ...layer.pdfSource, sourceShapeKey: pdfLayerKey(imported) },
  }
}
const detailsDocument = {
  pdfSource: {
    bytes: new Uint8Array(detailsBytes),
    fileName: 'reviewed.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}
const detailsLayers = (markup: Layer[]): Layer[] => [
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  ...markup,
]
const detailsResult = await documentToVectorPdf(makeDoc(
  detailsLayers([detailsLayer(28, '#ffff00', 'quad-1'), detailsLayer(48, '#ffff00', 'quad-2')]),
  detailsDocument), appearanceOptions)
assert.equal(detailsResult.flattened, false, 'the page keeps its original content')
assert.equal(detailsResult.markupAnnotations, 2, 'both quads become annotations')
const detailsDoc = await loadPdf(detailsResult.blob)
const detailsAnnots = detailsDoc.getPage(0).node.Annots()!
assert.equal(detailsAnnots.size(), 2, 'the export carries both quads')
const detailsAnnot = detailsDoc.context.lookup(detailsAnnots.get(0), PDFDict)!
assert.equal(detailsAnnot.lookup(PDFName.of('Subj'), PDFHexString)?.decodeText(),
  'Check the wording', 'the subject of the source survives the export')
assert.equal(detailsAnnot.lookup(PDFName.of('NM'), PDFHexString)?.decodeText(), 'mark-42',
  'the name of the source survives the export')
assert.equal(detailsAnnot.get(PDFName.of('State'))?.toString(), '/Accepted',
  'the state of the source survives the export')
assert.equal(detailsAnnot.get(PDFName.of('StateModel'))?.toString(), '/Review',
  'the state model of the source survives the export')
assert.equal(detailsAnnot.get(PDFName.of('Open'))?.toString(), 'true',
  'the pop-up of the source stays open')
assert.equal(detailsAnnot.lookup(PDFName.of('Lang'), PDFString)?.decodeText(), 'en-US',
  'the language of the source survives the export')
assert.equal(detailsAnnot.get(PDFName.of('F'))?.toString(), '132',
  'the flags that change the behavior of the annotation are kept, the hidden flag is not')

// The appearance of the source covers both quads at once, so it cannot be
// copied onto one of them: every quad keeps its own mark.
for (let index = 0; index < detailsAnnots.size(); index++) {
  const annot = detailsDoc.context.lookup(detailsAnnots.get(index), PDFDict)!
  const stream = detailsDoc.context.lookup(
    annot.lookup(PDFName.of('AP'), PDFDict)!.get(PDFName.of('N')))
  assert.ok(stream instanceof PDFRawStream, 'the annotation has an appearance stream')
  const bbox = stream.dict.lookup(PDFName.of('BBox'), PDFArray)!.asArray()
    .map(value => Number(value.toString()))
  assert.equal(bbox[3], 12, 'the mark of a quad covers only that quad')
  const content = new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode())
  assert.doesNotMatch(content, /0 0 100 32 re/,
    'the mark of the source is not painted on every quad')
}

// The appearance of the source covers the whole annotation, so a mark the user
// changed takes the appearance of every quad of that annotation with it.
const detailsChanged = await documentToVectorPdf(makeDoc(
  detailsLayers([detailsLayer(28, '#00ff00', 'quad-1'), detailsLayer(48, '#ffff00', 'quad-2')]),
  detailsDocument), appearanceOptions)
assert.equal(detailsChanged.markupAnnotations, 2, 'both quads become annotations')
const detailsChangedDoc = await loadPdf(detailsChanged.blob)
const detailsChangedAnnots = detailsChangedDoc.getPage(0).node.Annots()!
for (let index = 0; index < detailsChangedAnnots.size(); index++) {
  const annot = detailsChangedDoc.context.lookup(detailsChangedAnnots.get(index), PDFDict)!
  const stream = detailsChangedDoc.context.lookup(
    annot.lookup(PDFName.of('AP'), PDFDict)!.get(PDFName.of('N')))
  assert.ok(stream instanceof PDFRawStream, 'the annotation has an appearance stream')
  const content = new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode())
  assert.doesNotMatch(content, /0 0 1 rg/,
    'the mark of the source does not show through the changed annotation')
}

// ---------- the border and the extra faces of an annotation survive ----------
// A reader draws the border of an annotation around its appearance, and it
// shows another face while the annotation is pressed. Both belong to the mark
// of the source, so they are kept while the mark is unchanged.
const borderSource = await PDFDocument.create()
const borderPage = borderSource.addPage([200, 100])
const borderFont = await borderSource.embedFont(StandardFonts.Helvetica)
borderPage.drawText('Reviewed text', { x: 20, y: 60, size: 10, font: borderFont })
const borderHighlight = borderSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [20, 40, 120, 52],
  QuadPoints: [20, 52, 120, 52, 20, 40, 120, 40],
  C: [0, 0, 1],
  Border: [0, 0, 1],
  BS: { Type: 'Border', W: 1, S: 'D' },
  AP: {
    N: borderSource.context.register(borderSource.context.stream(
      '0 0 1 rg 0 0 100 12 re f',
      { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 12], Resources: {} })),
    D: borderSource.context.register(borderSource.context.stream(
      '1 0 0 rg 0 0 100 12 re f',
      { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 12], Resources: {} })),
  },
})
borderPage.node.addAnnot(borderSource.context.register(borderHighlight))
const borderBytes = await borderSource.save()

const borderQuad = (fill: string, id: string): Layer => makeLayer({
  id,
  kind: 'shape',
  name: 'PDF P1 · Highlight',
  visible: false,
  shape: makeShape({
    shape: 'rect', x: 20, y: 48, w: 100, h: 12,
    fill, fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
  }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
    sourceAnnotationSubtype: 'Highlight',
    sourcePdfRect: [20, 40, 120, 52],
    sourceColor: '#ffff00', defaultHidden: true,
  },
})
const borderLayer = (fill: string, id: string): Layer => {
  const layer = borderQuad(fill, id)
  const imported = borderQuad('#ffff00', id)
  return {
    ...layer,
    pdfSource: { ...layer.pdfSource, sourceShapeKey: pdfLayerKey(imported) },
  }
}
const borderDocument = {
  pdfSource: {
    bytes: new Uint8Array(borderBytes),
    fileName: 'bordered.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}
const borderLayers = (markup: Layer[]): Layer[] => [
  makeLayer({
    kind: 'raster',
    name: 'PDF Page 1 · Visual reference',
    visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  ...markup,
]
const borderResult = await documentToVectorPdf(makeDoc(
  borderLayers([borderLayer('#ffff00', 'border-quad')]), borderDocument), appearanceOptions)
assert.equal(borderResult.markupAnnotations, 1, 'the highlight is written as an annotation')
const borderDoc = await loadPdf(borderResult.blob)
const borderAnnot = borderDoc.context.lookup(
  borderDoc.getPage(0).node.Annots()!.get(0), PDFDict)!
assert.equal(borderAnnot.lookup(PDFName.of('Border'), PDFArray)?.asArray()
  .map(value => Number(value.toString())).join(','), '0,0,1',
  'the width of the border of the source survives the export')
assert.equal(borderAnnot.lookup(PDFName.of('BS'), PDFDict)
  ?.lookup(PDFName.of('W'), PDFNumber)?.asNumber(), 1,
  'the style of the border of the source survives the export')
const borderAppearance = borderAnnot.lookup(PDFName.of('AP'), PDFDict)!
assert.ok(borderAppearance.get(PDFName.of('D')), 'the pressed face of the source survives')
const borderDown = borderDoc.context.lookup(borderAppearance.get(PDFName.of('D')))
assert.ok(borderDown instanceof PDFRawStream, 'the pressed face is a stream')
assert.match(new TextDecoder('latin1').decode(decodePDFRawStream(borderDown).decode()),
  /1 0 0 rg/, 'the pressed face of the source is the face of the export')

// The border belongs to the mark, so a mark the user changed does not keep the
// border of the source.
const borderChanged = await documentToVectorPdf(makeDoc(
  borderLayers([borderLayer('#00ff00', 'border-quad')]), borderDocument), appearanceOptions)
const borderChangedDoc = await loadPdf(borderChanged.blob)
const borderChangedAnnot = borderChangedDoc.context.lookup(
  borderChangedDoc.getPage(0).node.Annots()!.get(0), PDFDict)!
assert.equal(borderChangedAnnot.lookupMaybe(PDFName.of('BS'), PDFDict), undefined,
  'the changed mark does not keep the border of the source')
assert.equal(borderChangedAnnot.lookup(PDFName.of('AP'), PDFDict)?.get(PDFName.of('D')),
  undefined, 'the changed mark does not keep the pressed face of the source')

// ---------- the window of a note survives ----------
// The comment of a note lives in a pop-up window. The window is copied from
// the source, so the note opens the same way it did in the imported document.
const windowSource = await PDFDocument.create()
const windowPage = windowSource.addPage([200, 100])
const windowFont = await windowSource.embedFont(StandardFonts.Helvetica)
windowPage.drawText('Page with a note', { x: 20, y: 85, size: 10, font: windowFont })
const windowDict = windowSource.context.obj({
  Type: 'Annot', Subtype: 'Popup', Rect: [60, 40, 160, 80],
  Contents: PDFHexString.fromText('Check the crop'),
  AP: { N: windowSource.context.register(windowSource.context.stream(
    '0.9 0.9 0.9 rg 0 0 100 40 re f',
    { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40], Resources: {} })) },
})
const windowRef = windowSource.context.register(windowDict)
const windowNote = windowSource.context.obj({
  Type: 'Annot', Subtype: 'Text', Rect: [20, 40, 52, 72],
  Name: PDFName.of('Comment'),
  Contents: PDFHexString.fromText('Check the crop'),
  T: PDFHexString.fromText('Reviewer'),
  Popup: windowRef,
})
windowPage.node.addAnnot(windowSource.context.register(windowNote))
windowPage.node.addAnnot(windowRef)
const windowBytes = await windowSource.save()

const windowLayer = makeLayer({
  id: 'note-with-window',
  kind: 'shape',
  name: 'PDF P1 · Note: Check the crop',
  visible: false,
  shape: makeShape({
    shape: 'rect', x: 20, y: 28, w: 32, h: 32,
    fill: '#ffff00', fillOpacity: 100, stroke: '#000000', strokeWidth: 1,
  }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationNote',
    sourceAnnotationSubtype: 'Text',
    sourcePdfRect: [20, 40, 52, 72],
    sourceColor: '#ffff00', sourceIcon: 'Comment',
    sourceContents: 'Check the crop', sourceTitle: 'Reviewer',
    defaultHidden: true,
    sourceShapeKey: pdfLayerKey(makeLayer({
      kind: 'shape',
      shape: makeShape({
        shape: 'rect', x: 20, y: 28, w: 32, h: 32,
        fill: '#ffff00', fillOpacity: 100, stroke: '#000000', strokeWidth: 1,
      }),
    })),
  },
})
const windowResult = await documentToVectorPdf(makeDoc(
  detailsLayers([windowLayer]), {
    pdfSource: {
      bytes: new Uint8Array(windowBytes),
      fileName: 'noted.pdf',
      pageCount: 1,
      importedPages: [0],
    },
  }), appearanceOptions)
assert.equal(windowResult.flattened, false, 'the page keeps its original content')
assert.equal(windowResult.noteAnnotations, 1, 'the note is written as an annotation')
const windowDoc = await loadPdf(windowResult.blob)
const windowAnnots = windowDoc.getPage(0).node.Annots()!
assert.equal(windowAnnots.size(), 2, 'the note brings its window with it')
const windowNoteDict = windowDoc.context.lookup(windowAnnots.get(0), PDFDict)!
assert.equal(windowNoteDict.get(PDFName.of('Subtype'))?.toString(), '/Text',
  'the note is the first annotation of the page')
const windowPopupDict = windowDoc.context.lookup(windowAnnots.get(1), PDFDict)!
assert.equal(windowPopupDict.get(PDFName.of('Subtype'))?.toString(), '/Popup',
  'the window of the note is written as a pop-up')
assert.equal(windowPopupDict.get(PDFName.of('Parent'))?.toString(),
  windowAnnots.get(0).toString(), 'the window belongs to the note of the export')
assert.equal(windowPopupDict.get(PDFName.of('P'))?.toString(),
  windowDoc.getPage(0).ref.toString(), 'the window belongs to the page of the export')
assert.ok(windowPopupDict.lookup(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N')),
  'the window keeps the appearance of the source')
const windowRect = windowPopupDict.lookup(PDFName.of('Rect'), PDFArray)!.asArray()
  .map(value => Math.round(Number(value.toString()) * 100) / 100)
assert.deepEqual(windowRect, [60, 40, 160, 80],
  'the window keeps its place on the page')

// ---------- a reply points at the annotation it answers ----------
// A reply names the annotation it answers. The pointer of the source names an
// annotation of the source, so the export points at the annotation it wrote.
const replySource = await PDFDocument.create()
const replyPage = replySource.addPage([200, 100])
const replyFont = await replySource.embedFont(StandardFonts.Helvetica)
replyPage.drawText('Reviewed text', { x: 20, y: 85, size: 10, font: replyFont })
const replyParent = replySource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [20, 60, 120, 72],
  QuadPoints: [20, 72, 120, 72, 20, 60, 120, 60],
  Contents: PDFHexString.fromText('First comment'),
})
const replyParentRef = replySource.context.register(replyParent)
const replyChild = replySource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [20, 40, 120, 52],
  QuadPoints: [20, 52, 120, 52, 20, 40, 120, 40],
  Contents: PDFHexString.fromText('Second comment'),
  IRT: replyParentRef,
  RT: PDFName.of('R'),
})
replyPage.node.addAnnot(replyParentRef)
replyPage.node.addAnnot(replySource.context.register(replyChild))
const replyBytes = await replySource.save()

const replyLayer = (top: number, id: string, contents: string): Layer => makeLayer({
  id,
  kind: 'shape',
  name: 'PDF P1 · Highlight',
  visible: false,
  shape: makeShape({
    shape: 'rect', x: 20, y: top, w: 100, h: 12,
    fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
  }),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
    sourceAnnotationSubtype: 'Highlight',
    sourcePdfRect: top === 28 ? [20, 60, 120, 72] : [20, 40, 120, 52],
    sourceColor: '#ffff00', sourceContents: contents, defaultHidden: true,
    sourceShapeKey: pdfLayerKey(makeLayer({
      kind: 'shape',
      shape: makeShape({
        shape: 'rect', x: 20, y: top, w: 100, h: 12,
        fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
      }),
    })),
  },
})
const replyResult = await documentToVectorPdf(makeDoc(
  detailsLayers([
    replyLayer(28, 'reply-parent', 'First comment'),
    replyLayer(48, 'reply-child', 'Second comment'),
  ]), {
    pdfSource: {
      bytes: new Uint8Array(replyBytes),
      fileName: 'replied.pdf',
      pageCount: 1,
      importedPages: [0],
    },
  }), appearanceOptions)
assert.equal(replyResult.markupAnnotations, 2, 'both comments become annotations')
const replyDoc = await loadPdf(replyResult.blob)
const replyAnnots = replyDoc.getPage(0).node.Annots()!
assert.equal(replyAnnots.size(), 2, 'the export carries both comments')
const replyChildDict = replyDoc.context.lookup(replyAnnots.get(1), PDFDict)!
assert.equal(replyChildDict.get(PDFName.of('IRT'))?.toString(), replyAnnots.get(0).toString(),
  'the reply points at the comment it answers')
assert.equal(replyChildDict.get(PDFName.of('RT'))?.toString(), '/R',
  'the kind of the reply survives the export')

// ---------- the flags of the form of the source survive ----------
// The signature flags tell a reader that the document holds signatures. The
// need-appearance flag is not copied: the export writes the appearance of every
// field itself, so a reader must not build them again and lose the look of the
// imported controls.
const flagsSource = await PDFDocument.create()
const flagsPage = flagsSource.addPage([200, 100])
const flagsFont = await flagsSource.embedFont(StandardFonts.Helvetica)
flagsPage.drawText('Signed form', { x: 20, y: 85, size: 10, font: flagsFont })
const flagsField = flagsSource.context.register(flagsSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('Name'),
  Rect: [20, 40, 120, 60], V: PDFString.of('Ada'),
}))
flagsPage.node.set(PDFName.of('Annots'), flagsSource.context.obj([flagsField]))
flagsSource.catalog.set(PDFName.of('AcroForm'), flagsSource.context.register(
  flagsSource.context.obj({
    Fields: flagsSource.context.obj([flagsField]),
    DA: PDFString.of('/Helv 0 Tf 0 g'),
    SigFlags: PDFNumber.of(3),
    NeedAppearances: PDFBool.True,
  })))
const flagsBytes = await flagsSource.save()
const flagsResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'text',
    name: 'PDF P1 · Field: Name',
    text: makeText({ content: 'Ada', x: 22, y: 32, fontSize: 14 }),
    pdfSource: {
      sourceFormat: 'pdf', editableObject: 'formText',
      sourceFieldName: 'Name', sourceWidgetRect: [20, 30, 100, 20],
    },
  }),
], {
  pdfSource: {
    bytes: new Uint8Array(flagsBytes),
    fileName: 'signed-form.pdf',
    pageCount: 1,
    importedPages: [0],
  },
}), { ...options(), textFields: true })
assert.equal(flagsResult.textFields, 1, 'the field of the source is written again')
const flagsDoc = await loadPdf(flagsResult.blob)
const flagsForm = flagsDoc.catalog.lookup(PDFName.of('AcroForm'), PDFDict)!
assert.equal(flagsForm.get(PDFName.of('SigFlags'))?.toString(), '3',
  'the signature flags of the source survive the export')
assert.equal(flagsForm.get(PDFName.of('NeedAppearances')), undefined,
  'the export does not ask the reader to build the appearances again')

// ---------- the action of a comment survives ----------
// A comment can open a page or a file when it is clicked. The action belongs to
// the comment and not to its mark, so it is kept even when the mark changes.
const commentSource = await PDFDocument.create()
const commentPage = commentSource.addPage([200, 100])
const commentFont = await commentSource.embedFont(StandardFonts.Helvetica)
commentPage.drawText('Reviewed text', { x: 20, y: 60, size: 10, font: commentFont })
commentPage.node.addAnnot(commentSource.context.register(commentSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [20, 40, 120, 52],
  QuadPoints: [20, 52, 120, 52, 20, 40, 120, 40],
  C: [0, 0, 1],
  A: commentSource.context.obj({
    S: 'URI', URI: PDFString.of('https://example.com/review'),
  }),
})))
const commentBytes = await commentSource.save()
const commentDocument = {
  pdfSource: {
    bytes: new Uint8Array(commentBytes), fileName: 'action.pdf',
    pageCount: 1, importedPages: [0],
  },
}
const commentMarkup = (fill: string): Layer => {
  const layer = makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Highlight',
    visible: false,
    shape: makeShape({
      shape: 'rect', x: 20, y: 48, w: 100, h: 12,
      fill, fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
      sourceAnnotationSubtype: 'Highlight',
      sourcePdfRect: [20, 40, 120, 52],
      sourceColor: '#ffff00', defaultHidden: true,
    },
  })
  const imported = makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Highlight',
    visible: false,
    shape: makeShape({
      shape: 'rect', x: 20, y: 48, w: 100, h: 12,
      fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
    }),
    pdfSource: layer.pdfSource,
  })
  return { ...layer, pdfSource: { ...layer.pdfSource, sourceShapeKey: pdfLayerKey(imported) } }
}
const commentResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  commentMarkup('#ffff00'),
], commentDocument), appearanceOptions)
assert.equal(commentResult.markupAnnotations, 1, 'the highlight is written as an annotation')
const commentDoc = await loadPdf(commentResult.blob)
const commentAnnot = commentDoc.context.lookup(
  commentDoc.getPage(0).node.Annots()!.get(0), PDFDict)!
const commentUri = commentAnnot.lookup(PDFName.of('A'), PDFDict)
  ?.lookup(PDFName.of('URI'), PDFString)?.decodeText()
assert.equal(commentUri, 'https://example.com/review',
  'the action of the comment survives the export')
// A web address with an unsafe scheme is left out. The page of this source has
// no content of its own, so it is written from its layers: the comment of the
// source still has to survive.
const unsafeSource = await PDFDocument.create()
const unsafePage = unsafeSource.addPage([200, 100])
unsafePage.node.addAnnot(unsafeSource.context.register(unsafeSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [20, 40, 120, 52],
  QuadPoints: [20, 52, 120, 52, 20, 40, 120, 40],
  C: [0, 0, 1],
  A: unsafeSource.context.obj({ S: 'URI', URI: PDFString.of('javascript:alert(1)') }),
})))
const unsafeBytes = await unsafeSource.save()
const unsafeResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  commentMarkup('#ffff00'),
], {
  pdfSource: {
    bytes: new Uint8Array(unsafeBytes), fileName: 'unsafe.pdf',
    pageCount: 1, importedPages: [0],
  },
}), appearanceOptions)
const unsafeDoc = await loadPdf(unsafeResult.blob)
const unsafeAnnots = unsafeDoc.getPage(0).node.Annots()
assert.equal(unsafeAnnots?.size() ?? 0, 1,
  'the comment of a page without content survives the export')
const unsafeAnnot = unsafeDoc.context.lookup(unsafeAnnots!.get(0), PDFDict)!
assert.equal(unsafeAnnot.lookupMaybe(PDFName.of('A'), PDFDict), undefined,
  'an unsafe web address is not copied into the export')

// ---------- the look of an ink annotation survives ----------
// The opacity and the interior colour belong to the mark of the source, so they
// are kept while the mark is unchanged.
const lookSource = await PDFDocument.create()
const lookPage = lookSource.addPage([200, 100])
lookPage.node.addAnnot(lookSource.context.register(lookSource.context.obj({
  Type: 'Annot', Subtype: 'Ink', Rect: [20, 10, 60, 30],
  InkList: [[20, 10, 60, 30]],
  C: [1, 0, 0], IC: [0, 1, 0], CA: 0.7,
})))
const lookBytes = await lookSource.save()
const lookAnchors = [
  { x: 20, y: 10, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
  { x: 60, y: 10, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
  { x: 60, y: 30, inX: 0, inY: 0, outX: 0, outY: 0, pair: false },
]
const lookLayer = (stroke: string): Layer => {
  const layer = makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Ink 1: A stroke',
    visible: false,
    shape: makeShape({
      shape: 'path', x: 20, y: 10, w: 40, h: 20,
      fill: null, fillOpacity: 0,
      stroke, strokeWidth: 2, strokeOpacity: 70,
      pathAnchors: lookAnchors, pathClosed: false,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationInk',
      sourceAnnotationSubtype: 'Ink',
      sourcePdfRect: [20, 10, 60, 30],
      sourceColor: '#ff0000', sourceInteriorColor: '#00ff00',
      defaultHidden: true,
    },
  })
  const imported = makeLayer({
    kind: 'shape',
    name: 'PDF P1 · Ink 1: A stroke',
    visible: false,
    shape: makeShape({
      shape: 'path', x: 20, y: 10, w: 40, h: 20,
      fill: null, fillOpacity: 0,
      stroke: '#ff0000', strokeWidth: 2, strokeOpacity: 70,
      pathAnchors: lookAnchors, pathClosed: false,
    }),
    pdfSource: layer.pdfSource,
  })
  return { ...layer, pdfSource: { ...layer.pdfSource, sourceShapeKey: pdfLayerKey(imported) } }
}
const lookResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    kind: 'raster', name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: fakeCanvas(200, 100),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true, rasterScale: 1,
      sourceUserUnit: 1,
    },
  }),
  lookLayer('#ff0000'),
], {
  pdfSource: {
    bytes: new Uint8Array(lookBytes), fileName: 'ink.pdf',
    pageCount: 1, importedPages: [0],
  },
}), appearanceOptions)
assert.equal(lookResult.drawingAnnotations, 1, 'the ink is written as an annotation')
const lookDoc = await loadPdf(lookResult.blob)
const lookAnnot = lookDoc.context.lookup(
  lookDoc.getPage(0).node.Annots()!.get(0), PDFDict)!
assert.equal(lookAnnot.lookup(PDFName.of('CA'), PDFNumber)?.asNumber(), 0.7,
  'the opacity of the source survives the export')
assert.equal(lookAnnot.lookup(PDFName.of('IC'), PDFArray)?.asArray()
  .map(value => Number(value.toString())).join(','), '0,1,0',
  'the interior colour of the source survives the export')

// ---------- durable PDF ownership and strict source-page membership ----------
// A reopened project keeps the identity and the imported-page set even when
// the original PDF bytes are gone. A foreign identity or a page that was not
// imported must not be treated as source content of the destination document.
assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf', pageNumber: 3 }), 3,
  'a canonical one-based source page is accepted')
for (const invalidPage of ['3', 3.5, Number.MAX_SAFE_INTEGER + 1, 0, -1, NaN, Infinity]) {
  assert.equal(pdfSourcePageNumberForExport({ sourceFormat: 'pdf', pageNumber: invalidPage }), null,
    `the non-canonical source page ${String(invalidPage)} is rejected`)
}

const ownershipPixelCanvas = (): HTMLCanvasElement => {
  const canvas = new PixelCanvas(40, 20)
  canvas.fill([30, 90, 210, 255])
  return asHtmlCanvas(canvas)
}
const ownershipLayers = [
  makeLayer({
    id: 'owned-page', kind: 'raster', name: 'Owned page',
    canvas: ownershipPixelCanvas(), mask: fakeCanvas(40, 20),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      sourcePdfId: 'destination', rasterScale: 1, sourceUserUnit: 1,
    },
  }),
  makeLayer({
    id: 'foreign-page', kind: 'raster', name: 'Foreign page',
    canvas: ownershipPixelCanvas(), mask: fakeCanvas(40, 20),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, sourcePdfId: 'foreign',
    },
  }),
  makeLayer({
    id: 'unimported-page', kind: 'raster', name: 'Unimported page',
    canvas: ownershipPixelCanvas(), mask: fakeCanvas(40, 20),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 2, sourcePdfId: 'destination',
    },
  }),
  makeLayer({
    id: 'ordinary-shape', kind: 'shape', name: 'Ordinary shape',
    shape: makeShape(),
  }),
]
const preparedOwnershipLayers = new Map<string, Layer>()
const ownershipResult = await documentToVectorPdf(makeDoc(ownershipLayers, {
  pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0] },
}), {
  ...options(),
  prepareLayer: layer => {
    preparedOwnershipLayers.set(layer.name, layer)
    return layer.canvas
  },
})
assert.equal(ownershipResult.pages, 1,
  'ownership-only reopen does not create pages for foreign or unimported provenance')
assert.equal(ownershipResult.flattened, false,
  'ownership-only reopen can still write the ordinary artwork structurally')
assert.equal(ownershipResult.vectorLayers, 1,
  'ordinary artwork remains a vector layer')
assert.equal(preparedOwnershipLayers.size, 3,
  'every raster layer reaches the exporter')
assert.equal(preparedOwnershipLayers.get('Owned page')?.pdfSource?.sourcePdfId, 'destination',
  'an imported page with the owned identity keeps its provenance')
for (const detachedName of ['Foreign page', 'Unimported page']) {
  assert.equal(preparedOwnershipLayers.get(detachedName)?.pdfSource, undefined,
    `${detachedName} is exporter-neutral after ownership is resolved`)
}
assert.equal((await loadPdf(ownershipResult.blob)).getPageCount(), 1,
  'the reopened project writes one owned PDF page')

// ---------- a deletion tombstone is handled by the destination source ----------
// The tombstone belongs to the destination PDF, so the matching source
// annotation is not carried back. A tombstone from another PDF cannot hide an
// annotation of the destination.
const tombstoneVisual = new PixelCanvas(40, 20)
tombstoneVisual.fill([30, 90, 210, 255])
const tombstoneLayer = makeLayer({
  id: 'tombstone-reference', kind: 'raster', name: 'PDF Page 1 · Visual reference',
  visible: true, canvas: asHtmlCanvas(tombstoneVisual),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
    sourcePdfId: 'destination', rasterScale: 1, sourceUserUnit: 1,
  },
})
const tombstoneDocument = {
  pdfSource: {
    bytes: new Uint8Array(objectBytes),
    fileName: 'objects.pdf',
    sourcePdfId: 'destination',
    pageCount: 2,
    importedPages: [0, 1],
  },
  pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0, 1] },
}
const ownedTombstoneResult = await documentToVectorPdf(makeDoc([
  tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination'),
], {
  ...tombstoneDocument,
  pdfHandledAnnotations: [{
    pageNumber: 1,
    subtype: 'Highlight',
    rect: [20, 40, 120, 52],
    form: false,
    sourcePdfId: 'destination',
    canvasRect: [15, 7, 10, 6],
  }],
}), options())
assert.equal(ownedTombstoneResult.carriedAnnotations, 1,
  'the matching deleted annotation is not carried back')
const ownedTombstoneDoc = await loadPdf(ownedTombstoneResult.blob)
const ownedTombstoneAnnots = ownedTombstoneDoc.getPage(0).node.Annots()
assert.equal(ownedTombstoneAnnots?.size() ?? 0, 1,
  'only the unrelated source annotation is carried')
const ownedTombstoneDicts = (ownedTombstoneAnnots?.asArray() ?? []).map(entry =>
  entry instanceof PDFDict ? entry : ownedTombstoneDoc.context.lookup(entry))
assert.equal(ownedTombstoneDicts.some(dict =>
  dict instanceof PDFDict && dict.get(PDFName.of('Subtype'))?.toString() === '/Highlight'), false,
  'the deleted source annotation is absent from the export')
assert.equal(ownedTombstoneDicts.some(dict =>
  dict instanceof PDFDict && dict.get(PDFName.of('Subtype'))?.toString() === '/RichMedia'), true,
  'an unrelated source annotation still survives')

// PDF.js and pdf-lib spell the same indirect annotation reference
// differently. Their canonical identities must match, and an exact identity
// must resolve the source annotation without a geometry fallback.
const canonicalHighlightId = `${objectHighlightRef.objectNumber}R${objectHighlightRef.generationNumber}`
const pdfJsHighlightId = `${objectHighlightRef.objectNumber}R`
const pdfLibHighlightId = objectHighlightRef.toString()
assert.equal(normalizePdfAnnotationId(pdfJsHighlightId), canonicalHighlightId,
  'the PDF.js annotation identity is canonicalized with its generation')
assert.equal(normalizePdfAnnotationId(pdfLibHighlightId), canonicalHighlightId,
  'the pdf-lib annotation identity is canonicalized to the same stable key')
const exactIdentityTombstoneResult = await documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
  ...tombstoneDocument,
  pdfHandledAnnotations: [{
    pageNumber: 1,
    subtype: 'Highlight',
    rect: [20, 40, 120, 52],
    form: false,
    sourcePdfId: 'destination',
    sourceAnnotationId: pdfJsHighlightId,
    sourceIdentityState: 'exact',
    canvasRect: [15, 7, 10, 6],
  }],
}), options())
const exactIdentityTombstoneDoc = await loadPdf(exactIdentityTombstoneResult.blob)
const exactIdentityTombstoneAnnots = exactIdentityTombstoneDoc.getPage(0).node.Annots()
const exactIdentityTombstoneDicts = (exactIdentityTombstoneAnnots?.asArray() ?? []).map(entry =>
  entry instanceof PDFDict ? entry : exactIdentityTombstoneDoc.context.lookup(entry))
assert.equal(exactIdentityTombstoneDicts.some(dict =>
  dict instanceof PDFDict && dict.get(PDFName.of('Subtype'))?.toString() === '/Highlight'), false,
  'an exact PDF.js annotation identity removes the matching source annotation')
assert.equal(exactIdentityTombstoneDicts.some(dict =>
  dict instanceof PDFDict && dict.get(PDFName.of('Subtype'))?.toString() === '/RichMedia'), true,
  'an exact annotation identity leaves an unrelated source annotation intact')

// Direct annotations have no indirect object identity. Their durable fallback
// is a display ordinal local to one subtype/rectangle tuple, so deleting the
// second of two identical highlights must not delete the first one.
const tupleOrdinalSource = await PDFDocument.create()
const tupleOrdinalPage = tupleOrdinalSource.addPage([200, 100])
const tupleOrdinalAnnotations: PDFDict[] = []
for (let index = 0; index < 2; index++) {
  tupleOrdinalAnnotations.push(tupleOrdinalSource.context.obj({
    Type: 'Annot', Subtype: 'Highlight', Rect: [20, 40, 120, 52],
    QuadPoints: [20, 52, 120, 52, 20, 40, 120, 40],
    Contents: PDFHexString.fromText(`Ordinal ${index}`),
    AP: { N: tupleOrdinalSource.context.register(tupleOrdinalSource.context.flateStream(
      new TextEncoder().encode('1 0 0 rg 0 0 100 12 re f'),
      { Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: [0, 0, 100, 12], Resources: {} })) },
  }))
}
// Keep both dictionaries direct in the page's annotation array. Direct
// annotations have no indirect object identity, so the durable tuple-local
// display ordinal is the only safe fallback.
tupleOrdinalPage.node.set(PDFName.of('Annots'), tupleOrdinalSource.context.obj(
  tupleOrdinalAnnotations,
))
const tupleOrdinalBytes = await tupleOrdinalSource.save()
const ordinalTombstoneResult = await documentToVectorPdf(makeDoc([tombstoneLayer], {
  pdfSource: {
    bytes: new Uint8Array(tupleOrdinalBytes),
    fileName: 'ordinal-annotations.pdf',
    sourcePdfId: 'destination',
    pageCount: 1,
    importedPages: [0],
  },
  pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0] },
  pdfHandledAnnotations: [{
    pageNumber: 1,
    subtype: 'Highlight',
    rect: [20, 40, 120, 52],
    form: false,
    sourcePdfId: 'destination',
    sourceAnnotationOrdinal: 1,
    sourceIdentityState: 'exact',
    canvasRect: [15, 7, 10, 6],
  }],
}), options())
assert.equal(ordinalTombstoneResult.carriedAnnotations, 1,
  'a tuple-local ordinal tombstone suppresses exactly one identical annotation')
const ordinalTombstoneDoc = await loadPdf(ordinalTombstoneResult.blob)
const ordinalTombstoneAnnots = ordinalTombstoneDoc.getPage(0).node.Annots()
assert.equal(ordinalTombstoneAnnots?.size() ?? 0, 1,
  'the identical annotation outside the tombstoned ordinal remains in the export')

// Annotation-recovery overflow is durable export-critical provenance. An
// affected source page cannot be written as though every link and form
// semantic had been recovered.
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfSource: {
      ...tombstoneDocument.pdfSource,
      annotationOverflowPages: [1],
    },
    pdfSourceOwnership: {
      sourcePdfId: 'destination',
      importedPages: [0, 1],
      annotationOverflowPages: [1],
    },
  }), options()),
  /annotation recovery was incomplete/,
  'PDF export fails closed on a page whose annotation recovery overflowed',
)

// The navigation of the source is document-wide. A failure or a limit during
// its recovery loses a target that no editor layer represents, so the marker
// is durable and the export fails closed for the whole document.
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfSource: {
      ...tombstoneDocument.pdfSource,
      navigationIncomplete: true,
    },
    pdfSourceOwnership: {
      sourcePdfId: 'destination',
      importedPages: [0, 1],
      navigationIncomplete: true,
    },
  }), options()),
  /navigation recovery was incomplete/,
  'PDF export fails closed when the navigation of the source was not recovered completely',
)

// Malformed navigation evidence is not a missing marker: it fails closed.
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfSourceOwnership: {
      sourcePdfId: 'destination',
      importedPages: [0, 1],
      navigationIncomplete: 'yes',
    } as unknown as PsDocument['pdfSourceOwnership'],
  }), options()),
  /malformed durable navigation ownership/,
  'a malformed navigation marker fails closed',
)

// The durable and the retained evidence of the navigation must agree.
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfSourceOwnership: {
      sourcePdfId: 'destination',
      importedPages: [0, 1],
      navigationIncomplete: true,
    },
  }), options()),
  /reconcile durable and retained navigation ownership/,
  'durable and retained navigation evidence that disagree fail closed',
)

// Every page the document owns becomes a page of the export. A page without a
// group would disappear from the result without a trace.
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer], {
    ...tombstoneDocument,
    pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0, 1] },
  }), options()),
  /has no group/,
  'an owned page without a page group fails closed',
)

// Tombstone identity evidence is strict. A malformed identity, an identity
// that names no source annotation and a content record without its explicit
// discriminator all fail closed instead of being downgraded to geometry.
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfHandledAnnotations: [{
      pageNumber: 1,
      subtype: 'Highlight',
      rect: [20, 40, 120, 52],
      form: false,
      sourcePdfId: 'destination',
      sourceAnnotationId: 'not-a-pdf-object',
      sourceIdentityState: 'exact',
      canvasRect: [15, 7, 10, 6],
    }],
  }), options()),
  /unresolved deletion tombstone/,
  'a malformed tombstone identity fails PDF export closed',
)
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfHandledAnnotations: [{
      pageNumber: 1,
      subtype: 'Highlight',
      rect: [20, 40, 120, 52],
      form: false,
      sourcePdfId: 'destination',
      sourceAnnotationId: '999R0',
      sourceIdentityState: 'exact',
      canvasRect: [15, 7, 10, 6],
    }],
  }), options()),
  /cannot be resolved exactly/,
  'an unmatched owned tombstone fails PDF export closed',
)
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfHandledAnnotations: [{
      pageNumber: 1,
      subtype: 'Highlight',
      rect: [20, 40, 120, 52],
      form: false,
      sourceIdentityState: 'exact',
      canvasRect: [15, 7, 10, 6],
    }],
  }), options()),
  /cannot prove that a deletion tombstone/,
  'a tombstone without proven source ownership fails PDF export closed',
)
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfHandledAnnotations: [{
      pageNumber: 1,
      subtype: 'Text',
      rect: [15, 7, 25, 13],
      form: false,
      sourcePdfId: 'destination',
      sourceObjectKey: 'pdf:p1:text:0',
      canvasRect: [15, 7, 10, 6],
    }],
  }), options()),
  /without an identity discriminator/,
  'recovered content without an explicit discriminator fails PDF export closed',
)
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfHandledAnnotations: [{
      pageNumber: 1,
      subtype: 'Text',
      rect: [15, 7, 25, 13],
      form: false,
      sourcePdfId: 'destination',
      sourceObjectKind: 'text',
      sourceObjectKey: 'pdf:p2:text:wrong-page',
      sourceIdentityState: 'exact',
      canvasRect: [15, 7, 10, 6],
    }],
  }), options()),
  /unresolved identity/,
  'recovered content with a page-mismatched key fails PDF export closed',
)
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfHandledAnnotations: [{
      pageNumber: 1,
      subtype: 'Text',
      rect: [15, 7, 25, 13],
      form: false,
      sourcePdfId: 'destination',
      sourceObjectKind: 'text',
      sourceObjectKey: 'pdf:p1:vector:wrong-kind',
      sourceIdentityState: 'exact',
      canvasRect: [15, 7, 10, 6],
    }],
  }), options()),
  /unresolved identity/,
  'recovered content with a kind-mismatched key fails PDF export closed',
)
await assert.rejects(
  documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
    ...tombstoneDocument,
    pdfHandledAnnotations: [{
      pageNumber: 1,
      subtype: 'Text',
      rect: [15, 7, 25, 13],
      form: false,
      sourcePdfId: 'destination',
      sourceObjectKind: 'text',
      sourceIdentityState: 'exact',
      canvasRect: [15, 7, 10, 6],
    }],
  }), options()),
  /unresolved identity/,
  'recovered content without a stable key fails PDF export closed',
)

const foreignTombstoneResult = await documentToVectorPdf(makeDoc([tombstoneLayer, makeObjectWidgetLayer('destination'), makeObjectPageLayer(2, 'destination')], {
  ...tombstoneDocument,
  pdfHandledAnnotations: [{
    pageNumber: 1,
    subtype: 'Highlight',
    rect: [20, 40, 120, 52],
    form: false,
    sourcePdfId: 'foreign',
    canvasRect: [15, 7, 10, 6],
  }],
}), options())
assert.equal(foreignTombstoneResult.carriedAnnotations, 2,
  'a foreign tombstone does not suppress an annotation of the destination')
const foreignTombstoneDoc = await loadPdf(foreignTombstoneResult.blob)
const foreignTombstoneAnnots = foreignTombstoneDoc.getPage(0).node.Annots()
const foreignTombstoneDicts = (foreignTombstoneAnnots?.asArray() ?? []).map(entry =>
  entry instanceof PDFDict ? entry : foreignTombstoneDoc.context.lookup(entry))
assert.equal(foreignTombstoneDicts.some(dict =>
  dict instanceof PDFDict && dict.get(PDFName.of('Subtype'))?.toString() === '/Highlight'), true,
  'the destination annotation remains when only a foreign tombstone matches')

// ---------- explicit hiding redacts a structured visual reference ----------
const structuredRedactionCanvas = new PixelCanvas(40, 20)
structuredRedactionCanvas.fill([30, 90, 210, 255])
let structuredPreparedCanvas: PixelCanvas | null = null
const structuredRedactionResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    id: 'structured-reference', kind: 'raster', name: 'PDF Page 1 · Visual reference',
    visible: true, canvas: asHtmlCanvas(structuredRedactionCanvas),
    mask: fakeCanvas(40, 20),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }),
  makeLayer({
    id: 'explicitly-hidden-annotation', kind: 'shape',
    name: 'PDF P1 · Highlight: Hidden',
    visible: false,
    shape: makeShape({
      shape: 'rect', x: 15, y: 7, w: 10, h: 6,
      fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
      sourceAnnotationSubtype: 'Highlight',
      sourceAnnotationRect: [15, 7, 10, 6],
      sourcePdfRect: [15, 7, 25, 13],
      defaultHidden: false,
    },
  }),
  makeLayer({
    id: 'structured-vector', kind: 'shape', name: 'Structured vector',
    shape: makeShape(),
  }),
]), {
  ...options(),
  prepareLayer: layer => {
    if (layer.id === 'structured-reference' && layer.canvas instanceof PixelCanvas) {
      structuredPreparedCanvas = layer.canvas
    }
    return layer.canvas
  },
})
assert.equal(structuredRedactionResult.flattened, false,
  'the redacted visual reference remains in a structured export')
assert.equal(structuredRedactionResult.markupAnnotations, 0,
  'an explicitly hidden annotation does not return structurally')
assert.ok(structuredPreparedCanvas,
  'the structured exporter receives the redacted visual reference')
assert.equal((structuredPreparedCanvas as PixelCanvas).pixel(19, 9)[3], 0,
  'the hidden annotation is redacted from the cloned visual reference')
assert.equal(structuredRedactionCanvas.pixel(19, 9)[3], 255,
  'redaction does not mutate the live visual-reference canvas')
const structuredRedactionDoc = await loadPdf(structuredRedactionResult.blob)
const structuredRedactionPage = structuredRedactionDoc.getPage(0)
assert.equal(imageXObjectCount(structuredRedactionPage), 1,
  'the structured export embeds the visual reference once')
const structuredMasks = imageAlphaMasks(structuredRedactionPage)
assert.equal(structuredMasks.length, 1,
  'the structured visual reference carries its transparency mask')
const structuredMask = structuredMasks[0]
const structuredMaskOffset = 9 * structuredMask.width + 19
assert.equal(structuredMask.alpha[structuredMaskOffset], 0,
  'the exported image has a transparent hole where the annotation was hidden')
assert.equal(structuredMask.alpha[2 * structuredMask.width + 2], 255,
  'the rest of the exported image stays opaque')

// A link is a transparent hit area, not a painted mark. Hiding it must remove
// the link without punching a hole through the artwork underneath it.
const linkRedactionCanvas = new PixelCanvas(40, 20)
linkRedactionCanvas.fill([30, 90, 210, 255])
let linkPreparedCanvas: PixelCanvas | null = null
const linkRedactionResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    id: 'link-redaction-reference', kind: 'raster', name: 'PDF Page 1 · Visual reference',
    visible: true, canvas: asHtmlCanvas(linkRedactionCanvas),
    mask: fakeCanvas(40, 20),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }),
  makeLayer({
    id: 'explicitly-hidden-link', kind: 'shape', name: 'PDF P1 · Link: Hidden',
    visible: false,
    shape: makeShape({
      shape: 'rect', x: 15, y: 7, w: 10, h: 6,
      fill: '#00000000', fillOpacity: 0, stroke: null, strokeWidth: 0, strokeOpacity: 0,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'link',
      sourceAnnotationSubtype: 'Link',
      sourceAnnotationRect: [15, 7, 10, 6], sourcePdfRect: [15, 7, 25, 13],
      defaultHidden: false,
    },
  }),
  makeLayer({
    id: 'link-redaction-vector', kind: 'shape', name: 'Structured vector',
    shape: makeShape(),
  }),
]), {
  ...options(),
  prepareLayer: layer => {
    if (layer.id === 'link-redaction-reference' && layer.canvas instanceof PixelCanvas) {
      linkPreparedCanvas = layer.canvas
    }
    return layer.canvas
  },
})
assert.equal(linkRedactionResult.flattened, false,
  'the link test remains a structured export')
assert.equal(linkRedactionResult.linkAnnotations, 0,
  'an explicitly hidden link does not return structurally')
assert.ok(linkPreparedCanvas,
  'the structured exporter receives the visual reference for the link test')
assert.equal((linkPreparedCanvas as PixelCanvas).pixel(19, 9)[3], 255,
  'hiding a link does not erase the artwork beneath its hit area')
assert.equal(linkRedactionCanvas.pixel(19, 9)[3], 255,
  'the live visual reference under a hidden link stays untouched')

// ---------- deletion redacts a flattened one-page visual reference ----------
const flattenedRedactionCanvas = new PixelCanvas(40, 20)
flattenedRedactionCanvas.fill([30, 90, 210, 255])
let flattenedPreparedCanvas: PixelCanvas | null = null
let flattenedCompositeCalls = 0
const flattenedRedactionResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    id: 'flattened-reference', kind: 'raster', name: 'PDF Page 1 · Visual reference',
    visible: true, canvas: asHtmlCanvas(flattenedRedactionCanvas),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      sourcePdfId: 'destination', rasterScale: 1, sourceUserUnit: 1,
    },
  }),
], {
  channelTarget: 'r',
  pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0] },
  pdfHandledAnnotations: [{
    pageNumber: 1,
    subtype: 'Highlight',
    rect: [20, 40, 120, 52],
    form: false,
    sourcePdfId: 'destination',
    canvasRect: [15, 7, 10, 6],
  }],
}), {
  ...options(),
  flatten: () => {
    flattenedCompositeCalls++
    return asHtmlCanvas(new PixelCanvas(40, 20))
  },
  flattenPage: layers => {
    const reference = layers.find(layer => layer.id === 'flattened-reference')
    if (reference?.canvas instanceof PixelCanvas) flattenedPreparedCanvas = reference.canvas
    return reference?.canvas ?? null
  },
})
assert.equal(flattenedRedactionResult.flattened, true,
  'the channel-target fallback flattens the page')
assert.equal(flattenedCompositeCalls, 0,
  'a one-page PDF uses the per-page renderer instead of the document composite')
assert.ok(flattenedPreparedCanvas,
  'the per-page renderer receives the redacted visual reference')
assert.equal((flattenedPreparedCanvas as PixelCanvas).pixel(19, 9)[3], 0,
  'the deleted object is redacted before the page is flattened')
assert.equal(flattenedRedactionCanvas.pixel(19, 9)[3], 255,
  'the flattened redactor does not mutate the live canvas')
const flattenedRedactionDoc = await loadPdf(flattenedRedactionResult.blob)
const flattenedJpegs = await pageJpegPixels(flattenedRedactionDoc.getPage(0))
assert.equal(flattenedJpegs.length, 1,
  'the flattened page has one embedded image')
const flattenedJpeg = flattenedJpegs[0]
const flattenedRedactedOffset = (9 * flattenedJpeg.width + 19) * 3
const flattenedOutsideOffset = (2 * flattenedJpeg.width + 2) * 3
assert.ok(flattenedJpeg.data[flattenedRedactedOffset] > 245 &&
  flattenedJpeg.data[flattenedRedactedOffset + 1] > 245 &&
  flattenedJpeg.data[flattenedRedactedOffset + 2] > 245,
  'the flattened image paints the redacted area as the white page background')
assert.ok(flattenedJpeg.data[flattenedOutsideOffset] < 70 &&
  flattenedJpeg.data[flattenedOutsideOffset + 1] < 120 &&
  flattenedJpeg.data[flattenedOutsideOffset + 2] > 170,
  'the flattened image keeps the visible artwork outside the redacted area')

// ---------- recovered page content is removed safely in every output path ------
// Text, vectors and images are baked into the imported page raster. Hiding,
// excluding or deleting one therefore has to redact its original rendered
// bounds as well as omit its structure. A moved layer must not move the
// redaction area: the baked mark stayed at its import-time location.
const recoveredContentKinds = ['text', 'vector', 'image'] as const
const recoveredSourceObjectKey = (
  kind: typeof recoveredContentKinds[number],
): string => kind === 'image' ? 'pdf:p1:image:0:0' : `pdf:p1:${kind}:0`
const recoveredContentLayer = (
  kind: typeof recoveredContentKinds[number],
  id: string,
  visible: boolean,
  defaultHidden: boolean,
  sourceCanvasRect?: number[],
): Layer => {
  const common = {
    id,
    name: `Recovered ${kind}`,
    visible,
    opacity: 100,
    pdfSource: {
      sourceFormat: 'pdf' as const,
      pageNumber: 1,
      sourcePdfId: 'destination',
      editableObject: kind,
      sourceObjectKey: recoveredSourceObjectKey(kind),
      defaultHidden,
      ...(sourceCanvasRect ? { sourceCanvasRect } : {}),
    },
  }
  if (kind === 'text') {
    return makeLayer({
      ...common,
      kind: 'text',
      text: makeText({ content: `Recovered ${kind}`, x: 30, y: 20 }),
    })
  }
  if (kind === 'vector') {
    return makeLayer({
      ...common,
      kind: 'shape',
      shape: makeShape({ x: 30, y: 20, w: 10, h: 6 }),
    })
  }
  return makeLayer({
    ...common,
    kind: 'raster',
    canvas: fakeCanvas(10, 6),
    offsetX: 30,
    offsetY: 20,
  })
}

const recoveredStructuredShape = () => makeLayer({
  id: 'recovered-content-structured-shape',
  kind: 'shape',
  name: 'Structured shape',
  shape: makeShape({ x: 80, y: 10, w: 20, h: 10 }),
})

const recoveredExportOptions = (
  referenceId: string,
  capture: { canvas: PixelCanvas | null },
  flattened: boolean,
): VectorPdfOptions => ({
  ...options(),
  prepareLayer: layer => {
    if (layer.id === referenceId && layer.canvas instanceof PixelCanvas) {
      capture.canvas = layer.canvas
    }
    return layer.canvas
  },
  flattenPage: layers => {
    const reference = layers.find(layer => layer.id === referenceId)
    if (reference?.canvas instanceof PixelCanvas) capture.canvas = reference.canvas
    return reference?.canvas ?? null
  },
})

for (const kind of recoveredContentKinds) {
  // Explicitly hidden recovered content is omitted structurally and redacted
  // from the visual reference in both structured and flattened exports.
  for (const flattened of [false, true]) {
    const liveCanvas = new PixelCanvas(40, 30)
    liveCanvas.fill([30, 90, 210, 255])
    const capture = { canvas: null as PixelCanvas | null }
    const referenceId = `recovered-${kind}-${flattened ? 'flat' : 'structured'}-reference`
    const result = await documentToVectorPdf(makeDoc([
      makeLayer({
        id: referenceId,
        kind: 'raster',
        name: 'Recovered content reference',
        visible: true,
        canvas: asHtmlCanvas(liveCanvas),
        mask: fakeCanvas(40, 30),
        pdfSource: {
          sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
          sourcePdfId: 'destination', rasterScale: 1, sourceUserUnit: 1,
        },
      }),
      recoveredContentLayer(kind, `recovered-${kind}-hidden`, false, false, [15, 7, 10, 6]),
      recoveredStructuredShape(),
    ], {
      channelTarget: flattened ? 'r' : 'composite',
      pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0] },
    }), recoveredExportOptions(referenceId, capture, flattened))
    assert.equal(result.flattened, flattened,
      `a hidden recovered ${kind} uses the requested ${flattened ? 'flattened' : 'structured'} export path`)
    assert.ok(capture.canvas,
      `the ${flattened ? 'flattened' : 'structured'} exporter receives the redacted reference for hidden ${kind}`)
    assert.equal(capture.canvas.pixel(19, 9)[3], 0,
      `hidden recovered ${kind} is redacted at its original rendered-page bounds`)
    assert.equal(capture.canvas.pixel(34, 24)[3], 255,
      `hidden recovered ${kind} redaction does not follow the layer's moved geometry`)
    assert.equal(liveCanvas.pixel(19, 9)[3], 255,
      `hidden recovered ${kind} redaction does not mutate the live visual reference`)
  }

  // An artboard-excluded recovered object must be redacted from the shared
  // page raster even though the import itself kept the layer hidden.
  for (const flattened of [false, true]) {
    const liveCanvas = new PixelCanvas(40, 30)
    liveCanvas.fill([30, 90, 210, 255])
    const capture = { canvas: null as PixelCanvas | null }
    const referenceId = `recovered-${kind}-${flattened ? 'flat' : 'structured'}-excluded-reference`
    const shape = recoveredStructuredShape()
    const content = recoveredContentLayer(
      kind, `recovered-${kind}-excluded`, false, true, [15, 7, 10, 6])
    const result = await documentToVectorPdf(makeDoc([
      makeLayer({
        id: referenceId,
        kind: 'raster',
        name: 'Recovered content reference',
        visible: true,
        canvas: asHtmlCanvas(liveCanvas),
        mask: fakeCanvas(40, 30),
        pdfSource: {
          sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
          sourcePdfId: 'destination', rasterScale: 1, sourceUserUnit: 1,
        },
      }),
      content,
      shape,
    ], {
      channelTarget: flattened ? 'r' : 'composite',
      pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0] },
      activeArtboardId: 'recovered-board',
      artboards: [{
        id: 'recovered-board', name: 'Recovered board', x: 0, y: 0,
        width: 200, height: 100,
        visibleLayerIds: [referenceId, shape.id],
      }],
    }), recoveredExportOptions(referenceId, capture, flattened))
    assert.equal(result.flattened, flattened,
      `an excluded recovered ${kind} uses the requested ${flattened ? 'flattened' : 'structured'} export path`)
    assert.ok(capture.canvas,
      `the exporter receives the redacted reference for excluded ${kind}`)
    assert.equal(capture.canvas.pixel(19, 9)[3], 0,
      `artboard-excluded recovered ${kind} is redacted from the visual reference`)
    assert.equal(liveCanvas.pixel(19, 9)[3], 255,
      `excluded recovered ${kind} redaction does not mutate the live visual reference`)
  }

  // A deletion tombstone keeps the original source page from being reused and
  // redacts the deleted object's baked appearance.
  for (const flattened of [false, true]) {
    const liveCanvas = new PixelCanvas(40, 30)
    liveCanvas.fill([30, 90, 210, 255])
    const capture = { canvas: null as PixelCanvas | null }
    const referenceId = `recovered-${kind}-${flattened ? 'flat' : 'structured'}-deleted-reference`
    const result = await documentToVectorPdf(makeDoc([
      makeLayer({
        id: referenceId,
        kind: 'raster',
        name: 'Recovered content reference',
        visible: true,
        canvas: asHtmlCanvas(liveCanvas),
        mask: fakeCanvas(40, 30),
        pdfSource: {
          sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
          sourcePdfId: 'destination', rasterScale: 1, sourceUserUnit: 1,
        },
      }),
      recoveredStructuredShape(),
    ], {
      channelTarget: flattened ? 'r' : 'composite',
      pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0] },
      pdfHandledAnnotations: [{
        pageNumber: 1,
        subtype: kind === 'text' ? 'Text' : kind === 'vector' ? 'Vector' : 'Image',
        rect: [15, 7, 10, 6],
        form: false,
        sourcePdfId: 'destination',
        sourceObjectKey: recoveredSourceObjectKey(kind),
        sourceObjectKind: kind,
        sourceIdentityState: 'exact',
        canvasRect: [15, 7, 10, 6],
      }],
    }), recoveredExportOptions(referenceId, capture, flattened))
    assert.equal(result.flattened, flattened,
      `a deleted recovered ${kind} uses the requested ${flattened ? 'flattened' : 'structured'} export path`)
    assert.equal(result.sourcePages, 0,
      `a deleted recovered ${kind} never reuses the original source-page content`)
    assert.ok(capture.canvas,
      `the exporter receives the redacted reference for deleted ${kind}`)
    assert.equal(capture.canvas.pixel(19, 9)[3], 0,
      `deleted recovered ${kind} is redacted from the visual reference`)
    assert.equal(liveCanvas.pixel(19, 9)[3], 255,
      `deleted recovered ${kind} redaction does not mutate the live visual reference`)
  }
}

// A recovered-content tombstone without safe original bounds is an explicit
// fail-closed marker. It must not disappear silently in either output path.
for (const malformedCanvasRect of [
  undefined,
  [15, 7, 10],
  [15, 7, Number.NaN, 6],
  [15, 7, 0, 6],
  [15, 7, 10, -1],
] as unknown[]) {
  for (const flattened of [false, true]) {
    const referenceId = `malformed-content-${flattened ? 'flat' : 'structured'}-reference`
    await assert.rejects(
      documentToVectorPdf(makeDoc([
        makeLayer({
          id: referenceId,
          kind: 'raster',
          name: 'Recovered content reference',
          visible: true,
          canvas: fakeCanvas(40, 20),
          pdfSource: {
            sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
            sourcePdfId: 'destination', rasterScale: 1, sourceUserUnit: 1,
          },
        }),
        recoveredStructuredShape(),
      ], {
        channelTarget: flattened ? 'r' : 'composite',
        pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0] },
        pdfHandledAnnotations: [{
          pageNumber: 1,
          subtype: 'Text',
          rect: [],
          form: false,
          sourcePdfId: 'destination',
          sourceObjectKey: 'pdf:p1:text:0',
          sourceObjectKind: 'text',
          sourceIdentityState: 'exact',
          ...(malformedCanvasRect !== undefined
            ? { canvasRect: malformedCanvasRect as number[] }
            : {}),
        }],
      }), recoveredExportOptions(referenceId, { canvas: null }, flattened)),
      /missing original rendered-page bounds/,
      `malformed recovered-content bounds fail the ${flattened ? 'flattened' : 'structured'} export`,
    )
  }
}

// Hidden and artboard-excluded recovered objects without their original
// bounds are equally unsafe: the exporter cannot remove their baked marks.
for (const flattened of [false, true]) {
  const referenceId = `missing-hidden-bounds-${flattened ? 'flat' : 'structured'}-reference`
  await assert.rejects(
    documentToVectorPdf(makeDoc([
      makeLayer({
        id: referenceId,
        kind: 'raster',
        name: 'Recovered content reference',
        visible: true,
        canvas: fakeCanvas(40, 20),
        pdfSource: {
          sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
          sourcePdfId: 'destination', rasterScale: 1, sourceUserUnit: 1,
        },
      }),
      recoveredContentLayer('text', 'missing-hidden-content', false, false),
      recoveredStructuredShape(),
    ], {
      channelTarget: flattened ? 'r' : 'composite',
      pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0] },
    }), recoveredExportOptions(referenceId, { canvas: null }, flattened)),
    /missing original rendered-page bounds/,
    `hidden recovered content without bounds fails the ${flattened ? 'flattened' : 'structured'} export`,
  )

  const excludedReferenceId = `missing-excluded-bounds-${flattened ? 'flat' : 'structured'}-reference`
  const excludedShape = recoveredStructuredShape()
  await assert.rejects(
    documentToVectorPdf(makeDoc([
      makeLayer({
        id: excludedReferenceId,
        kind: 'raster',
        name: 'Recovered content reference',
        visible: true,
        canvas: fakeCanvas(40, 20),
        pdfSource: {
          sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
          sourcePdfId: 'destination', rasterScale: 1, sourceUserUnit: 1,
        },
      }),
      recoveredContentLayer('text', 'missing-excluded-content', false, true),
      excludedShape,
    ], {
      channelTarget: flattened ? 'r' : 'composite',
      pdfSourceOwnership: { sourcePdfId: 'destination', importedPages: [0] },
      activeArtboardId: 'missing-bounds-board',
      artboards: [{
        id: 'missing-bounds-board', name: 'Missing bounds board', x: 0, y: 0,
        width: 200, height: 100,
        visibleLayerIds: [excludedReferenceId, excludedShape.id],
      }],
    }), recoveredExportOptions(excludedReferenceId, { canvas: null }, flattened)),
    /missing original rendered-page bounds/,
    `excluded recovered content without bounds fails the ${flattened ? 'flattened' : 'structured'} export`,
  )
}

// ---------- PDF.js display ordinals use the same visibility universe ----------
// Direct annotations have no indirect-object identity. Their geometry ordinal
// is counted in PDF.js' display list, so hidden objects still occupy an
// ordinal while no-view, unknown-invisible and malformed markup objects do
// not. PDF.js clears the invisible flag for concrete annotation classes.
const ordinalSource = await PDFDocument.create()
const ordinalPage = ordinalSource.addPage([200, 100])
const sharedOrdinalRect = [20, 40, 120, 52]
const firstDirectHighlight = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: sharedOrdinalRect,
  QuadPoints: [20, 52, 120, 52, 20, 40, 120, 40],
  Contents: PDFString.of('first direct mark'),
})
const secondDirectHighlight = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: sharedOrdinalRect,
  QuadPoints: [20, 52, 120, 52, 20, 40, 120, 40],
  F: PDFNumber.of(1), // PDF.js clears the invisible flag for Highlight.
  Contents: PDFString.of('second direct mark'),
})
const hiddenDirectHighlight = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [10, 10, 30, 20],
  QuadPoints: [10, 20, 30, 20, 10, 10, 30, 10],
  F: PDFNumber.of(2), // Hidden objects remain in the display list.
  Contents: PDFString.of('hidden direct mark'),
})
const noViewDirectHighlight = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [40, 10, 60, 20],
  QuadPoints: [40, 20, 60, 20, 40, 10, 60, 10],
  F: PDFNumber.of(32),
  Contents: PDFString.of('no-view direct mark'),
})
const invisibleUnknown = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'CustomInvisible', Rect: [70, 10, 90, 20],
  F: PDFNumber.of(1),
  Contents: PDFString.of('unknown invisible mark'),
})
const malformedMarkup = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [100, 10, 120, 20],
  Contents: PDFString.of('malformed markup'),
})
const stringQuadMarkup = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Highlight', Rect: [125, 10, 145, 20],
  QuadPoints: [
    PDFString.of('125'), PDFNumber.of(20), PDFNumber.of(145), PDFNumber.of(20),
    PDFString.of('125'), PDFNumber.of(10), PDFNumber.of(145), PDFNumber.of(10),
  ],
  Contents: PDFString.of('string quad markup'),
})
// PDF.js keeps widgets in its display list even when they carry the no-view
// flag. This is the one subtype-specific exception to the generic flag rule.
const noViewDirectWidget = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Widget', Rect: [150, 10, 170, 20],
  F: PDFNumber.of(32),
  Contents: PDFString.of('no-view widget'),
})
const popupParent = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Text', Rect: [10, 30, 30, 40],
})
const popupWithVisibleParent = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Popup', Rect: [35, 30, 55, 40],
  F: PDFNumber.of(32), Parent: popupParent,
  Contents: PDFString.of('popup with visible parent'),
})
const popupReplyTarget = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Text', Rect: [60, 30, 80, 40],
})
const popupReplyGroup = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Text', Rect: [85, 30, 105, 40],
  RT: PDFName.of('Group'), IRT: popupReplyTarget,
})
const popupInReplyGroup = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Popup', Rect: [110, 30, 130, 40],
  F: PDFNumber.of(32), Parent: popupReplyGroup,
  Contents: PDFString.of('popup in reply group'),
})
const popupBrokenReplyGroup = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Text', Rect: [135, 30, 155, 40],
  RT: PDFName.of('Group'),
})
const popupInBrokenReplyGroup = ordinalSource.context.obj({
  Type: 'Annot', Subtype: 'Popup', Rect: [160, 30, 180, 40],
  F: PDFNumber.of(32), Parent: popupBrokenReplyGroup,
  Contents: PDFString.of('popup in broken reply group'),
})
ordinalPage.node.set(PDFName.of('Annots'), ordinalSource.context.obj([
  firstDirectHighlight,
  secondDirectHighlight,
  hiddenDirectHighlight,
  noViewDirectHighlight,
  invisibleUnknown,
  malformedMarkup,
  stringQuadMarkup,
  noViewDirectWidget,
  popupWithVisibleParent,
  popupInReplyGroup,
  popupInBrokenReplyGroup,
]))
const ordinalBytes = new Uint8Array(await ordinalSource.save())
const ordinalDisplay = await pdfjsAnnotations(new Blob(
  [ordinalBytes.buffer as ArrayBuffer], { type: 'application/pdf' }))
assert.ok(ordinalDisplay.some(annotation =>
  annotation.subtype === 'Widget' && annotation.annotationFlags === 32),
  'PDF.js keeps a no-view widget in its display annotation list')
assert.ok(ordinalDisplay.some(annotation =>
  annotation.subtype === 'Popup' &&
  annotation.rect?.[0] === 35 && annotation.rect?.[1] === 30),
  'PDF.js lets a popup inherit the visible flags of its parent')
assert.ok(ordinalDisplay.some(annotation =>
  annotation.subtype === 'Popup' &&
  annotation.rect?.[0] === 110 && annotation.rect?.[1] === 30),
  'PDF.js follows a reply group when it checks popup visibility')
assert.ok(!ordinalDisplay.some(annotation =>
  annotation.subtype === 'Popup' &&
  annotation.rect?.[0] === 160 && annotation.rect?.[1] === 30),
  'PDF.js rejects a popup whose reply group has no reply target')
const ordinalIndex = await PdfSourceIndex.load(ordinalBytes)
assert.ok(ordinalIndex, 'the direct-annotation source index is available')
assert.equal(ordinalIndex.annotationText(
  1, 'Highlight', sharedOrdinalRect, 'Contents', null, 0,
), 'first direct mark', 'the first same-rectangle direct mark keeps ordinal zero')
assert.equal(ordinalIndex.annotationText(
  1, 'Highlight', sharedOrdinalRect, 'Contents', null, 1,
), 'second direct mark',
  'a concrete annotation with the invisible flag stays in the PDF.js display ordinal')
assert.equal(ordinalIndex.annotationText(
  1, 'Highlight', [10, 10, 30, 20], 'Contents', null, 0,
), 'hidden direct mark', 'a hidden annotation still occupies a display ordinal')
assert.equal(ordinalIndex.annotationText(
  1, 'Highlight', [40, 10, 60, 20], 'Contents', null, 0,
), null, 'a no-view annotation is outside the PDF.js display ordinal')
assert.equal(ordinalIndex.annotationText(
  1, 'CustomInvisible', [70, 10, 90, 20], 'Contents', null, 0,
), null, 'an unknown subtype with the invisible flag is outside the display ordinal')
assert.equal(ordinalIndex.annotationText(
  1, 'Highlight', [100, 10, 120, 20], 'Contents', null, 0,
), null, 'malformed text markup is outside the PDF.js display ordinal')
assert.equal(ordinalIndex.annotationText(
  1, 'Highlight', [125, 10, 145, 20], 'Contents', null, 0,
), null, 'text markup with non-numeric quad points is outside the PDF.js display ordinal')
assert.equal(ordinalIndex.annotationText(
  1, 'Widget', [150, 10, 170, 20], 'Contents', null, 0,
), 'no-view widget', 'a no-view widget keeps the PDF.js display ordinal')
assert.equal(ordinalIndex.annotationText(
  1, 'Popup', [35, 30, 55, 40], 'Contents', null, 0,
), 'popup with visible parent',
  'a popup inherits the visible flags of its parent')
assert.equal(ordinalIndex.annotationText(
  1, 'Popup', [110, 30, 130, 40], 'Contents', null, 0,
), 'popup in reply group',
  'a popup follows the reply target of its reply group')
assert.equal(ordinalIndex.annotationText(
  1, 'Popup', [160, 30, 180, 40], 'Contents', null, 0,
), null, 'a popup with a broken reply group stays outside the PDF.js display ordinal')

// ---------- an edited or unproven visual reference cannot reuse source content ----------
const rasterSource = await PDFDocument.create()
const rasterSourcePage = rasterSource.addPage([200, 100])
const rasterSourceFont = await rasterSource.embedFont(StandardFonts.Helvetica)
rasterSourcePage.drawText('Original source words', { x: 20, y: 50, size: 12, font: rasterSourceFont })
const rasterSourceBytes = new Uint8Array(await rasterSource.save())
const rasterSourceDocument = {
  pdfSource: {
    bytes: rasterSourceBytes, fileName: 'raster-source.pdf',
    pageCount: 1, importedPages: [0],
  },
}
const editedRaster = new PixelCanvas(40, 20)
editedRaster.fill([30, 90, 210, 255])
const editedRasterLayer = makeLayer({
  id: 'edited-raster-reference', kind: 'raster', name: 'PDF Page 1 · Visual reference',
  visible: true, canvas: asHtmlCanvas(editedRaster),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
    rasterScale: 1, sourceUserUnit: 1,
  },
})
// The import fingerprint describes the original raster. Editing one pixel
// afterwards must force the exporter to write the edited raster.
editedRaster.fill([220, 40, 30, 255])
const editedRasterResult = await documentToVectorPdf(
  makeDoc([editedRasterLayer], rasterSourceDocument), options())
assert.equal(editedRasterResult.sourcePages, 0,
  'an edited visual reference never reuses the original source-page content')
assert.equal(editedRasterResult.flattened, true,
  'the edited visual reference is written as a raster')

const missingBaselineRaster = new PixelCanvas(40, 20)
missingBaselineRaster.fill([30, 90, 210, 255])
const missingBaselineLayer = makeLayer({
  id: 'missing-baseline-reference', kind: 'raster', name: 'PDF Page 1 · Visual reference',
  visible: true, canvas: asHtmlCanvas(missingBaselineRaster),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
    rasterScale: 1, sourceUserUnit: 1,
  },
})
delete missingBaselineLayer.pdfSource?.sourceRasterFingerprint
const missingBaselineResult = await documentToVectorPdf(
  makeDoc([missingBaselineLayer], rasterSourceDocument), options())
assert.equal(missingBaselineResult.sourcePages, 0,
  'a missing raster fingerprint never reuses the original source-page content')
assert.equal(missingBaselineResult.flattened, true,
  'a visual reference without a proven baseline is written as a raster')

// ---------- a multi-page fallback cannot collapse to the document composite ----------
const multiPageRendererSource = await PDFDocument.create()
multiPageRendererSource.addPage([200, 100])
multiPageRendererSource.addPage([200, 100])
const multiPageRendererBytes = new Uint8Array(await multiPageRendererSource.save())
const multiPageRendererLayers = [1, 2].map(pageNumber => makeLayer({
  id: `renderer-page-${pageNumber}`, kind: 'raster',
  name: `PDF Page ${pageNumber} · Visual reference`, visible: true,
  canvas: fakeCanvas(40, 20),
  pdfSource: {
    sourceFormat: 'pdf', pageNumber, visualReference: true,
    rasterScale: 1, sourceUserUnit: 1,
  },
}))
const multiPageRendererDocument = {
  channelTarget: 'r' as const,
  pdfSource: {
    bytes: multiPageRendererBytes, fileName: 'multi-page-renderer.pdf',
    pageCount: 2, importedPages: [0, 1],
  },
}
let failedRendererCompositeCalls = 0
let failedRendererPageCalls = 0
await assert.rejects(
  documentToVectorPdf(makeDoc(multiPageRendererLayers, multiPageRendererDocument), {
    ...options(),
    flatten: () => {
      failedRendererCompositeCalls++
      return fakeCanvas(40, 20)
    },
    flattenPage: (_layers, width, height) => {
      failedRendererPageCalls++
      return failedRendererPageCalls === 2 ? null : fakeCanvas(width, height)
    },
  }),
  /PDF page 2 flatten failed/,
  'a failed per-page renderer reports the failing page',
)
assert.equal(failedRendererCompositeCalls, 0,
  'a failed per-page renderer never falls back to the one-page document composite')

let missingRendererCompositeCalls = 0
await assert.rejects(
  documentToVectorPdf(makeDoc(multiPageRendererLayers, multiPageRendererDocument), {
    ...options(),
    flatten: () => {
      missingRendererCompositeCalls++
      return fakeCanvas(40, 20)
    },
    flattenPage: undefined,
  }),
  /per-page flattening is unavailable/,
  'a multi-page export refuses an unavailable per-page renderer',
)
assert.equal(missingRendererCompositeCalls, 0,
  'an unavailable per-page renderer never collapses the import to one page')

let singlePageCompositeCalls = 0
await assert.rejects(
  documentToVectorPdf(makeDoc([multiPageRendererLayers[0]], {
    channelTarget: 'r' as const,
    pdfSource: {
      bytes: multiPageRendererBytes, fileName: 'single-page-renderer.pdf',
      pageCount: 2, importedPages: [0],
    },
  }), {
    ...options(),
    flatten: () => {
      singlePageCompositeCalls++
      return fakeCanvas(40, 20)
    },
    flattenPage: undefined,
  }),
  /per-page flattening is unavailable/,
  'a one-page PDF export refuses the document-composite fallback',
)
assert.equal(singlePageCompositeCalls, 0,
  'a one-page PDF export cannot bypass page-local redaction')

// ---------- an artboard-excluded recovered object is redacted from the raster ----------
const excludedRedactionCanvas = new PixelCanvas(40, 20)
excludedRedactionCanvas.fill([30, 90, 210, 255])
let excludedStructuredCanvas: PixelCanvas | null = null
const excludedRedactionLayers = [
  makeLayer({
    id: 'excluded-redaction-reference', kind: 'raster',
    name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: asHtmlCanvas(excludedRedactionCanvas), mask: fakeCanvas(40, 20),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }),
  makeLayer({
    id: 'excluded-redaction-vector', kind: 'shape', name: 'Included vector',
    shape: makeShape(),
  }),
  makeLayer({
    id: 'excluded-redaction-object', kind: 'shape',
    name: 'PDF P1 · Highlight: Excluded', visible: false,
    shape: makeShape({
      shape: 'rect', x: 15, y: 7, w: 10, h: 6,
      fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
      sourceAnnotationSubtype: 'Highlight',
      sourceAnnotationRect: [15, 7, 10, 6], sourcePdfRect: [15, 7, 25, 13],
      defaultHidden: true,
    },
  }),
]
const excludedRedactionDocument = {
  artboards: [{
    id: 'excluded-redaction-board', name: 'Excluded redaction',
    x: 0, y: 0, width: 200, height: 100,
    visibleLayerIds: ['excluded-redaction-reference', 'excluded-redaction-vector'],
  }],
  activeArtboardId: 'excluded-redaction-board',
}
const excludedStructuredResult = await documentToVectorPdf(
  makeDoc(excludedRedactionLayers, excludedRedactionDocument), {
    ...options(),
    prepareLayer: layer => {
      if (layer.id === 'excluded-redaction-reference' && layer.canvas instanceof PixelCanvas) {
        excludedStructuredCanvas = layer.canvas
      }
      return layer.canvas
    },
  })
assert.equal(excludedStructuredResult.flattened, false,
  'the artboard-scoped visual reference remains structured')
assert.ok(excludedStructuredCanvas,
  'the structured exporter receives the artboard-scoped visual reference')
assert.equal((excludedStructuredCanvas as PixelCanvas).pixel(19, 9)[3], 0,
  'the artboard-excluded recovered object is redacted from the structured raster')
assert.equal(excludedRedactionCanvas.pixel(19, 9)[3], 255,
  'artboard redaction does not mutate the live visual-reference canvas')

const excludedFlatCanvas = new PixelCanvas(40, 20)
excludedFlatCanvas.fill([30, 90, 210, 255])
let excludedFlattenedCanvas: PixelCanvas | null = null
const excludedFlattenedResult = await documentToVectorPdf(makeDoc([
  makeLayer({
    id: 'excluded-flat-reference', kind: 'raster',
    name: 'PDF Page 1 · Visual reference', visible: true,
    canvas: asHtmlCanvas(excludedFlatCanvas),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, visualReference: true,
      rasterScale: 1, sourceUserUnit: 1,
    },
  }),
  makeLayer({
    id: 'excluded-flat-vector', kind: 'shape', name: 'Included vector',
    shape: makeShape(),
  }),
  makeLayer({
    id: 'excluded-flat-object', kind: 'shape',
    name: 'PDF P1 · Highlight: Excluded', visible: false,
    shape: makeShape({
      shape: 'rect', x: 15, y: 7, w: 10, h: 6,
      fill: '#ffff00', fillOpacity: 100, stroke: null, strokeWidth: 0, strokeOpacity: 0,
    }),
    pdfSource: {
      sourceFormat: 'pdf', pageNumber: 1, editableObject: 'annotationMarkup',
      sourceAnnotationSubtype: 'Highlight',
      sourceAnnotationRect: [15, 7, 10, 6], sourcePdfRect: [15, 7, 25, 13],
      defaultHidden: true,
    },
  }),
], {
  ...excludedRedactionDocument,
  channelTarget: 'r' as const,
  artboards: [{
    id: 'excluded-redaction-board', name: 'Excluded redaction',
    x: 0, y: 0, width: 200, height: 100,
    visibleLayerIds: ['excluded-flat-reference', 'excluded-flat-vector'],
  }],
}), {
  ...options(),
  flattenPage: layers => {
    const reference = layers.find(layer => layer.id === 'excluded-flat-reference')
    if (reference?.canvas instanceof PixelCanvas) excludedFlattenedCanvas = reference.canvas
    return reference?.canvas ?? null
  },
})
assert.equal(excludedFlattenedResult.flattened, true,
  'the artboard-scoped page uses the flattened fallback')
assert.ok(excludedFlattenedCanvas,
  'the per-page renderer receives the artboard-scoped visual reference')
assert.equal((excludedFlattenedCanvas as PixelCanvas).pixel(19, 9)[3], 0,
  'the artboard-excluded recovered object is redacted before page flattening')
assert.equal(excludedFlatCanvas.pixel(19, 9)[3], 255,
  'flattened artboard redaction does not mutate the live canvas')

// An empty active artboard and a stale active-artboard context export only
// their eligible page-local stack. A layer assigned to a removed board must
// not leak through the document composite fallback.
for (const staleContext of [false, true]) {
  let scopedLayers: Layer[] | null = null
  const staleLayer = makeLayer({
    id: staleContext ? 'stale-context-layer' : 'empty-board-layer',
    kind: 'raster',
    canvas: fakeCanvas(20, 20),
    artboardId: staleContext ? 'removed-board' : 'other-board',
  })
  const emptyResult = await documentToVectorPdf(makeDoc([staleLayer], {
    activeArtboardId: staleContext ? 'removed-board' : 'empty-board',
    artboards: [{
      id: 'empty-board', name: 'Empty board', x: 0, y: 0, width: 200, height: 100,
      visibleLayerIds: [],
    }],
  }), {
    ...options(),
    flattenPage: layers => {
      scopedLayers = [...layers]
      return fakeCanvas(200, 100)
    },
  })
  assert.equal(emptyResult.flattened, true,
    `${staleContext ? 'a stale' : 'an empty'} artboard uses the page-local fallback`)
  assert.deepEqual(scopedLayers, [],
    `${staleContext ? 'a stale' : 'an empty'} artboard never exports an ineligible layer`)
  assert.equal((await loadPdf(emptyResult.blob)).getPageCount(), 1,
    `${staleContext ? 'a stale' : 'an empty'} artboard still writes one bounded page`)
}

// ---------- conservative recovered stroke bounds ----------
// The painted extent of a PDF stroke follows the largest singular value of
// its CTM, not the average of the two axis scales. Joins and caps are also
// part of the original appearance and therefore part of the redaction bounds.
async function recoveredStrokeBounds(
  lineJoin?: LineJoinStyle,
  lineCap?: LineCapStyle,
): Promise<number[]> {
  const source = await PDFDocument.create()
  const page = source.addPage([200, 100])
  page.pushOperators(
    pushGraphicsState(),
    ...(lineJoin ? [setLineJoin(lineJoin)] : []),
    ...(lineCap ? [setLineCap(lineCap)] : []),
    concatTransformationMatrix(10, 0, 0, 1, 0, 0),
    setLineWidth(2),
    moveTo(0, 10),
    lineTo(10, 20),
    stroke(),
    popGraphicsState(),
  )
  const bytes = await source.save()
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  } as never)
  const opened = await task.promise
  try {
    const pdfPage = await opened.getPage(1)
    const viewport = pdfPage.getViewport({ scale: 1 })
    const list = await pdfPage.getOperatorList()
    const recovered = pdfEditableVectors(
      list as never,
      pdfjs.OPS as never,
      viewport.transform as [number, number, number, number, number, number],
      viewport.width,
      viewport.height,
      1,
    )
    const rect = recovered[0]?.metadata?.sourceCanvasRect
    assert.ok(Array.isArray(rect) && rect.length === 4,
      'the anisotropic stroked vector is recovered with source bounds')
    return rect as number[]
  } finally {
    await task.destroy()
  }
}

const miterStrokeBounds = await recoveredStrokeBounds()
assert.ok(miterStrokeBounds[0] <= -99.9 && miterStrokeBounds[1] <= -19.9 &&
  miterStrokeBounds[2] >= 299.9 && miterStrokeBounds[3] >= 209.9,
  'a mitered anisotropic stroke uses the maximum singular scale and conservative miter extent')
const roundStrokeBounds = await recoveredStrokeBounds(LineJoinStyle.Round, LineCapStyle.Projecting)
assert.ok(roundStrokeBounds[0] <= -9.9 && roundStrokeBounds[1] <= 70.1 &&
  roundStrokeBounds[2] >= 119.9 && roundStrokeBounds[3] >= 29.9,
  'a round-joined anisotropic stroke includes the painted cap and half-width extent')

// ---------- validation ----------
await assert.rejects(
  documentToVectorPdf(makeDoc([shapeLayer]), { ...options(), scale: 0 }),
  /Invalid PDF scale/,
)
await assert.rejects(
  documentToVectorPdf(makeDoc([shapeLayer]), { ...options(), quality: 0 }),
  /Invalid PDF quality/,
)
await assert.rejects(
  documentToVectorPdf(makeDoc([shapeLayer], { width: 21_000 }), options()),
  /page dimensions exceed/,
)
await assert.rejects(
  documentToVectorPdf(makeDoc([
    shapeLayer,
    makeLayer({ kind: 'raster', canvas: fakeCanvas(10_001, 10_001) }),
  ]), options()),
  /too large/,
)

// writePdfNamedDestinations / writePdfOutline (pdf-vector-export.ts): pure
// catalog surgery over a real PDFDocument — no canvas, no artboard state.
function vectorDest(targetPage: number, type = 'XYZ', args: Array<number | null> = [0, 0, null], scale = 1): PdfSourceOutlineDest {
  return { type, args, scale, originX: 0, originY: 0, targetPage }
}

function nameInTree(pdf: PDFDocument, tree: PDFDict, name: string): PDFArray | null {
  const names = pdf.context.lookup(tree.get(PDFName.of('Names')), PDFArray)
  if (!names) return null
  for (let index = 0; index < names.size(); index += 2) {
    if ((names.get(index) as PDFString).decodeText() === name) {
      const found = pdf.context.lookup(names.get(index + 1))
      return found instanceof PDFArray ? found : null
    }
  }
  return null
}

{
  const pdf = await PDFDocument.create()
  const page = await pdf.addPage([300, 200])
  const targets = new Map<number, { page: PDFPage; pointsPerPixel: number }>([[1, { page, pointsPerPixel: 2 }]])
  assert.strictEqual(writePdfNamedDestinations(pdf, undefined, targets), 0, 'undefined destinations write nothing')
  assert.strictEqual(writePdfNamedDestinations(pdf, [], targets), 0, 'an empty list writes nothing')
  assert.strictEqual(writePdfNamedDestinations(pdf, [{ name: 'off', dest: vectorDest(2) }], targets), 0, 'an unmapped target page writes nothing')
  const entry: PdfSourceNamedDestination = { name: 'top', dest: vectorDest(1, 'FitH', [10, null]) }
  assert.strictEqual(writePdfNamedDestinations(pdf, [entry], targets), 1, 'one mapped destination writes one')
  const names = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  assert.ok(names, 'the catalog carries a Names dict')
  const tree = names.lookupMaybe(PDFName.of('Dests'), PDFDict)
  assert.ok(tree, 'the Names dict carries Dests')
  const array = nameInTree(pdf, tree!, 'top')
  assert.ok(array, 'the destination is stored under its name')
  assert.strictEqual(array!.size(), 3, 'page ref, style and one scaled FitH coordinate')
  assert.strictEqual(array!.get(0), page.ref, 'the destination points at the target page')
  assert.strictEqual((array!.get(1) as PDFName).decodeText(), 'FitH', 'the destination style')
  assert.strictEqual((array!.get(2) as PDFNumber).asNumber(), 20, 'the coordinate is scaled by scale * pointsPerPixel')
  // The existing-Names branch replaces Dests with the new entries only.
  assert.strictEqual(writePdfNamedDestinations(pdf, [{ name: 'bot', dest: vectorDest(1) }], targets), 1, 'the second write replaces Dests')
  const tree2 = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)!.lookupMaybe(PDFName.of('Dests'), PDFDict)!
  assert.ok(nameInTree(pdf, tree2, 'bot'), 'the new name is present')
  assert.strictEqual(nameInTree(pdf, tree2, 'top'), null, 'the replaced name is gone')
}

{
  const pdf = await PDFDocument.create()
  const page = await pdf.addPage([300, 200])
  const targets = new Map<number, { page: PDFPage; pointsPerPixel: number }>([[1, { page, pointsPerPixel: 1 }]])
  assert.strictEqual(writePdfOutline(pdf, undefined, targets), 0, 'undefined outline writes nothing')
  assert.strictEqual(writePdfOutline(pdf, [], targets), 0, 'an empty outline writes nothing')
  const outline: PdfSourceOutline[] = [
    { title: 'Intro', dest: vectorDest(1), items: [] },
    { title: '', url: 'https://example.com', items: [] },
    { title: 'Parent', items: [
      { title: 'Child', dest: vectorDest(1), items: [] },
      { title: 'Ghost', dest: vectorDest(2), items: [] },
    ] },
    { title: 'Closed', closed: true, items: [{ title: 'Kid', dest: vectorDest(1), items: [] }] },
  ]
  // Counts: Intro 1 + link 1 + Parent (1 + 2 children) + Closed (1 + 1 child).
  assert.strictEqual(writePdfOutline(pdf, outline, targets), 7, 'the bookmark count adds up')
  const root = pdf.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)!
  assert.strictEqual((root.get(PDFName.of('Count')) as PDFNumber).asNumber(), 7, 'the root count matches')
  let item = pdf.context.lookup(root.get(PDFName.of('First')), PDFDict)!
  assert.strictEqual((item.get(PDFName.of('Title')) as PDFHexString).decodeText(), 'Intro', 'the first title')
  const firstDest = pdf.context.lookup(item.get(PDFName.of('Dest')), PDFArray)!
  assert.strictEqual(firstDest.size(), 5, 'an XYZ destination carries page, style and three coordinates')
  assert.strictEqual(firstDest.get(0), page.ref, 'the bookmark points at the target page')
  item = pdf.context.lookup(item.get(PDFName.of('Next'))!, PDFDict)!
  assert.strictEqual((item.get(PDFName.of('Title')) as PDFHexString).decodeText(), 'Untitled', 'an empty title falls back')
  const action = item.lookupMaybe(PDFName.of('A'), PDFDict)!
  assert.strictEqual((action.get(PDFName.of('URI')) as PDFHexString).decodeText(), 'https://example.com', 'the uri survives')
  item = pdf.context.lookup(item.get(PDFName.of('Next'))!, PDFDict)!
  assert.strictEqual((item.get(PDFName.of('Title')) as PDFHexString).decodeText(), 'Parent', 'the third bookmark')
  assert.strictEqual((item.get(PDFName.of('Count')) as PDFNumber).asNumber(), 2, 'the parent counts its children')
  const child = pdf.context.lookup(item.get(PDFName.of('First'))!, PDFDict)!
  assert.ok(child.lookupMaybe(PDFName.of('Dest'), PDFArray), 'the mapped child keeps its destination')
  const ghost = pdf.context.lookup(item.get(PDFName.of('Next'))!, PDFDict)!
  assert.strictEqual(ghost.get(PDFName.of('Dest')), undefined, 'an unmapped child keeps no destination')
  item = pdf.context.lookup(item.get(PDFName.of('Next'))!, PDFDict)!
  assert.strictEqual((item.get(PDFName.of('Title')) as PDFHexString).decodeText(), 'Closed', 'the closed bookmark')
  assert.strictEqual((item.get(PDFName.of('Count')) as PDFNumber).asNumber(), -1, 'a closed bookmark negates its child count')
  assert.strictEqual(pdf.context.lookup(root.get(PDFName.of('First')), PDFDict)!.get(PDFName.of('Prev')), undefined, 'the first bookmark has no Prev')
}

{
  const pdf = await PDFDocument.create()
  const page = await pdf.addPage([300, 200])
  const targets = new Map<number, { page: PDFPage; pointsPerPixel: number }>([[1, { page, pointsPerPixel: 1 }]])
  assert.strictEqual(writePdfOutline(pdf, [{ title: 'S', color: [0.1, 0.2, 0.3], bold: true, italic: true, items: [] }], targets), 1, 'one styled bookmark')
  const root = pdf.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)!
  const item = pdf.context.lookup(root.get(PDFName.of('First')), PDFDict)!
  assert.strictEqual((item.get(PDFName.of('F')) as PDFNumber).asNumber(), 3, 'bold + italic style flags')
  const color = pdf.context.lookup(item.get(PDFName.of('C')), PDFArray)!
  assert.strictEqual(color.size(), 3, 'the title colour is written')
  assert.strictEqual((color.get(0) as PDFNumber).asNumber(), 0.1, 'the red component')
}

console.log('PDF vector export validation passed: vector export, named destinations and outline writers.')
