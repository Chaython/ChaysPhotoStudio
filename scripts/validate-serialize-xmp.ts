// Headless validation of serializeXmp in src/editor/plugins/gimp-metadata.ts.
// Pure string builder: wraps Dublin Core fields in an XMP packet scaffold.
import assert from 'node:assert/strict'
import { serializeXmp, parseXmp, createMetadataBlob, DEFAULT_METADATA_OPTIONS, type XmpData } from '../src/editor/plugins/gimp-metadata'



// An empty record still emits the full xpacket/xmpmeta/rdf scaffold.
{
  const xml = serializeXmp({})
  assert.ok(xml.startsWith('<?xpacket begin='), 'starts with an xpacket begin')
  assert.ok(xml.includes('<rdf:RDF'), 'contains the RDF container')
  assert.ok(xml.endsWith('<?xpacket end="w"?>'), 'ends with the xpacket close')
  assert.ok(!xml.includes('<dc:'), 'no dc fields for an empty record')
}

// A string field becomes a single dc element; an array becomes an rdf:Bag.
{
  const xml = serializeXmp({ creator: 'me', subject: ['a', 'b'] } as unknown as XmpData)

  assert.ok(xml.includes('<dc:creator>me</dc:creator>'), 'string field -> dc element')
  assert.ok(xml.includes('<dc:subject>'), 'array field -> dc subject')
  assert.ok(xml.includes('<rdf:Bag>'), 'array field uses rdf:Bag')
  assert.ok(xml.includes('<rdf:li>a</rdf:li>') && xml.includes('<rdf:li>b</rdf:li>'), 'each array item becomes rdf:li')
}

// escapeXml only rewrites single quotes to &apos;; the other character
// replacements are identity (a latent source quirk). ps*/crs* keys are
// excluded from the dc output.
{
  const xml = serializeXmp({ description: "it's" } as unknown as XmpData)

  assert.ok(xml.includes('it&apos;s'), "single quote escapes to &apos;")
  const withPs = serializeXmp({ psXmp: 'x', creator: 'me' } as unknown as XmpData)

  assert.ok(!withPs.includes('psXmp'), 'ps-prefixed keys are excluded')
  assert.ok(withPs.includes('<dc:creator>me</dc:creator>'), 'non-ps string field is included')
}


// parseXmp is the regex-based inverse: extracts dc fields into arrays and
// photoshop: fields into ps-prefixed keys; a buffer without an x:xmpmeta
// block yields null.
{
  const enc = (s: string) => new TextEncoder().encode(s).buffer
  assert.strictEqual(parseXmp(enc('<foo>bar</foo>')), null, 'buffer without xmpmeta -> null')
  assert.deepStrictEqual(parseXmp(enc('<x:xmpmeta><dc:creator>me</dc:creator></x:xmpmeta>')), { creator: ['me'] }, 'dc field -> array')
  assert.deepStrictEqual(parseXmp(enc('<x:xmpmeta><dc:subject>a</dc:subject><dc:subject>b</dc:subject></x:xmpmeta>')), { subject: ['a', 'b'] }, 'repeated dc fields collect')
  assert.deepStrictEqual(parseXmp(enc('<x:xmpmeta><photoshop:ICCProfile>abc</photoshop:ICCProfile></x:xmpmeta>')), { psICCProfile: 'abc' }, 'photoshop field -> ps key')
  assert.deepStrictEqual(parseXmp(enc('<x:xmpmeta><dc:title>T</dc:title><photoshop:Notes>n</photoshop:Notes></x:xmpmeta>')), { title: ['T'], psNotes: 'n' }, 'dc and photoshop together')
}

// createMetadataBlob assembles the enabled metadata blocks into one Blob.
{
  const meta = { xmp: { title: ['T'] } as XmpData, iccProfile: new Uint8Array([1, 2, 3]).buffer }
  const blob = createMetadataBlob(meta)
  assert.ok(blob instanceof Blob, 'a Blob is returned')
  const text = await blob.text()
  assert.ok(text.includes('<dc:title>') && text.includes('<rdf:li>T</rdf:li>'), 'the XMP block is included')
  assert.strictEqual(blob.size, new Blob([serializeXmp({ title: ['T'] } as XmpData)]).size + 3, 'empty exif stub + xmp + icc bytes')
}

// Option toggles and empty metadata.
{
  const meta = { xmp: { title: ['T'] } as XmpData }
  const noXmp = createMetadataBlob(meta, { ...DEFAULT_METADATA_OPTIONS, includeXmp: false })
  assert.strictEqual(await noXmp.text(), '', 'includeXmp false drops the XMP block')
  assert.strictEqual(createMetadataBlob({}).size, 0, 'no metadata yields an empty blob')
}

console.log('metadata: serializeXmp scaffold/fields/escaping, parseXmp dc/photoshop extraction, and createMetadataBlob assembly verified.')

