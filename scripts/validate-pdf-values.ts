// Headless validation of two pure PDF value helpers: comparePdfVersions
// (src/editor/formats/pdf-version.ts — version ordering with missing components
// counting as zero) and canonicalPdfPageNumber (src/editor/formats/
// pdf-page-groups.ts — a positive safe-integer page number or null).
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { comparePdfVersions, raisePdfVersion } from '../src/editor/formats/pdf-version'
import { canonicalPdfPageNumber, layerHasPdfSource, layerPdfSourcePageNumber, normalizeLayerPdfSource } from '../src/editor/formats/pdf-page-groups'

// comparePdfVersions: component-wise, missing components count as zero.
assert.strictEqual(comparePdfVersions('1.7', '1.10'), -1, '1.7 is older than 1.10')
assert.strictEqual(comparePdfVersions('2', '1.7'), 1, '2 is newer than 1.7')
assert.strictEqual(comparePdfVersions('1.7', '1.7'), 0, 'equal versions compare 0')
assert.strictEqual(comparePdfVersions('1.7', '1.7.1'), -1, 'an extra trailing component makes it newer')
assert.strictEqual(comparePdfVersions(' 2.0 ', '2'), 0, 'whitespace is trimmed and missing components are zero')

// canonicalPdfPageNumber: only a positive safe integer is canonical.
assert.strictEqual(canonicalPdfPageNumber(3), 3, 'a positive integer is canonical')
assert.strictEqual(canonicalPdfPageNumber(0), null, 'zero is not canonical')
assert.strictEqual(canonicalPdfPageNumber(-1), null, 'a negative page is not canonical')
assert.strictEqual(canonicalPdfPageNumber(1.5), null, 'a fractional page is not canonical')
assert.strictEqual(canonicalPdfPageNumber('2'), null, 'a string page is not canonical')
assert.strictEqual(canonicalPdfPageNumber(null), null, 'null is not canonical')

// Layer PDF-source detection and page-number resolution.
assert.strictEqual(layerHasPdfSource({} as never), false, 'a bare layer has no PDF source')
assert.strictEqual(layerHasPdfSource({ hasPdfSource: true } as never), true, 'an explicit flag wins')
assert.strictEqual(layerHasPdfSource({ pdfSource: { sourceFormat: 'pdf' } } as never), true, 'a pdf source is detected')
assert.strictEqual(layerHasPdfSource({ pdfSource: { sourceFormat: 'png' } } as never), false, 'a non-pdf source is not detected')
assert.strictEqual(layerPdfSourcePageNumber({ pdfSourcePageNumber: 3 } as never), 3, 'a direct page number is used')
assert.strictEqual(layerPdfSourcePageNumber({ pdfSourcePageNumber: 1.5 } as never), null, 'a non-integer page number is rejected')
assert.strictEqual(layerPdfSourcePageNumber({} as never), null, 'a layer without a source has no page number')

// normalizeLayerPdfSource: project-round-trip normalization of a pdf source record.
assert.strictEqual(normalizeLayerPdfSource(null), undefined, 'null is not a source')
assert.strictEqual(normalizeLayerPdfSource([1] as never), undefined, 'an array is not a source')
assert.strictEqual(normalizeLayerPdfSource({ sourceFormat: 'png' } as never), undefined, 'a non-pdf source is dropped')
assert.deepStrictEqual(normalizeLayerPdfSource({ sourceFormat: 'pdf' } as never), { sourceFormat: 'pdf' }, 'a bare pdf record normalizes to the format only')
assert.deepStrictEqual(
  normalizeLayerPdfSource({ sourceFormat: 'pdf', pageNumber: 3 } as never),
  { sourceFormat: 'pdf', pageNumber: 3 },
  'a valid page number is kept and the exact page state is not emitted')
assert.deepStrictEqual(
  normalizeLayerPdfSource({ sourceFormat: 'pdf', pageNumber: -1 } as never),
  { sourceFormat: 'pdf', sourcePageState: 'malformed' },
  'a malformed page drops the number and emits the malformed page state')
assert.deepStrictEqual(
  normalizeLayerPdfSource({ sourceFormat: 'pdf', sourceAnnotationId: '5R', sourceAnnotationOrdinal: 2, sourcePdfId: 'doc1' } as never),
  { sourceFormat: 'pdf', sourceAnnotationId: '5R0', sourceAnnotationOrdinal: 2, sourcePdfId: 'doc1' },
  'canonical id, ordinal and source id are kept')
assert.deepStrictEqual(
  normalizeLayerPdfSource({ sourceFormat: 'pdf', sourceAnnotationId: 'not-an-id', sourceAnnotationOrdinal: -1 } as never),
  { sourceFormat: 'pdf' },
  'a non-canonical id and a negative ordinal are dropped')
assert.deepStrictEqual(
  normalizeLayerPdfSource({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationId: '5R', sourceAnnotationIdentityState: 'missing' } as never),
  { sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationId: '5R0', sourceAnnotationIdentityState: 'malformed' },
  'a declared state contradicting the derived state is malformed')
assert.deepStrictEqual(
  normalizeLayerPdfSource({ sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationId: '5R', sourceAnnotationIdentityState: 'exact' } as never),
  { sourceFormat: 'pdf', sourceObjectClass: 'annotation', sourceAnnotationId: '5R0', sourceAnnotationIdentityState: 'exact' },
  'a matching declared annotation state is not emitted')
{
  const long = 'a'.repeat(12000)
  const compacted = normalizeLayerPdfSource({ sourceFormat: 'pdf', sourceText: long } as never)
  assert.strictEqual((compacted?.sourceText as string).length, 10000, 'sourceText is compacted to 10000 chars')
}
assert.strictEqual(normalizeLayerPdfSource({ sourceFormat: 'pdf', sourceFieldFlags: -5 } as never)?.sourceFieldFlags, 0, 'an invalid field flag becomes 0')
assert.strictEqual(normalizeLayerPdfSource({ sourceFormat: 'pdf', sourceFieldFlags: 68 } as never)?.sourceFieldFlags, 68, 'a valid field flag is kept')
assert.ok(!('sourceFieldValue' in (normalizeLayerPdfSource({ sourceFormat: 'pdf', sourceFieldValue: Array(100).fill('x'.repeat(2000)) } as never) ?? {})), 'an oversized field value is dropped')

// raisePdfVersion: writes /Version when newer; refuses invalid, equal and older.
{
  const doc = await PDFDocument.create()
  assert.strictEqual(raisePdfVersion(doc, '2.0'), true, 'a fresh document takes the version')
  const read = () => (doc.catalog.lookupMaybe(PDFName.of('Version'), PDFString) as PDFString).decodeText()
  assert.strictEqual(read(), '2.0', 'the version is written to the catalog')
  assert.strictEqual(raisePdfVersion(doc, '1.7'), false, 'an older version is refused')
  assert.strictEqual(read(), '2.0', 'the newer version is kept')
  assert.strictEqual(raisePdfVersion(doc, 'not a version'), false, 'an invalid version is refused')
  assert.strictEqual(raisePdfVersion(doc, '  2.0  '), false, 'an equal (trimmed) version is refused')
}

console.log('PDF values: comparePdfVersions ordering, raisePdfVersion catalog writes, canonicalPdfPageNumber canonicalization, layer PDF-source helpers and normalizeLayerPdfSource round-trip normalization verified.')

