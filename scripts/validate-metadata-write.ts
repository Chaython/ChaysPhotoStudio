// Headless validation of hasWritableMetadata in src/editor/formats/metadata-write.ts.
// Pure: true when any editable ImageMetadata field is meaningfully set (trimmed
// non-empty string, a finite rating, or a non-empty list). Type-only import.
import assert from 'node:assert/strict'
import { hasWritableMetadata, buildWritableXmp, buildWritableIptc, buildPhotoshopMetadataResources } from '../src/editor/formats/metadata-write'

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

// buildWritableIptc emits an IPTC binary block only when editable metadata is present.
assert.strictEqual(buildWritableIptc(undefined), undefined, 'no metadata yields no IPTC block')
assert.strictEqual(buildWritableIptc({ editable: {} } as never), undefined, 'empty editable yields no IPTC block')
{
  const iptc = buildWritableIptc({ editable: { title: 'T' } } as never)
  assert.ok(iptc instanceof Uint8Array && iptc.byteLength === 14, 'a title yields a 14-byte IPTC block')
  assert.strictEqual(iptc[0], 0x1c, 'the block starts with the IPTC record marker')
}

// buildPhotoshopMetadataResources bundles the IPTC + XMP blocks as Photoshop resources.
assert.strictEqual(buildPhotoshopMetadataResources(undefined).length, 0, 'no metadata yields no resources')
assert.strictEqual(buildPhotoshopMetadataResources({ editable: {} } as never).length, 0, 'empty editable yields no resources')
{
  const resources = buildPhotoshopMetadataResources({ editable: { title: 'T' } } as never)
  assert.strictEqual(resources.length, 2, 'a title yields an IPTC and an XMP resource')
  assert.ok(resources.every(r => r instanceof Uint8Array), 'every resource is a byte block')
}

console.log('metadata-write: hasWritableMetadata detection, buildWritableXmp/Iptc, and buildPhotoshopMetadataResources bundling verified.')


