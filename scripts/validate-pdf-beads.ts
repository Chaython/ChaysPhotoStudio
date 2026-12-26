// Headless validation of copyPdfBeads in src/editor/formats/pdf-beads.ts:
// the beads of the source pages are copied into the output pages, the chain
// is closed around the beads that stayed, and the place of a bead follows
// the matrix of its page.
import assert from 'node:assert/strict'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber } from 'pdf-lib'
import { copyPdfBeads } from '../src/editor/formats/pdf-beads'

// PDFDict.get compares PDFName instances by identity, and PDFName.of is not
// interned, so look values up by their decoded key instead.
function valueOf(dict: PDFDict, name: string): unknown {
  for (const [key, value] of dict.entries()) {
    if (key.toString() === name) return value
  }
  return undefined
}

const source = await PDFDocument.create()
const first = await source.addPage([300, 200])
const second = await source.addPage([300, 200])
const bead = source.context.obj({ P: first.ref, R: [0, 0, 50, 50], MC: 'Intro' })
const beadRef = source.context.register(bead)
first.node.set(PDFName.of('B'), source.context.obj([beadRef]))
// The chain of the source runs into a bead of the page that is not copied.
const orphan = source.context.register(source.context.obj({ P: second.ref }))
bead.set(PDFName.of('N'), orphan)
const thread = source.context.register(source.context.obj({ Type: 'Thread' }))
bead.set(PDFName.of('T'), thread)
const threadDict = source.context.lookup(thread, PDFDict)

// No output page carries beads, so nothing is copied.
assert.strictEqual(copyPdfBeads(await PDFDocument.create(), source, new Map()), 0, 'no pages copy no beads')

{
  const out = await PDFDocument.create()
  const outPage = await out.addPage([300, 200])
  const threads = new Map([[threadDict, out.context.register(out.context.obj({}))]])
  assert.strictEqual(copyPdfBeads(out, source, new Map([[1, { page: outPage }]]), threads), 1, 'the bead of the copied page is copied')
  const beads = out.context.lookup(outPage.node.get(PDFName.of('B')))
  assert.ok(beads instanceof PDFArray && beads.size() === 1, 'the output page lists one bead')
  const copied = out.context.lookup((beads as PDFArray).get(0))
  assert.ok(copied instanceof PDFDict, 'the bead is a dictionary')
  assert.strictEqual(valueOf(copied, '/P'), outPage.ref, 'the bead points at the output page')
  assert.strictEqual(valueOf(copied, '/N'), PDFNull, 'the broken chain closes with null')
  assert.strictEqual(valueOf(copied, '/V'), PDFNull, 'the missing predecessor is null')
  assert.strictEqual(valueOf(copied, '/T'), threads.get(threadDict), 'the thread points at the copied thread')
  const rect = out.context.lookup(valueOf(copied, '/R') as never)
  assert.ok(rect instanceof PDFArray && rect.size() === 4, 'the place of the bead is kept')
  assert.strictEqual((rect as PDFArray).get(2) instanceof PDFNumber, true, 'the rect holds numbers')
  const mc = out.context.lookup(valueOf(copied, '/MC') as never)
  assert.strictEqual((mc as PDFHexString).decodeText(), 'Intro', 'the rest of the bead is kept')
}

{
  // The matrix of the page moves the place of the bead with it.
  const out = await PDFDocument.create()
  const outPage = await out.addPage([300, 200])
  assert.strictEqual(copyPdfBeads(out, source, new Map([[1, { page: outPage, matrix: [2, 0, 0, 2, 0, 0] }]])), 1, 'the bead is copied with a matrix')
  const beads = out.context.lookup(outPage.node.get(PDFName.of('B'))) as PDFArray
  const copied = out.context.lookup(beads.get(0)) as PDFDict
  const rect = out.context.lookup(valueOf(copied, '/R') as never) as PDFArray
  assert.strictEqual((rect.get(2) as PDFNumber).asNumber(), 100, 'the width doubles with the matrix')
  assert.strictEqual((rect.get(3) as PDFNumber).asNumber(), 100, 'the height doubles with the matrix')
}

console.log('pdf-beads: copyPdfBeads copies beads into the output pages, closes broken chains with null, keeps threads and plain values, and moves places with the page matrix.')