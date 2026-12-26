// Headless validation of the pure PDF annotation identity helpers in
// src/editor/formats/pdf-annotation-identity.ts: isCanonicalPdfAnnotationId
// (indirect-object reference shape), normalizePdfAnnotationId (PDF.js and
// pdf-lib spellings -> one canonical key), and pdfAnnotationIdentity (stable
// source id + ordinal). The module is self-contained.
import assert from 'node:assert/strict'
import {
  isCanonicalPdfAnnotationId, normalizePdfAnnotationId, pdfAnnotationIdentity,
} from '../src/editor/formats/pdf-annotation-identity'

// isCanonicalPdfAnnotationId: only <obj>R<gen> with a nonzero object number.
assert.strictEqual(isCanonicalPdfAnnotationId('12R0'), true, '12R0 is canonical')
assert.strictEqual(isCanonicalPdfAnnotationId('1R0'), true, '1R0 is canonical')
assert.strictEqual(isCanonicalPdfAnnotationId('0R0'), false, 'a zero object number is not canonical')
assert.strictEqual(isCanonicalPdfAnnotationId('12 0 R'), false, 'the spaced pdf-lib spelling is not canonical')
assert.strictEqual(isCanonicalPdfAnnotationId('abc'), false, 'an opaque name is not canonical')
assert.strictEqual(isCanonicalPdfAnnotationId(123), false, 'a non-string is not canonical')

// normalizePdfAnnotationId: PDF.js and pdf-lib forms collapse to <obj>R<gen>.
assert.strictEqual(normalizePdfAnnotationId('12R'), '12R0', 'a bare PDF.js id defaults generation to 0')
assert.strictEqual(normalizePdfAnnotationId('12R3'), '12R3', 'a PDF.js id with generation is kept')
assert.strictEqual(normalizePdfAnnotationId('12 0 R'), '12R0', 'the pdf-lib spelling normalizes')
assert.strictEqual(normalizePdfAnnotationId('12 3 R'), '12R3', 'the pdf-lib generation is kept')
assert.strictEqual(normalizePdfAnnotationId('opaque-name'), 'opaque-name', 'an opaque identity is retained')
assert.strictEqual(normalizePdfAnnotationId(''), undefined, 'an empty id normalizes to undefined')
assert.strictEqual(normalizePdfAnnotationId(123), undefined, 'a non-string normalizes to undefined')

// pdfAnnotationIdentity: a canonical id is kept; an opaque one is dropped;
// a negative ordinal falls back to 0.
{
  const a = pdfAnnotationIdentity({ id: '12R0' }, 0)
  assert.strictEqual(a.sourceAnnotationId, '12R0', 'a canonical id is retained')
  assert.strictEqual(a.sourceAnnotationOrdinal, 0, 'the ordinal is kept')
  const b = pdfAnnotationIdentity({ id: 'opaque' }, 5)
  assert.strictEqual(b.sourceAnnotationId, undefined, 'an opaque id is dropped')
  assert.strictEqual(b.sourceAnnotationOrdinal, 5, 'the ordinal is kept for an opaque id')
  const c = pdfAnnotationIdentity({ id: '12R0' }, -1)
  assert.strictEqual(c.sourceAnnotationOrdinal, 0, 'a negative ordinal falls back to 0')
}

console.log('PDF annotation identity: isCanonical, normalize (PDF.js/pdf-lib), and pdfAnnotationIdentity verified.')
