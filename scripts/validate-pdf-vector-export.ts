import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString,
  decodePDFRawStream, type PDFPage,
} from 'pdf-lib'
import {
  documentToVectorPdf, isStructuredTextLayer, pdfBlendModeFor, shapePathData,
  type PdfFontLoader, type VectorPdfOptions,
} from '../src/editor/formats/pdf-export'
import type { BlendIfSettings, Layer, PsDocument, ShapeSpec, TextSpec } from '../src/editor/types'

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
const opaqueCanvas = {
  width: 0,
  height: 0,
  getContext: () => ({
    set fillStyle(_: string) {},
    fillRect: () => { opaqueFill = true },
    drawImage: () => { opaqueDraw = true },
  }),
  toBlob(cb: (blob: Blob) => void, type: string) {
    assert.equal(type, 'image/jpeg')
    cb(new Blob([jpeg], { type: 'image/jpeg' }))
  },
}
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: {
    createElement: (tag: string) => {
      assert.equal(tag, 'canvas')
      return opaqueCanvas
    },
  },
})

function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  return {
    width,
    height,
    toBlob(cb: (blob: Blob) => void, type: string) {
      assert.equal(type, 'image/png')
      cb(new Blob([png], { type: 'image/png' }))
    },
  } as unknown as HTMLCanvasElement
}

function makeLayer(partial: Partial<Layer>): Layer {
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
  return {
    width: 200,
    height: 100,
    layers,
    resolutionPpi: 100,
    channelView: 'rgb',
    channelTarget: 'composite',
    previewFilter: null,
    previewAdjustment: null,
    _stroke: null,
    _liveDrag: null,
    activeArtboardId: null,
    ...extra,
  } as unknown as PsDocument
}

async function loadPdf(blob: Blob): Promise<PDFDocument> {
  return PDFDocument.load(new Uint8Array(await blob.arrayBuffer()), { updateMetadata: false })
}

async function pdfjsAnnotations(blob: Blob): Promise<Array<{
  subtype?: string
  fieldType?: string
  fieldName?: string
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

/** Extract text the way a viewer's copy/search feature does. */
async function extractedText(blob: Blob): Promise<string> {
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
    const content = await page.getTextContent()
    return content.items.map(item => ('str' in item ? item.str : '')).join(' ')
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
assert.equal(pdfBlendModeFor('hue'), null)
assert.equal(pdfBlendModeFor('linear-dodge'), null)

const shapeLayer = makeLayer({ kind: 'shape', shape: makeShape() })
const options = (prepareLayer: VectorPdfOptions['prepareLayer'] = () => null): VectorPdfOptions => ({
  metadata: { title: 'Vector Page', author: 'Studio' },
  prepareLayer,
  flatten: () => fakeCanvas(200, 100),
  fontLoader: pdfFontLoader,
})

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
    makeLayer({ kind: 'shape', shape: makeShape(), blendMode: 'hue' }),
  ], /hue/],
]
for (const [name, layers, reason] of fallbackCases) {
  const result = await documentToVectorPdf(makeDoc(layers), options())
  assert.equal(result.flattened, true, name)
  assert.match(result.reason ?? '', reason, name)
  const page = (await loadPdf(result.blob)).getPages()[0]
  assert.equal(imageXObjectCount(page), 1, name)
}
assert.ok(opaqueFill && opaqueDraw, 'flattened fallback composites onto white before encoding')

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

console.log('PDF vector export validation passed')
