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

{
  // WebP with an embedded ICC profile: the profile name lives only in the
  // 'desc' tag (no chunk name like PNG iCCP), so parseIcc must extract it.
  const ascii = (s: string) => Array.from(s, c => c.charCodeAt(0))
  const name = 'Test Profile'
  const descBody = [...ascii('desc'), (name.length >>> 24) & 255, (name.length >>> 16) & 255, (name.length >>> 8) & 255, name.length & 255, ...ascii(name), 0]
  const off = 144
  const prof = new Uint8Array(off + descBody.length)
  prof.set(ascii('acsp'), 36)
  const dv = new DataView(prof.buffer)
  dv.setUint32(128, 1, false)
  prof.set(ascii('desc'), 132)
  dv.setUint32(136, off, false)
  dv.setUint32(140, descBody.length, false)
  prof.set(descBody, off)
  const webp = new Uint8Array(20 + prof.length)
  webp.set(ascii('RIFF'), 0)
  new DataView(webp.buffer).setUint32(4, webp.length - 8, true)
  webp.set(ascii('WEBP'), 8)
  webp.set(ascii('ICCP'), 12)
  new DataView(webp.buffer).setUint32(16, prof.length, true)
  webp.set(prof, 20)
  const meta = await readImageMetadata(new File([webp], 'test.webp'))
  assert.strictEqual(meta.format, 'WebP', 'the WebP container is detected')
  const nameField = meta.fields.find(f => f.group === 'ICC Profile' && f.tag === 'name')
  assert.ok(nameField && nameField.value === name, 'the embedded profile desc name is extracted')
  assert.ok(meta.fields.some(f => f.group === 'ICC Tags' && f.tag === 'desc'), 'the desc tag is listed')
}

console.log('image-metadata: readImageMetadata reports file fields, detects containers headlessly, extracts embedded ICC profile names headlessly and skips XMP fields headlessly.')
