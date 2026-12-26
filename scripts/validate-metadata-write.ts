// Headless validation of hasWritableMetadata in src/editor/formats/metadata-write.ts.
// Pure: true when any editable ImageMetadata field is meaningfully set (trimmed
// non-empty string, a finite rating, or a non-empty list). Type-only import.
import assert from 'node:assert/strict'
import { hasWritableMetadata, buildWritableXmp } from '../src/editor/formats/metadata-write'

// No metadata, or an empty editable block, is not writable.
assert.strictEqual(hasWritableMetadata(undefined), false, 'undefined is not writable')
assert.strictEqual(hasWritableMetadata({ editable: {} } as never), false, 'empty editable is not writable')

// A trimmed-non-empty title makes it writable; whitespace-only does not.
assert.strictEqual(hasWritableMetadata({ editable: { title: 'Hi' } } as never), true, 'title is writable')
assert.strictEqual(hasWritableMetadata({ editable: { title: '   ' } } as never), false, 'whitespace title is not')

// A finite rating and a non-empty keyword list also qualify.
assert.strictEqual(hasWritableMetadata({ editable: { rating: 5 } } as never), true, 'finite rating is writable')
assert.strictEqual(hasWritableMetadata({ editable: { keywords: ['a'] } } as never), true, 'keywords are writable')

// buildWritableXmp emits an XMP packet only when editable metadata is present.
assert.strictEqual(buildWritableXmp(undefined), undefined, 'no metadata yields no packet')
assert.strictEqual(buildWritableXmp({ editable: {} } as never), undefined, 'empty editable yields no packet')
{
  const xmp = buildWritableXmp({ editable: { title: 'My Title' } } as never)
  assert.ok(xmp && xmp.includes('dc:title') && xmp.includes('My Title'), 'a title becomes a dc:title alt')
}
{
  const xmp = buildWritableXmp({ editable: { title: 'T', description: 'D', author: 'A', keywords: ['k1', 'k2'] } } as never)
  assert.ok(xmp && xmp.includes('dc:creator') && xmp.includes('dc:subject') && xmp.includes('k1') && xmp.includes('k2'), 'author and keywords become creator/subject')
}

console.log('metadata-write: hasWritableMetadata editable-field detection and buildWritableXmp packet emission verified.')
