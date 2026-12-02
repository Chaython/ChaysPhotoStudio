/**
 * The portfolio of a PDF.
 *
 * A portfolio is a collection of files that a document carries, such as the
 * sheets of a spreadsheet. It lives in the catalog under `/Collection` and was
 * introduced with PDF 1.7.
 *
 * The collection names its details, the way it is shown and a schema that
 * holds the items of the collection. Every item names a file, and the file
 * travels with its own content.
 *
 * The portfolio is copied into the output, so a reader that shows the
 * collection of a document finds the same files.
 */
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFObjectCopier,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { copyPdfPlainValue, resolvePdfValue } from './pdf-plain-values'

/** The largest number of items that are copied from one portfolio. */
const MAX_ITEMS = 512

/**
 * Copy the portfolio of a source into an output.
 *
 * The details of the collection are plain data, so they are copied as they
 * are. The items of the schema carry the files of the collection, so they are
 * copied with their streams.
 */
export function copyPdfPortfolio(
  out: PDFDocument,
  source: PDFDocument,
  collection: PDFDict,
  copier: PDFObjectCopier,
): PDFDict | null {
  const dest = out.context.obj({ Type: 'Collection' })
  for (const [key, value] of collection.entries()) {
    const name = key.toString()
    if (name === '/Type' || name === '/Schema') continue
    const copied = copyPdfPlainValue(out, source, value)
    if (copied) dest.set(key, copied)
  }
  const schema = collection.lookupMaybe(PDFName.of('Schema'), PDFDict)
  if (schema) {
    const copied = copyCollectionSchema(out, source, schema, copier)
    if (copied) dest.set(PDFName.of('Schema'), copied)
  }
  return dest
}

/**
 * Copy the schema of a portfolio into an output.
 *
 * The schema names the items of the collection and how they are shown. The
 * items carry the files of the collection, so they are copied with their
 * streams; the rest of the schema is plain data.
 */
function copyCollectionSchema(
  out: PDFDocument,
  source: PDFDocument,
  schema: PDFDict,
  copier: PDFObjectCopier,
): PDFDict | null {
  const dest = out.context.obj({})
  for (const [key, value] of schema.entries()) {
    const name = key.toString()
    if (name === '/Type' || name === '/Items') continue
    const copied = copyPdfPlainValue(out, source, value)
    if (copied) dest.set(key, copied)
  }
  const items = schema.lookupMaybe(PDFName.of('Items'), PDFArray)
  if (items) {
    const list: PDFObject[] = []
    for (let index = 0; index < items.size() && list.length < MAX_ITEMS; index++) {
      const item = items.get(index)
      const resolved = resolvePdfValue(source, item)
      if (!(resolved instanceof PDFDict)) continue
      const copied = copyCollectionItem(out, source, resolved, copier)
      if (copied) list.push(copied)
    }
    if (list.length) dest.set(PDFName.of('Items'), out.context.obj(list))
  }
  return dest
}

/**
 * Copy one item of a portfolio into an output.
 *
 * An item names a file of the collection. The file travels with its own
 * content, so the streams of the item are copied as well.
 */
function copyCollectionItem(
  out: PDFDocument,
  source: PDFDocument,
  item: PDFDict,
  copier: PDFObjectCopier,
): PDFDict | null {
  const dest = out.context.obj({})
  for (const [key, value] of item.entries()) {
    const name = key.toString()
    if (name === '/Type' || name === '/FS' || name === '/EF') continue
    const copied = copyPdfPlainValue(out, source, value)
    if (copied) dest.set(key, copied)
  }
  const spec = item.get(PDFName.of('FS'))
  if (spec) dest.set(PDFName.of('FS'), copier.copy(spec))
  const files = item.get(PDFName.of('EF'))
  if (files) {
    const resolved = resolvePdfValue(source, files)
    if (resolved instanceof PDFDict) {
      dest.set(PDFName.of('EF'), copier.copy(resolved))
    }
  }
  return dest
}
