// Headless validation of normalizePdfSourceId in
// src/editor/formats/pdf-source-object.ts: a recovered PDF source id must be a
// trimmed, control-free string of at most 200 characters, else undefined.
import assert from 'node:assert/strict'
import { normalizePdfSourceId } from '../src/editor/formats/pdf-source-object'

assert.strictEqual(normalizePdfSourceId('  hi  '), 'hi', 'trims surrounding whitespace')
assert.strictEqual(normalizePdfSourceId(' a '), 'a', 'trims inner padding')
assert.strictEqual(normalizePdfSourceId(''), undefined, 'an empty string is rejected')
assert.strictEqual(normalizePdfSourceId(5 as never), undefined, 'a non-string is rejected')
assert.strictEqual(normalizePdfSourceId({} as never), undefined, 'an object is rejected')
assert.strictEqual(normalizePdfSourceId('a\u0001b'), undefined, 'a control character is rejected')
assert.strictEqual(normalizePdfSourceId('a\u007fb'), undefined, 'a DEL character is rejected')
assert.strictEqual(normalizePdfSourceId('x'.repeat(200))?.length, 200, 'exactly 200 chars is allowed')
assert.strictEqual(normalizePdfSourceId('x'.repeat(201)), undefined, '201 chars is rejected')

console.log('pdf source id: normalizePdfSourceId trim, length cap, control-char and non-string rejection verified.')