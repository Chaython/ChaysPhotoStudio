import { strict as assert } from 'node:assert'
import { PDFDocument } from 'pdf-lib'
import {
  assertPdfBytes, deletePdfPages, extractPdfPages, insertPdfPages, mergePdfDocuments,
  applyPdfMetadata, readPdfInfo, reorderPdfPages, rotatePdfPages, updatePdfMetadata,
} from '../src/editor/formats/pdf-pages'

async function makePdf(sizes: Array<[number, number]>, title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  doc.setAuthor('Source Author')
  applyPdfMetadata(doc, { keywords: ['one', 'two'] })
  for (const [width, height] of sizes) doc.addPage([width, height])
  return doc.save()
}

const base = await makePdf([[100, 200], [300, 400], [500, 600]], 'Source PDF')
const info = await readPdfInfo(base)
assert.equal(info.pageCount, 3)
assert.equal(info.title, 'Source PDF')
assert.equal(info.author, 'Source Author')
assert.deepEqual(info.keywords, ['one', 'two'])
assert.deepEqual(info.pages.map(page => [page.width, page.height]), [[100, 200], [300, 400], [500, 600]])
assert.deepEqual(info.pages.map(page => page.rotation), [0, 0, 0])

const extracted = await readPdfInfo(await extractPdfPages(base, [2, 0]))
assert.equal(extracted.pageCount, 2)
assert.deepEqual(extracted.pages.map(page => [page.width, page.height]), [[500, 600], [100, 200]])
assert.equal(extracted.title, 'Source PDF')

const reordered = await readPdfInfo(await reorderPdfPages(base, [1, 2, 0]))
assert.deepEqual(reordered.pages.map(page => [page.width, page.height]), [[300, 400], [500, 600], [100, 200]])

const deleted = await readPdfInfo(await deletePdfPages(base, [1]))
assert.equal(deleted.pageCount, 2)
assert.deepEqual(deleted.pages.map(page => [page.width, page.height]), [[100, 200], [500, 600]])

const rotated = await readPdfInfo(await rotatePdfPages(base, { 0: 90, 2: 180 }))
assert.deepEqual(rotated.pages.map(page => page.rotation), [90, 0, 180])

const insertedSource = await makePdf([[200, 100]], 'Inserted')
const inserted = await readPdfInfo(await insertPdfPages(base, insertedSource, 1))
assert.equal(inserted.pageCount, 4)
assert.deepEqual(inserted.pages.map(page => [page.width, page.height]), [
  [100, 200], [200, 100], [300, 400], [500, 600],
])
assert.equal(inserted.title, 'Source PDF')
const appended = await readPdfInfo(await insertPdfPages(base, insertedSource, 3))
assert.equal(appended.pageCount, 4)
assert.deepEqual(appended.pages.map(page => [page.width, page.height]), [
  [100, 200], [300, 400], [500, 600], [200, 100],
])

const merged = await readPdfInfo(await mergePdfDocuments([base, insertedSource]))
assert.equal(merged.pageCount, 4)
assert.deepEqual(merged.pages.map(page => [page.width, page.height]), [
  [100, 200], [300, 400], [500, 600], [200, 100],
])

const remapped = await readPdfInfo(await updatePdfMetadata(base, {
  title: 'Updated', author: 'New Author', subject: 'Subject', keywords: ['three'],
}))
assert.equal(remapped.title, 'Updated')
assert.equal(remapped.author, 'New Author')
assert.equal(remapped.subject, 'Subject')
assert.deepEqual(remapped.keywords, ['three'])

const rotatedOnExtract = await readPdfInfo(await extractPdfPages(base, [0, 2], undefined, { 0: 270 }))
assert.deepEqual(rotatedOnExtract.pages.map(page => page.rotation), [270, 0])

assert.throws(() => assertPdfBytes(new Uint8Array()), /empty/)
await assert.rejects(readPdfInfo(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /%PDF/)
await assert.rejects(extractPdfPages(base, []), /at least one/)
await assert.rejects(extractPdfPages(base, [9]), /outside/)
await assert.rejects(extractPdfPages(base, [0, 0]), /more than once/)
await assert.rejects(reorderPdfPages(base, [0, 1]), /every page/)
await assert.rejects(deletePdfPages(base, [0, 1, 2]), /at least one page/)
await assert.rejects(rotatePdfPages(base, { 0: 45 }), /multiple of 90/)
await assert.rejects(insertPdfPages(base, insertedSource, 4), /outside/)
await assert.rejects(mergePdfDocuments([]), /at least one/)
const manyPages = (count: number) => Array.from({ length: count }, () => [10, 10] as [number, number])
const bigA = await makePdf(manyPages(257), 'Big A')
const bigB = await makePdf(manyPages(257), 'Big B')
await assert.rejects(insertPdfPages(bigA, bigB, 0), /limited to 512 pages/)
console.log('PDF page operations validation passed')
