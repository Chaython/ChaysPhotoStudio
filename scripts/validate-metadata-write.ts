// Headless validation of hasWritableMetadata in src/editor/formats/metadata-write.ts.
// Pure: true when any editable ImageMetadata field is meaningfully set (trimmed
// non-empty string, a finite rating, or a non-empty list). Type-only import.
import assert from 'node:assert/strict'
import { hasWritableMetadata } from '../src/editor/formats/metadata-write'

// No metadata, or an empty editable block, is not writable.
assert.strictEqual(hasWritableMetadata(undefined), false, 'undefined is not writable')
assert.strictEqual(hasWritableMetadata({ editable: {} } as never), false, 'empty editable is not writable')

// A trimmed-non-empty title makes it writable; whitespace-only does not.
assert.strictEqual(hasWritableMetadata({ editable: { title: 'Hi' } } as never), true, 'title is writable')
assert.strictEqual(hasWritableMetadata({ editable: { title: '   ' } } as never), false, 'whitespace title is not')

// A finite rating and a non-empty keyword list also qualify.
assert.strictEqual(hasWritableMetadata({ editable: { rating: 5 } } as never), true, 'finite rating is writable')
assert.strictEqual(hasWritableMetadata({ editable: { keywords: ['a'] } } as never), true, 'keywords are writable')

console.log('metadata-write: hasWritableMetadata editable-field detection verified.')