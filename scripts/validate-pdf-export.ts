import { strict as assert } from 'node:assert'
import { PDFDocument } from 'pdf-lib'
import { canvasToPdf, canvasPagesToPdf, canvasPageSourcesToPdf, pdfMetadataForDocument } from '../src/editor/formats/pdf-export'

// A real 1x1 baseline JPEG. pdf-lib validates the SOI/EOI markers, so the old
// fake 8-byte payload cannot be used to exercise the writer.
const jpeg = Uint8Array.from(Buffer.from(
  '/9j/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKpgA//Z',
  'base64',
))

let filled = false
let drawn = false
const opaqueCanvas = {
  width: 0,
  height: 0,
  getContext: () => ({
    set fillStyle(_: string) {},
    fillRect: () => { filled = true },
    drawImage: () => { drawn = true },
  }),
  toBlob(cb: (blob: Blob) => void, type: string) {
    assert.equal(type, 'image/jpeg')
    cb(new Blob([jpeg], { type: 'image/jpeg' }))
  },
}
const canvas = { width: 144, height: 72 } as unknown as HTMLCanvasElement
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: {
    createElement: (tag: string) => {
      assert.equal(tag, 'canvas')
      return opaqueCanvas
    },
  },
})

const pdf = new Uint8Array(await (await canvasToPdf(canvas, 72)).arrayBuffer())
assert.ok(filled && drawn, 'transparent source composited onto white before export')
assert.equal(new TextDecoder().decode(pdf.subarray(0, 5)), '%PDF-')
// updateMetadata:false keeps pdf-lib from replacing our Producer field while loading.
const loaded = await PDFDocument.load(pdf, { updateMetadata: false })
assert.equal(loaded.getPageCount(), 1)
const [page] = loaded.getPages()
assert.deepEqual(page.getSize(), { width: 144, height: 72 })
assert.equal(loaded.getCreator(), "Chay's Photo Studio")
assert.equal(loaded.getProducer(), "Chay's Photo Studio")
assert.ok(loaded.getCreationDate() instanceof Date)

const multi = new Uint8Array(await (await canvasPagesToPdf([canvas, canvas], 72, 0.8)).arrayBuffer())
const multiDoc = await PDFDocument.load(multi)
assert.equal(multiDoc.getPageCount(), 2)
assert.deepEqual(multiDoc.getPages().map(p => p.getSize()), [
  { width: 144, height: 72 },
  { width: 144, height: 72 },
])

const explicit = new Uint8Array(await (await canvasPageSourcesToPdf([
  { canvas, width: 200, height: 300, rotation: 90 },
  { canvas, width: 300, height: 200, rotation: 270 },
], 72, 0.9, { metadata: { title: 'Page Layout', author: 'Studio' } })).arrayBuffer())
const explicitDoc = await PDFDocument.load(explicit)
assert.equal(explicitDoc.getPageCount(), 2)
assert.deepEqual(explicitDoc.getPages().map(p => p.getSize()), [
  { width: 200, height: 300 },
  { width: 300, height: 200 },
])
assert.deepEqual(explicitDoc.getPages().map(p => p.getRotation().angle), [90, 270])
assert.equal(explicitDoc.getTitle(), 'Page Layout')
assert.equal(explicitDoc.getAuthor(), 'Studio')

const mapped = pdfMetadataForDocument('Fallback', {
  fileName: 'photo.jpg',
  mimeType: 'image/jpeg',
  fileSize: 1,
  format: 'jpeg',
  fields: [],
  editable: {
    title: 'Editable Title',
    author: 'Ada Lovelace',
    description: 'A description',
    keywords: ['alpha', 'beta'],
    credit: 'Studio Credit',
  },
})
assert.equal(mapped.title, 'Editable Title')
assert.equal(mapped.author, 'Ada Lovelace')
assert.equal(mapped.subject, 'A description')
assert.deepEqual(mapped.keywords, ['alpha', 'beta'])
assert.equal(mapped.creator, 'Studio Credit')

await assert.rejects(canvasToPdf(canvas, 0), /resolution/)
await assert.rejects(canvasPagesToPdf([]), /1–256 pages/)
await assert.rejects(canvasPageSourcesToPdf([{ canvas, width: 0, height: 10 }]), /page dimensions/)
await assert.rejects(canvasPageSourcesToPdf([{ canvas, rotation: 45 }]), /multiple of 90/)
console.log('PDF export validation passed')
