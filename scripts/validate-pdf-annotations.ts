// Headless validation of the PDF annotation export flags in
// src/editor/formats/pdf-annotation-entries.ts. The print flag is always kept
// and only behaviour flags (no-zoom/no-rotate/read-only/locked) survive; the
// visibility flags (invisible/hidden/no-view) are deliberately dropped.
import assert from 'node:assert/strict'
import {
  pdfAnnotationFlags, PDF_ANNOTATION_PRINT, PDF_ANNOTATION_INVISIBLE,
  PDF_ANNOTATION_HIDDEN, PDF_ANNOTATION_NO_VIEW,
} from '../src/editor/formats/pdf-annotation-entries'

// The visible flag constants the export intentionally ignores.
assert.strictEqual(PDF_ANNOTATION_PRINT, 4, 'print flag')
assert.strictEqual(PDF_ANNOTATION_INVISIBLE, 1, 'invisible flag')
assert.strictEqual(PDF_ANNOTATION_HIDDEN, 2, 'hidden flag')
assert.strictEqual(PDF_ANNOTATION_NO_VIEW, 32, 'no-view flag')

// Print is always set; behaviour bits survive, visibility bits are dropped.
assert.strictEqual(pdfAnnotationFlags(undefined), 4, 'no source keeps only print')
assert.strictEqual(pdfAnnotationFlags(NaN), 4, 'a non-finite source keeps only print')
assert.strictEqual(pdfAnnotationFlags(2), 4, 'hidden is dropped')
assert.strictEqual(pdfAnnotationFlags(2.7), 4, 'a fractional source truncates to print')
assert.strictEqual(pdfAnnotationFlags(8), 12, 'no-zoom survives alongside print')
assert.strictEqual(pdfAnnotationFlags(64), 68, 'read-only survives alongside print')
assert.strictEqual(pdfAnnotationFlags(728), 732, 'every behaviour flag survives')

console.log('pdf annotations: print-always-set export flags with behaviour kept and visibility dropped verified.')