// Headless validation of copyPdfPortfolio in src/editor/formats/pdf-portfolio.ts:
// the plain details of a collection are copied as they are and the schema
// items travel with their file specs.
import assert from 'node:assert/strict'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFObjectCopier, PDFName } from 'pdf-lib'
import { copyPdfPortfolio } from '../src/editor/formats/pdf-portfolio'

// PDFDict.get compares PDFName instances by identity, and PDFName.of is not
// interned, so look values up by their decoded key instead.
function valueOf(dict: PDFDict, name: string): unknown {
  for (const [key, value] of dict.entries()) {
    if (key.toString() === name) return value
  }
  return undefined
}

const source = await PDFDocument.create()
const fileSpec = source.context.register(source.context.obj({ F: 'file.txt' }))
const extraFiles = source.context.register(source.context.obj({ F: 'extra.txt' }))
const item = source.context.register(source.context.obj({ F: 'file.txt', FS: fileSpec, EF: extraFiles }))
const schema = source.context.register(source.context.obj({ Name: 'schema1', Items: source.context.obj([item]) }))
const collection = source.context.obj({ Title: 'Pack', Subtitle: 'X', Schema: schema })

{
  const out = await PDFDocument.create()
  const copier = PDFObjectCopier.for(source.context, out.context)
  const dest = copyPdfPortfolio(out, source, collection, copier)
  assert.ok(dest instanceof PDFDict, 'the portfolio is copied')
  assert.strictEqual((valueOf(dest!, '/Title') as PDFHexString).decodeText(), 'Pack', 'the plain details are copied')
  assert.strictEqual((valueOf(dest!, '/Subtitle') as PDFHexString).decodeText(), 'X', 'a second plain detail')
  const copiedSchema = valueOf(dest!, '/Schema') as PDFDict
  assert.ok(copiedSchema instanceof PDFDict, 'the schema is copied')
  assert.strictEqual((valueOf(copiedSchema, '/Name') as PDFHexString).decodeText(), 'schema1', 'the schema name is kept')
  const items = out.context.lookup(valueOf(copiedSchema, '/Items') as never) as PDFArray
  assert.strictEqual(items.size(), 1, 'one item is copied')
  const copiedItem = out.context.lookup(items.get(0)) as PDFDict
  assert.strictEqual((valueOf(copiedItem, '/F') as PDFHexString).decodeText(), 'file.txt', 'the item file name is kept')
  const copiedFs = out.context.lookup(valueOf(copiedItem, '/FS') as never) as PDFDict
  assert.strictEqual((valueOf(copiedFs, '/F') as PDFHexString).decodeText(), 'file.txt', 'the file spec travels')
  const copiedEf = out.context.lookup(valueOf(copiedItem, '/EF') as never) as PDFDict
  assert.strictEqual((valueOf(copiedEf, '/F') as PDFHexString).decodeText(), 'extra.txt', 'the extra files travel')
}

{
  // Without a schema only the plain details are written.
  const out = await PDFDocument.create()
  const copier = PDFObjectCopier.for(source.context, out.context)
  const dest = copyPdfPortfolio(out, source, source.context.obj({ Title: 'Solo' }), copier)
  assert.strictEqual(valueOf(dest!, '/Schema'), undefined, 'a collection without a schema has none')
  assert.strictEqual((valueOf(dest!, '/Title') as PDFHexString).decodeText(), 'Solo', 'the plain detail survives')
}

console.log('pdf-portfolio: copyPdfPortfolio copies plain collection details, the schema name and items with their file specs and extra files.')