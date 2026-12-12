/**
 * The retained PDF source is indexed strictly.
 *
 * The exporter may reuse the original content of a page and may carry an
 * annotation of the source into the export. Both need an index that proves
 * that every page and every annotation of the retained bytes was seen. A
 * malformed page tree, a malformed annotation list, an annotation without a
 * subtype or a rectangle, an orphan pop-up and an unresolved reply therefore
 * fail closed instead of authorizing a partial source.
 *
 * The durable ownership of the document is checked as well: malformed
 * evidence is never repaired into a smaller valid list, and two independent
 * pieces of evidence that disagree make the export fail closed.
 */
import { strict as assert } from 'node:assert'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
} from 'pdf-lib'
import { PdfSourceIndex } from '../src/editor/formats/pdf-source-index'
import {
  clonePdfSourceOwnership,
  normalizePdfSourceOwnership,
  reconcilePdfSourceOwnership,
} from '../src/editor/formats/pdf-ownership'
import {
  isCanonicalPdfFingerprint,
  pdfSourcePageFingerprint,
} from '../src/editor/formats/pdf-raster-fingerprint'
import type { PdfSourceFile, PdfSourceOwnership } from '../src/editor/types'

/** A source with one page and one piece of text on it. */
async function baseSource(): Promise<PDFDocument> {
  const source = await PDFDocument.create()
  const page = source.addPage([200, 100])
  const font = await source.embedFont(StandardFonts.Helvetica)
  page.drawText('Hello', { x: 10, y: 80, size: 12, font })
  return source
}

/** Index the bytes of a source document. */
async function indexOf(source: PDFDocument): Promise<PdfSourceIndex> {
  const bytes = await source.save()
  const index = await PdfSourceIndex.load(new Uint8Array(bytes))
  assert.ok(index, 'the retained source is indexed')
  return index
}

/** The message of a failed call. */
async function failure(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  throw new Error('the operation was expected to fail')
}

// ---------- a malformed annotation list fails the index ----------
{
  const source = await baseSource()
  const page = source.getPage(0)
  page.node.set(PDFName.of('Annots'), source.context.obj([PDFNumber.of(7)]))
  const message = await failure(() => indexOf(source))
  assert.match(message, /could not be indexed safely/,
    'a malformed annotation entry fails the index closed')
  assert.match(message, /annotation entry is malformed/,
    'the diagnosis names the malformed annotation entry')
}

{
  const source = await baseSource()
  const page = source.getPage(0)
  page.node.set(PDFName.of('Annots'), PDFName.of('Broken'))
  const message = await failure(() => indexOf(source))
  assert.match(message, /annotation list is malformed/,
    'an annotation list that is not an array fails the index closed')
}

// ---------- an annotation without a subtype or a rectangle fails the index ----------
{
  const source = await baseSource()
  const page = source.getPage(0)
  const annotation = source.context.obj({ Type: 'Annot', Rect: [10, 10, 50, 30] })
  page.node.set(PDFName.of('Annots'), source.context.obj([annotation]))
  const message = await failure(() => indexOf(source))
  assert.match(message, /has no valid subtype/,
    'an annotation without a subtype fails the index closed')
}

{
  const source = await baseSource()
  const page = source.getPage(0)
  const annotation = source.context.obj({ Type: 'Annot', Subtype: 'Text' })
  page.node.set(PDFName.of('Annots'), source.context.obj([annotation]))
  const message = await failure(() => indexOf(source))
  assert.match(message, /has no valid rectangle/,
    'an annotation without a rectangle fails the index closed')
}

{
  const source = await baseSource()
  const page = source.getPage(0)
  const annotation = source.context.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [50, 30, 10, 10],
  })
  page.node.set(PDFName.of('Annots'), source.context.obj([annotation]))
  const message = await failure(() => indexOf(source))
  assert.match(message, /has no valid rectangle/,
    'an annotation with an empty rectangle fails the index closed')
}

// ---------- an incomplete page tree fails the index ----------
{
  const source = await baseSource()
  source.catalog.Pages().delete(PDFName.of('Count'))
  const message = await failure(() => indexOf(source))
  assert.match(message, /page tree is incomplete/,
    'a page tree without a count fails the index closed')
}

{
  const source = await baseSource()
  source.catalog.Pages().set(PDFName.of('Count'), PDFNumber.of(1.5))
  const message = await failure(() => indexOf(source))
  assert.match(message, /page tree is incomplete/,
    'a page tree with a fractional count fails the index closed')
}

{
  const source = await baseSource()
  source.catalog.Pages().set(PDFName.of('Count'), PDFNumber.of(7))
  const message = await failure(() => indexOf(source))
  assert.match(message, /page tree has an inconsistent page count/,
    'a page tree that lies about its size fails the index closed')
}

{
  const source = await baseSource()
  const kids = source.catalog.Pages().Kids()
  kids.push(PDFNumber.of(3))
  const message = await failure(() => indexOf(source))
  assert.match(message, /page tree has an invalid child/,
    'a page tree with an invalid child fails the index closed')
}

// ---------- a pop-up and a reply need their counterpart ----------
{
  const source = await baseSource()
  const page = source.getPage(0)
  const popup = source.context.obj({
    Type: 'Annot', Subtype: 'Popup', Rect: [10, 10, 50, 30],
  })
  page.node.addAnnot(source.context.register(popup))
  const message = await failure(() => indexOf(source))
  assert.match(message, /orphan pop-up/,
    'a pop-up without an owner fails the index closed')
}

{
  const source = await baseSource()
  const page = source.getPage(0)
  const reply = source.context.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 50, 30], IRT: PDFNumber.of(3),
  })
  page.node.addAnnot(source.context.register(reply))
  const message = await failure(() => indexOf(source))
  assert.match(message, /unresolved reply/,
    'a reply that names nothing fails the index closed')
}

{
  const source = await baseSource()
  const page = source.getPage(0)
  const other = source.context.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [60, 60, 90, 80],
  })
  const otherRef = source.context.register(other)
  const popup = source.context.obj({
    Type: 'Annot', Subtype: 'Popup', Rect: [10, 10, 50, 30], Parent: otherRef,
  })
  const popupRef = source.context.register(popup)
  const note = source.context.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 50, 30], Popup: popupRef,
  })
  page.node.addAnnot(source.context.register(note))
  page.node.addAnnot(popupRef)
  const message = await failure(() => indexOf(source))
  assert.match(message, /pop-up parents disagree/,
    'a pop-up that names another annotation fails the index closed')
}

{
  const source = await baseSource()
  const page = source.getPage(0)
  const note = source.context.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 50, 30],
    Contents: PDFString.of('A note'),
  })
  const noteRef = source.context.register(note)
  page.node.set(PDFName.of('Annots'), source.context.obj([
    source.context.obj({
      Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 50, 30], Popup: noteRef,
    }),
  ]))
  const message = await failure(() => indexOf(source))
  assert.match(message, /malformed pop-up/,
    'an annotation whose pop-up is not a pop-up fails the index closed')
}

// ---------- the same annotation under two indirect objects is one annotation ----------
{
  const source = await baseSource()
  const page = source.getPage(0)
  const note = source.context.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 50, 30],
    Contents: PDFString.of('A note'),
  })
  // The same dictionary is stored twice under two indirect objects, the way
  // PDF.js and pdf-lib name one annotation differently.
  const firstRef = source.context.register(note)
  const secondRef = source.context.register(note)
  const popup = source.context.obj({
    Type: 'Annot', Subtype: 'Popup', Rect: [10, 10, 50, 30], Parent: secondRef,
  })
  const popupRef = source.context.register(popup)
  page.node.addAnnot(firstRef)
  page.node.addAnnot(popupRef)
  const index = await indexOf(source)
  assert.ok(index, 'a twin object does not fail the index')
}

// ---------- a form control and a link that the import did not recover fail closed ----------
{
  const source = await PDFDocument.create()
  const page = source.addPage([200, 100])
  const field = source.getForm().createTextField('customer name')
  field.addToPage(page, { x: 20, y: 60, width: 120, height: 20 })
  const index = await indexOf(source)
  assert.equal(index.coveredWidgets(1, []), false,
    'an unrecovered widget is not safe even when its appearance could be copied')
  const target = await PDFDocument.create()
  const message = await failure(async () => index.carriedAnnotations(
    target, 1, [], 200, 100, new Map([[1, source.getPage(0)]])))
  assert.match(message, /PDF source Widget on page 1 was not recovered/,
    'an unrecovered widget cannot be carried into the export')
}

{
  const source = await baseSource()
  const page = source.getPage(0)
  const link = source.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 50, 30],
    A: source.context.obj({ S: 'URI', URI: PDFString.of('https://example.com') }),
  })
  page.node.addAnnot(source.context.register(link))
  const index = await indexOf(source)
  const target = await PDFDocument.create()
  const message = await failure(async () => index.carriedAnnotations(
    target, 1, [], 200, 100, new Map([[1, source.getPage(0)]])))
  assert.match(message, /PDF source Link on page 1 was not recovered/,
    'an unrecovered link cannot be carried into the export')
}

{
  const source = await baseSource()
  const page = source.getPage(0)
  const note = source.context.register(source.context.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 50, 30],
    Contents: PDFString.of('A note'),
  }))
  const popup = source.context.register(source.context.obj({
    Type: 'Annot', Subtype: 'Popup', Rect: [10, 10, 50, 30], Parent: note,
  }))
  page.node.addAnnot(note)
  page.node.addAnnot(popup)
  const index = await indexOf(source)
  const target = await PDFDocument.create()
  const message = await failure(async () => index.carriedAnnotations(
    target, 1, [], 200, 100, new Map([[1, source.getPage(0)]])))
  assert.match(message, /pop-up on page 1 has an unrecovered parent/,
    'an unrecovered pop-up cannot be carried into the export')
}

// ---------- the durable ownership is never repaired into a smaller valid list ----------
{
  assert.equal(normalizePdfSourceOwnership(undefined), undefined,
    'no evidence stays no evidence')
  const valid = normalizePdfSourceOwnership({
    sourcePdfId: 'source-1', importedPages: [0, 2],
  })
  assert.deepEqual(valid, { sourcePdfId: 'source-1', importedPages: [0, 2] },
    'valid ownership is kept as it is')
}

{
  const malformed = normalizePdfSourceOwnership({
    sourcePdfId: 'source-1', importedPages: [0, -1, 0, 1.5],
  })
  assert.ok(malformed?.importedPagesMalformed,
    'a malformed imported-page list is marked instead of narrowed')
  assert.deepEqual(malformed?.importedPages, [0],
    'the valid prefix of a malformed list is kept for diagnosis')
}

{
  const malformed = normalizePdfSourceOwnership({
    sourcePdfId: 'source-1', importedPages: [0], annotationOverflowPages: [0, 1, 1],
  })
  assert.ok(malformed?.annotationOverflowPagesMalformed,
    'a malformed annotation-overflow list is marked')
  assert.deepEqual(malformed?.annotationOverflowPages, [1],
    'the valid entries of a malformed overflow list are kept')
}

{
  const malformed = normalizePdfSourceOwnership({
    sourcePdfId: 'source-1', importedPages: [0], navigationIncomplete: 'yes',
  })
  assert.ok(malformed?.navigationIncompleteMalformed,
    'a navigation marker that is not the explicit marker is malformed evidence')
  assert.equal(malformed?.navigationIncomplete, undefined,
    'a malformed navigation marker never reads as a complete navigation')
}

{
  const malformed = normalizePdfSourceOwnership({
    sourcePdfId: '', importedPages: [0],
  })
  assert.ok(malformed?.sourcePdfIdMalformed,
    'an empty source-container identity is malformed evidence')
}

// ---------- two independent pieces of evidence that disagree fail closed ----------
{
  const durable: PdfSourceOwnership = { sourcePdfId: 'source-1', importedPages: [0] }
  const live: PdfSourceFile = {
    bytes: new Uint8Array([1, 2, 3]),
    fileName: 'source.pdf',
    sourcePdfId: 'source-2',
    pageCount: 2,
    importedPages: [0],
  }
  const message = await failure(async () => reconcilePdfSourceOwnership(durable, live))
  assert.match(message, /source-container identities do not agree/,
    'two source-container identities that disagree fail closed')
}

{
  const durable: PdfSourceOwnership = { sourcePdfId: 'source-1', importedPages: [0] }
  const live: PdfSourceFile = {
    bytes: new Uint8Array([1, 2, 3]),
    fileName: 'source.pdf',
    sourcePdfId: 'source-1',
    pageCount: 2,
    importedPages: [1],
  }
  const message = await failure(async () => reconcilePdfSourceOwnership(durable, live))
  assert.match(message, /imported-page ownership does not agree/,
    'two imported-page lists that disagree fail closed')
}

{
  const durable: PdfSourceOwnership = {
    sourcePdfId: 'source-1', importedPages: [0], navigationIncomplete: true,
  }
  const live: PdfSourceFile = {
    bytes: new Uint8Array([1, 2, 3]),
    fileName: 'source.pdf',
    sourcePdfId: 'source-1',
    pageCount: 1,
    importedPages: [0],
  }
  const message = await failure(async () => reconcilePdfSourceOwnership(durable, live))
  assert.match(message, /navigation ownership does not agree/,
    'a durable navigation marker and a complete navigation fail closed')
}

{
  const durable: PdfSourceOwnership = {
    sourcePdfId: 'source-1', importedPages: [0], navigationIncomplete: true,
  }
  const live: PdfSourceFile = {
    bytes: new Uint8Array([1, 2, 3]),
    fileName: 'source.pdf',
    sourcePdfId: 'source-1',
    pageCount: 1,
    importedPages: [0],
    navigationIncomplete: true,
  }
  const reconciled = reconcilePdfSourceOwnership(durable, live)
  assert.equal(reconciled?.navigationIncomplete, true,
    'two pieces of evidence that agree keep the navigation marker')
}

// ---------- a clone never shares the arrays of its source ----------
{
  const source: PdfSourceOwnership = {
    sourcePdfId: 'source-1', importedPages: [0, 1], annotationOverflowPages: [2],
  }
  const clone = clonePdfSourceOwnership(source)
  assert.ok(clone)
  clone.importedPages[0] = 9
  clone.annotationOverflowPages![0] = 9
  assert.equal(source.importedPages[0], 0, 'the imported pages of the source are untouched')
  assert.equal(source.annotationOverflowPages![0], 2,
    'the annotation-overflow pages of the source are untouched')
}

// ---------- a page fingerprint binds the container, the page and the raster ----------
{
  const raster = `sha256-v1:${'a'.repeat(64)}`
  assert.equal(isCanonicalPdfFingerprint(raster), true,
    'the canonical spelling of a fingerprint is recognized')
  assert.equal(isCanonicalPdfFingerprint(`sha256-v1:${'A'.repeat(64)}`), false,
    'a fingerprint is not canonical in upper case')
  assert.equal(isCanonicalPdfFingerprint('sha256-v1:short'), false,
    'a short digest is not a canonical fingerprint')
  const first = await pdfSourcePageFingerprint('source-1', 1, raster)
  const second = await pdfSourcePageFingerprint('source-2', 1, raster)
  const third = await pdfSourcePageFingerprint('source-1', 2, raster)
  assert.ok(first && second && third)
  assert.notEqual(first, second, 'the fingerprint binds the source container')
  assert.notEqual(first, third, 'the fingerprint binds the source page')
  assert.equal(await pdfSourcePageFingerprint('source-1', 1, 'not-a-fingerprint'), undefined,
    'a fingerprint without a canonical raster digest is not bound')
  assert.equal(await pdfSourcePageFingerprint('source-1', 0, raster), undefined,
    'a fingerprint of no page is not bound')
  assert.equal(await pdfSourcePageFingerprint('', 1, raster), undefined,
    'a fingerprint without a source container is not bound')
}

console.log('PDF retained source indexing, ownership evidence and page fingerprints passed')
