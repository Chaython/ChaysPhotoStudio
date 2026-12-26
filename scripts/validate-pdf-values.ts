// Headless validation of two pure PDF value helpers: comparePdfVersions
// (src/editor/formats/pdf-version.ts — version ordering with missing components
// counting as zero) and canonicalPdfPageNumber (src/editor/formats/
// pdf-page-groups.ts — a positive safe-integer page number or null).
import assert from 'node:assert/strict'
import { comparePdfVersions } from '../src/editor/formats/pdf-version'
import { canonicalPdfPageNumber, layerHasPdfSource, layerPdfSourcePageNumber } from '../src/editor/formats/pdf-page-groups'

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

console.log('PDF values: comparePdfVersions ordering, canonicalPdfPageNumber canonicalization, and layer PDF-source helpers verified.')

