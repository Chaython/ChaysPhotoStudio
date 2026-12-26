// Headless validation of pdfCalculationRefs in
// src/editor/formats/pdf-form-order.ts: resolve a list of field names to the
// PDF refs they name, skipping any name that is not present in the map.
import assert from 'node:assert/strict'
import { PDFRef, PDFDocument, PDFDict, PDFName, PDFString, PDFArray } from 'pdf-lib'
import { pdfCalculationRefs, pdfFieldFullName, pdfCalculationOrder, writePdfCalculationOrder } from '../src/editor/formats/pdf-form-order'

{
  const a = PDFRef.of(1, 0)
  const b = PDFRef.of(2, 0)
  const fields = new Map<string, PDFRef>([['a', a], ['b', b]])
  // Only the names present in the map are resolved, in order.
  assert.deepStrictEqual(pdfCalculationRefs(['a', 'b', 'c'], fields).map(r => r.toString()), ['1 0 R', '2 0 R'], 'missing names are skipped')
  assert.strictEqual(pdfCalculationRefs([], fields).length, 0, 'no names yields no refs')
  assert.strictEqual(pdfCalculationRefs(['z'], fields).length, 0, 'an unknown name yields no refs')
}

// pdfFieldFullName: parent partial names join the field name with a period.
{
  const doc = await PDFDocument.create()
  const grand = doc.context.obj({ T: PDFString.of('Root') })
  const parentRef = doc.context.register(doc.context.obj({ T: PDFString.of('Group'), Parent: doc.context.register(grand) }))
  const field = doc.context.obj({ T: PDFString.of('Total'), Parent: parentRef })
  assert.strictEqual(pdfFieldFullName(doc, field as PDFDict), 'Root.Group.Total', 'nested parent partials join')
  assert.strictEqual(pdfFieldFullName(doc, doc.context.obj({}) as PDFDict), null, 'a nameless field has no full name')
}

// pdfCalculationOrder reads the /CO array of the source AcroForm.
{
  const doc = await PDFDocument.create()
  const a = doc.context.register(doc.context.obj({ T: PDFString.of('A') }))
  const b = doc.context.register(doc.context.obj({ T: PDFString.of('B') }))
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ CO: doc.context.obj([a, b]) }))
  assert.deepStrictEqual(pdfCalculationOrder(doc), ['A', 'B'], 'the CO array yields field names in order')
  assert.deepStrictEqual(pdfCalculationOrder(await PDFDocument.create()), [], 'a document without an AcroForm has no order')
}

// writePdfCalculationOrder dedupes refs and writes /CO; it needs an AcroForm.
{
  const out = await PDFDocument.create()
  const a = out.context.register(out.context.obj({ T: PDFString.of('A') }))
  const b = out.context.register(out.context.obj({ T: PDFString.of('B') }))
  out.catalog.set(PDFName.of('AcroForm'), out.context.obj({}))
  assert.strictEqual(writePdfCalculationOrder(out, [a, a, b]), 2, 'duplicate refs collapse')
  const co = out.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)!.lookupMaybe(PDFName.of('CO'), PDFArray)
  assert.strictEqual(co!.size(), 2, 'the order is written back')
  assert.strictEqual(writePdfCalculationOrder(out, []), 0, 'no refs writes nothing')
  assert.strictEqual(writePdfCalculationOrder(await PDFDocument.create(), [a]), 0, 'a document without an AcroForm writes nothing')
}

console.log('pdf form order: pdfCalculationRefs name resolution, pdfFieldFullName parent joining, pdfCalculationOrder /CO reading and writePdfCalculationOrder dedupe/write verified.')