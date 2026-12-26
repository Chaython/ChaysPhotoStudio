// Headless validation of two pure PDF value helpers: comparePdfVersions
// (src/editor/formats/pdf-version.ts — version ordering with missing components
// counting as zero) and canonicalPdfPageNumber (src/editor/formats/
// pdf-page-groups.ts — a positive safe-integer page number or null).
import assert from 'node:assert/strict'
import { comparePdfVersions } from '../src/editor/formats/pdf-version'
import { canonicalPdfPageNumber } from '../src/editor/formats/pdf-page-groups'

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

console.log('PDF values: comparePdfVersions ordering and canonicalPdfPageNumber canonicalization verified.')
