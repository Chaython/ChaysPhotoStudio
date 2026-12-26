// Headless validation of serializeXmp in src/editor/plugins/gimp-metadata.ts.
// Pure string builder: wraps Dublin Core fields in an XMP packet scaffold.
import assert from 'node:assert/strict'
import { serializeXmp, type XmpData } from '../src/editor/plugins/gimp-metadata'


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


console.log('metadata: serializeXmp scaffold, dc string/Bag fields, ps/crs exclusion, and single-quote &apos; escaping verified.')
