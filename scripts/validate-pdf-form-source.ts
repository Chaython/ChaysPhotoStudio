// Headless validation of pdfSourceFieldInfo in src/editor/formats/pdf-form-source.ts:
// the form entries PDF.js does not expose (/RV, /TI, /TM, /DS, /Q, /A), read
// back from a real pdf-lib form document. Also the rich-text stripper.
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFString, PDFNumber } from 'pdf-lib'
import { pdfSourceFieldInfo, pdfRichTextPlainText } from '../src/editor/formats/pdf-form-source'

// pdfRichTextPlainText: markup is discarded, words/breaks/entities survive.
assert.strictEqual(pdfRichTextPlainText('<b>Bold</b> &amp; <i>italic</i>'), 'Bold & italic', 'tags stripped, entities decoded')
assert.strictEqual(pdfRichTextPlainText('line1<br>line2'), 'line1\nline2', 'br becomes a line break')
assert.strictEqual(pdfRichTextPlainText(''), '', 'empty input is empty')

// A form field's rich entries are recovered from the source bytes.
{
  const doc = await PDFDocument.create()
  const field = doc.getForm().createTextField('Total')
  const dict = field.acroField.dict
  dict.set(PDFName.of('RV'), PDFString.of('<b>Bold</b> text'))
  dict.set(PDFName.of('TI'), PDFString.of('part.one'))
  dict.set(PDFName.of('TM'), PDFString.of('model.total'))
  dict.set(PDFName.of('DS'), PDFString.of('Helvetica_0'))
  dict.set(PDFName.of('Q'), PDFNumber.of(1))
  dict.set(PDFName.of('A'), doc.context.obj({ S: PDFName.of('JavaScript'), JS: PDFString.of('app.beep()') }))
  const bytes = await doc.save()
  const info = await pdfSourceFieldInfo(bytes)
  assert.ok(info instanceof Map, 'a map of field infos is returned')
  const entry = info.get('Total')
  assert.ok(entry, 'the field is recovered by its name')
  assert.strictEqual(entry!.richText, 'Bold text', 'rich text is stripped to plain text')
  assert.strictEqual(entry!.richTextXml, '<b>Bold</b> text', 'the rich-text XML is kept')
  assert.strictEqual(entry!.partialName, 'part.one', 'the partial name is kept')
  assert.strictEqual(entry!.mappingName, 'model.total', 'the mapping name is kept')
  assert.strictEqual(entry!.defaultStyle, 'Helvetica_0', 'the default style is kept')
  assert.strictEqual(entry!.quadding, 1, 'the quadding is kept')
  assert.deepStrictEqual(entry!.actionScripts, ['app.beep()'], 'the JavaScript action is kept')
}

// Guards: no bytes, too-short bytes and garbage all yield an empty map.
assert.strictEqual((await pdfSourceFieldInfo()).size, 0, 'no bytes yields an empty map')
assert.strictEqual((await pdfSourceFieldInfo(new Uint8Array(4))).size, 0, 'short bytes yield an empty map')
assert.strictEqual((await pdfSourceFieldInfo(new TextEncoder().encode('not a pdf'))).size, 0, 'garbage bytes yield an empty map')

console.log('pdf form source: pdfRichTextPlainText stripping and pdfSourceFieldInfo rich/partial/mapping/style/quadding/action recovery + guards verified.')