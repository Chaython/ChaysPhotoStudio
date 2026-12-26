// Headless validation of the plain-value guard in
// src/editor/formats/pdf-plain-values.ts. A plain value holds only text, names,
// numbers, booleans and null; a dict whose Type is a refused structural type
// (Page/Pages/Bead/Thread) is excluded so the source pages are never dragged in.
import assert from 'node:assert/strict'
import { PDFDocument, PDFDict, PDFName, PDFString, PDFNumber, PDFBool, PDFNull } from 'pdf-lib'
import { isPdfPlainValue, PDF_PLAIN_REFUSED_TYPES } from '../src/editor/formats/pdf-plain-values'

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

console.log('pdf plain values: refused types, scalar leaves, and Type-based dict exclusion verified.')