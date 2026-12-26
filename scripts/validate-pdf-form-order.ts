// Headless validation of pdfCalculationRefs in
// src/editor/formats/pdf-form-order.ts: resolve a list of field names to the
// PDF refs they name, skipping any name that is not present in the map.
import assert from 'node:assert/strict'
import { PDFRef } from 'pdf-lib'
import { pdfCalculationRefs } from '../src/editor/formats/pdf-form-order'

{
  const a = PDFRef.of(1, 0)
  const b = PDFRef.of(2, 0)
  const fields = new Map<string, PDFRef>([['a', a], ['b', b]])
  // Only the names present in the map are resolved, in order.
  assert.deepStrictEqual(pdfCalculationRefs(['a', 'b', 'c'], fields).map(r => r.toString()), ['1 0 R', '2 0 R'], 'missing names are skipped')
  assert.strictEqual(pdfCalculationRefs([], fields).length, 0, 'no names yields no refs')
  assert.strictEqual(pdfCalculationRefs(['z'], fields).length, 0, 'an unknown name yields no refs')
}

console.log('pdf form order: pdfCalculationRefs resolves known names and skips missing ones.')