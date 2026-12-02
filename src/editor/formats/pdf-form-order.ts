/**
 * The calculation order of a form.
 *
 * A form may name the order in which its fields are calculated when the
 * document is opened or when a value changes. The order lives in the form
 * under `/CO` and holds the fields in that order.
 *
 * The export rebuilds the fields of an imported form, so the order is carried
 * over by name: a field of the source that was not registered again is left
 * out of the order, because a calculation cannot run on a field that is not
 * there.
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  type PDFDocument,
} from 'pdf-lib'

/** The largest number of fields that are carried into one calculation order. */
const MAX_FIELDS = 4096

/**
 * The fully qualified name of a field.
 *
 * The name of a field is the partial names of the field and of its parents,
 * joined with a period. A field without a name has no fully qualified name.
 */
export function pdfFieldFullName(doc: PDFDocument, field: PDFDict): string | null {
  const parts: string[] = []
  const name = field.get(PDFName.of('T'))
  if (name instanceof PDFString || name instanceof PDFHexString) parts.push(name.decodeText())
  let parent = field.get(PDFName.of('Parent'))
  for (let depth = 0; depth < 32 && parent instanceof PDFRef; depth++) {
    const dict = doc.context.lookup(parent, PDFDict)
    if (!dict) break
    const partial = dict.get(PDFName.of('T'))
    if (partial instanceof PDFString || partial instanceof PDFHexString) {
      parts.unshift(partial.decodeText())
    }
    parent = dict.get(PDFName.of('Parent'))
  }
  if (!parts.length) return null
  return parts.join('.')
}

/**
 * The names of the fields in the calculation order of a document.
 *
 * The names are read from the source, so they can be matched with the fields
 * the export registers again.
 */
export function pdfCalculationOrder(source: PDFDocument): string[] {
  const acroForm = source.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  const order = acroForm?.lookupMaybe(PDFName.of('CO'), PDFArray)
  if (!order) return []
  const names: string[] = []
  for (let index = 0; index < order.size() && names.length < MAX_FIELDS; index++) {
    const entry = order.get(index)
    const field = entry instanceof PDFRef ? source.context.lookup(entry, PDFDict) : entry
    if (!(field instanceof PDFDict)) continue
    const name = pdfFieldFullName(source, field)
    if (name) names.push(name)
  }
  return names
}

/**
 * The fields of a calculation order.
 *
 * A field of the source that was not registered again is left out, because a
 * calculation cannot run on a field that is not there.
 */
export function pdfCalculationRefs(
  names: readonly string[],
  fields: ReadonlyMap<string, PDFRef>,
): PDFRef[] {
  const refs: PDFRef[] = []
  for (const name of names) {
    const ref = fields.get(name)
    if (ref) refs.push(ref)
  }
  return refs
}

/**
 * Write a calculation order into the form of an output document.
 */
export function writePdfCalculationOrder(
  out: PDFDocument,
  refs: readonly PDFRef[],
): number {
  if (!refs.length) return 0
  const acroForm = out.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  if (!acroForm) return 0
  const list: PDFRef[] = []
  const seen = new Set<string>()
  for (const ref of refs) {
    const key = ref.toString()
    if (seen.has(key)) continue
    seen.add(key)
    list.push(ref)
  }
  if (!list.length) return 0
  acroForm.set(PDFName.of('CO'), out.context.obj(list))
  return list.length
}
