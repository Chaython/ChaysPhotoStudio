// Headless validation of copyPdfThreads in src/editor/formats/pdf-threads.ts:
// the bead ring of a thread is copied, closed around the beads that stayed,
// and the thread dictionary keeps its plain values.
import assert from 'node:assert/strict'
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef } from 'pdf-lib'
import { copyPdfThreads } from '../src/editor/formats/pdf-threads'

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
const beadOne = source.context.obj({ P: first.ref, R: [0, 0, 50, 50], MC: 'A' })
const beadTwo = source.context.obj({ P: second.ref, MC: 'B' })
const beadOneRef = source.context.register(beadOne)
const beadTwoRef = source.context.register(beadTwo)
beadOne.set(PDFName.of('N'), beadTwoRef)
beadTwo.set(PDFName.of('N'), beadOneRef)
const thread = source.context.register(source.context.obj({ F: beadOneRef }))
source.catalog.set(PDFName.of('Threads'), source.context.obj([thread]))

// No Threads entry and no beads: nothing is copied.
{
  const bare = await PDFDocument.create()
  const result = copyPdfThreads(bare, await PDFDocument.create(), new Map())
  assert.strictEqual(result.refs.length, 0, 'a document without threads copies nothing')
  assert.strictEqual(result.beads, 0, 'no beads are counted')
}
{
  const empty = await PDFDocument.create()
  empty.catalog.set(PDFName.of('Threads'), empty.context.obj([empty.context.register(empty.context.obj({}))]))
  const result = copyPdfThreads(empty, empty, new Map())
  assert.strictEqual(result.refs.length, 0, 'a thread without beads is left out')
}

{
  // One of the two pages is in the output: the ring closes on the one bead.
  const out = await PDFDocument.create()
  const outPage = await out.addPage([300, 200])
  const result = copyPdfThreads(out, source, new Map([[1, { page: outPage }]]))
  assert.strictEqual(result.refs.length, 1, 'the thread with a kept bead is copied')
  assert.strictEqual(result.beads, 1, 'one bead is counted')
  const threadDict = out.context.lookup(result.refs[0]) as PDFDict
  const beadRef = valueOf(threadDict, '/F') as PDFRef
  const bead = out.context.lookup(beadRef) as PDFDict
  assert.strictEqual(valueOf(bead, '/T'), result.refs[0], 'the bead points at the thread')
  assert.strictEqual(valueOf(bead, '/P'), outPage.ref, 'the bead points at the output page')
  assert.strictEqual(valueOf(bead, '/N'), beadRef, 'the ring closes on itself')
  assert.strictEqual(valueOf(bead, '/V'), beadRef, 'the predecessor is the bead itself')
  assert.strictEqual((valueOf(bead, '/MC') as PDFHexString).decodeText(), 'A', 'the plain bead value is kept')
}

{
  // Both pages are in the output: the ring keeps its two-bead order.
  const out = await PDFDocument.create()
  const outOne = await out.addPage([300, 200])
  const outTwo = await out.addPage([300, 200])
  const result = copyPdfThreads(out, source, new Map([[1, { page: outOne }], [2, { page: outTwo }]]))
  assert.strictEqual(result.beads, 2, 'both beads are counted')
  const threadDict = out.context.lookup(result.refs[0]) as PDFDict
  const one = out.context.lookup(valueOf(threadDict, '/F') as PDFRef) as PDFDict
  const twoRef = valueOf(one, '/N') as PDFRef
  const two = out.context.lookup(twoRef) as PDFDict
  assert.strictEqual(valueOf(two, '/P'), outTwo.ref, 'the second bead points at the second page')
  assert.strictEqual(valueOf(two, '/V'), valueOf(threadDict, '/F'), 'the predecessor is the first bead')
  assert.strictEqual(valueOf(one, '/N'), twoRef, 'the successor is the second bead')
}

console.log('pdf-threads: copyPdfThreads copies the bead ring, closes it around kept beads, keeps thread and bead values, and leaves threads without beads out.')