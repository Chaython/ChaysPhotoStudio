// Headless validation of the plain-value guard in
// src/editor/formats/pdf-plain-values.ts. A plain value holds only text, names,
// numbers, booleans and null; a dict whose Type is a refused structural type
// (Page/Pages/Bead/Thread) is excluded so the source pages are never dragged in.
import assert from 'node:assert/strict'
import { PDFDocument, PDFDict, PDFName, PDFString, PDFNumber, PDFBool, PDFNull, PDFRef, PDFArray } from 'pdf-lib'
import { isPdfPlainValue, copyPdfPlainValue, resolvePdfValue, safePdfName, PDF_PLAIN_REFUSED_TYPES } from '../src/editor/formats/pdf-plain-values'

// The refused structural types.
assert.deepStrictEqual([...PDF_PLAIN_REFUSED_TYPES], ['Page', 'Pages', 'Bead', 'Thread'], 'refused type list')

const doc = await PDFDocument.create()
const ctx = doc.context

// Scalar leaves are always plain.
assert.strictEqual(isPdfPlainValue(doc, PDFString.of('hi') as never), true, 'a string is plain')
assert.strictEqual(isPdfPlainValue(doc, PDFNumber.of(5) as never), true, 'a number is plain')
assert.strictEqual(isPdfPlainValue(doc, PDFBool.True as never), true, 'a bool is plain')
assert.strictEqual(isPdfPlainValue(doc, PDFNull as never), true, 'null is plain')
assert.strictEqual(isPdfPlainValue(doc, PDFName.of('X') as never), true, 'a name is plain')

// An empty dict is plain; a refused Type excludes the dict.
assert.strictEqual(isPdfPlainValue(doc, PDFDict.withContext(ctx) as never), true, 'an empty dict is plain')
{
  const page = PDFDict.withContext(ctx)
  page.set(PDFName.of('Type'), PDFName.of('Page'))
  assert.strictEqual(isPdfPlainValue(doc, page as never), false, 'a Page-typed dict is refused')
}
{
  const bead = PDFDict.withContext(ctx)
  bead.set(PDFName.of('Type'), PDFName.of('Bead'))
  assert.strictEqual(isPdfPlainValue(doc, bead as never), false, 'a Bead-typed dict is refused')
}
{
  const widget = PDFDict.withContext(ctx)
  widget.set(PDFName.of('Type'), PDFName.of('Widget'))
  widget.set(PDFName.of('T'), PDFString.of('field'))
  assert.strictEqual(isPdfPlainValue(doc, widget as never), true, 'a Widget-typed dict stays plain')
}

// safePdfName reads a Type name without failing on other types.
{
  const withType = PDFDict.withContext(ctx)
  withType.set(PDFName.of('Type'), PDFName.of('Page'))
  assert.strictEqual(safePdfName(withType, 'Type'), 'Page', 'a Type name decodes')
  assert.strictEqual(safePdfName(PDFDict.withContext(ctx), 'Type'), null, 'a missing key is null')
  const wrongType = PDFDict.withContext(ctx)
  wrongType.set(PDFName.of('Type'), PDFString.of('x'))
  assert.strictEqual(safePdfName(wrongType, 'Type'), null, 'a non-name Type is null')
}

// resolvePdfValue follows a reference and passes a direct value through.
{
  const target = PDFDict.withContext(ctx)
  target.set(PDFName.of('T'), PDFString.of('v'))
  const ref = ctx.register(target)
  assert.strictEqual(resolvePdfValue(doc, ref), target, 'a ref resolves to its object')
  const direct = PDFString.of('direct')
  assert.strictEqual(resolvePdfValue(doc, direct), direct, 'a direct value passes through')
  assert.strictEqual(resolvePdfValue(doc, PDFRef.of(9999, 0)), null, 'a dangling ref resolves to null')
}

// copyPdfPlainValue clones scalars, copies plain dicts/arrays and refuses
// structural types, unresolved refs and deep nesting.
{
  const out = await PDFDocument.create()
  const scalar = copyPdfPlainValue(out, doc, PDFString.of('hi') as never)
  assert.strictEqual((scalar as PDFString).decodeText(), 'hi', 'a scalar clones')
  const arr = copyPdfPlainValue(out, doc, ctx.obj([PDFString.of('a'), PDFString.of('b')]) as never)
  assert.ok(arr instanceof PDFArray && arr.size() === 2, 'a plain array copies')
  const widget = PDFDict.withContext(ctx)
  widget.set(PDFName.of('T'), PDFString.of('field'))
  const copied = copyPdfPlainValue(out, doc, widget as never)
  assert.ok(copied instanceof PDFDict, 'a plain dict copies')
  assert.strictEqual((copied.lookupMaybe(PDFName.of('T'), PDFString) as PDFString).decodeText(), 'field', 'the copied dict keeps its entries')
  const page = PDFDict.withContext(ctx)
  page.set(PDFName.of('Type'), PDFName.of('Page'))
  assert.strictEqual(copyPdfPlainValue(out, doc, page as never), null, 'a Page-typed dict is refused')
  const widgetRef = ctx.register(widget)
  assert.ok(copyPdfPlainValue(out, doc, widgetRef) instanceof PDFDict, 'a ref to a plain dict copies')
  let deep = PDFString.of('x') as never
  for (let i = 0; i < 10; i++) deep = ctx.obj([deep]) as never
  assert.strictEqual(copyPdfPlainValue(out, doc, deep), null, 'nesting past MAX_DEPTH is refused')
}

console.log('pdf plain values: refused types, scalar leaves, Type-based dict exclusion, safePdfName, resolvePdfValue and copyPdfPlainValue verified.')