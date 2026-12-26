// Headless validation of readImageMetadata in src/editor/formats/metadata.ts:
// the File fields and container detection work headlessly; the sidecar XMP
// parse needs a DOMParser, so headlessly it records the raw packet and a
// malformed-metadata warning instead of fields.
import assert from 'node:assert/strict'
import { readImageMetadata } from '../src/editor/formats/metadata'

{
  const file = new File(['<x:xmpmeta><rdf:Description dc:Creator="Chay"/></x:xmpmeta>'], 'photo.xmp', { type: 'application/rdf+xml' })
  const meta = await readImageMetadata(file)
  assert.strictEqual(meta.fileName, 'photo.xmp', 'the file name is reported')
  assert.strictEqual(meta.format, 'XMP', 'the container is detected from the extension')
  assert.ok(meta.fields.some(f => f.group === 'File' && f.tag === 'Name' && f.value === 'photo.xmp'), 'the file name field is added')
  assert.ok(meta.fields.some(f => f.group === 'File' && f.tag === 'Extension' && f.value === 'xmp'), 'the extension field is added')
  assert.ok(meta.rawXmp && meta.rawXmp.includes('x:xmpmeta'), 'the raw XMP packet is kept')
  assert.ok(!meta.fields.some(f => f.tag === 'dc:Creator'), 'headlessly no XMP fields are parsed')
}

{
  // A plain text file: no container magic, extension from the name.
  const file = new File(['hello'], 'notes.txt')
  const meta = await readImageMetadata(file)
  assert.strictEqual(meta.format, 'TXT', 'the extension names the container')
  assert.ok(meta.fields.some(f => f.tag === 'Size' && /bytes/.test(f.value)), 'the size field is reported')
}

console.log('image-metadata: readImageMetadata reports file fields, detects containers headlessly and skips XMP fields headlessly.')