import { strict as assert } from 'node:assert'
import {
  PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, type PDFPage,
} from 'pdf-lib'
import {
  documentToVectorPdf, pdfBlendModeFor, shapePathData, type VectorPdfOptions,
} from '../src/editor/formats/pdf-export'
import type { BlendIfSettings, Layer, PsDocument, ShapeSpec } from '../src/editor/types'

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
assert.equal(vectorResult.rasterLayers, 0)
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
assert.equal(mixedResult.rasterLayers, 2)
assert.equal(preparedLayers, 1)
const mixedPage = (await loadPdf(mixedResult.blob)).getPages()[0]
assert.equal(imageXObjectCount(mixedPage), 2)
assert.match(contentStream(mixedPage), / Do\b/)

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
assert.match(insideResult.reason ?? '', /no visible shape layer/)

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
assert.match(hiddenResult.reason ?? '', /no visible shape layer/)

const artboardResult = await documentToVectorPdf(makeDoc([
  makeLayer({ kind: 'shape', shape: makeShape(), artboardId: 'other' }),
], { activeArtboardId: 'current' }), options())
assert.equal(artboardResult.flattened, true)
assert.match(artboardResult.reason ?? '', /no visible shape layer/)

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
