// Headless validation of hasWritableMetadata in src/editor/formats/metadata-write.ts.
// Pure: true when any editable ImageMetadata field is meaningfully set (trimmed
// non-empty string, a finite rating, or a non-empty list). Type-only import.
import assert from 'node:assert/strict'
import { hasWritableMetadata, buildWritableXmp, buildWritableIptc, buildPhotoshopMetadataResources, buildExportExif, embedRasterMetadata } from '../src/editor/formats/metadata-write'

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

// buildExportExif emits an Exif-prefixed little-endian TIFF block; parse it back.
{
  const meta = { editable: { description: 'A scene', author: 'Chay', copyright: '(c) 2026' } } as never
  const exif = buildExportExif(meta, 300)
  assert.deepStrictEqual([...exif.slice(0, 6)], [0x45, 0x78, 0x69, 0x66, 0, 0], 'Exif header prefix')
  const tiff = exif.slice(6)
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  assert.strictEqual(String.fromCharCode(tiff[0], tiff[1]), 'II', 'little-endian TIFF')
  assert.strictEqual(view.getUint16(2, true), 42, 'TIFF magic 42')
  const ifd = view.getUint32(4, true)
  assert.strictEqual(ifd, 8, 'IFD starts right after the header')
  const count = view.getUint16(ifd, true)
  assert.strictEqual(count, 7, 'seven IFD entries')
  const entries: { tag: number; type: number; count: number; p: number }[] = []
  for (let i = 0; i < count; i++) {
    const p = ifd + 2 + i * 12
    entries.push({ tag: view.getUint16(p, true), type: view.getUint16(p + 2, true), count: view.getUint32(p + 4, true), p })
  }
  assert.deepStrictEqual(entries.map(e => e.tag), [0x010e, 0x011a, 0x011b, 0x0128, 0x0131, 0x013b, 0x8298], 'tags sorted ascending')
  const xr = entries.find(e => e.tag === 0x011a)!
  const xrOff = view.getUint32(xr.p + 8, true)
  assert.strictEqual(view.getUint32(xrOff, true), 300000, 'XResolution numerator = ppi * 1000')
  assert.strictEqual(view.getUint32(xrOff + 4, true), 1000, 'rational denominator 1000')
  assert.ok(xrOff >= ifd + 2 + count * 12 + 4, 'rational data lives after the IFD')
  assert.strictEqual(view.getUint32(view.getUint32(entries.find(e => e.tag === 0x011b)!.p + 8, true), true), 300000, 'YResolution matches XResolution')
  const ru = entries.find(e => e.tag === 0x0128)!
  assert.strictEqual(view.getUint16(ru.p + 8, true), 2, 'resolution unit is inches')
  const ascii = (tag: number) => {
    const e = entries.find(x => x.tag === tag)!
    const off = e.count > 4 ? view.getUint32(e.p + 8, true) : e.p + 8
    return Buffer.from(tiff.slice(off, off + e.count)).toString('utf8')
  }
  assert.strictEqual(ascii(0x0131), "Chay's Photo Studio\u0000", 'software tag')
  assert.strictEqual(ascii(0x010e), 'A scene\u0000', 'description tag')
  assert.strictEqual(ascii(0x013b), 'Chay\u0000', 'author tag')
  assert.strictEqual(ascii(0x8298), '(c) 2026\u0000', 'copyright tag')
}

// Undefined metadata keeps only the software/resolution entries; ppi 0 clamps to 72.
{
  const exif = buildExportExif(undefined, 0)
  const tiff = exif.slice(6)
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const count = view.getUint16(8, true)
  assert.strictEqual(count, 4, 'software + two resolutions + unit only')
  const p = 10
  assert.strictEqual(view.getUint16(p, true), 0x011a, 'first entry is XResolution')
  assert.strictEqual(view.getUint32(view.getUint32(p + 8, true), true), 72000, 'ppi 0 clamps to 72')
}

// embedRasterMetadata jpeg: SOI + APP1/APP13 segments + EOI; non-JPEG passes through.
{
  const walk = (bytes: Uint8Array): number[] => {
    const markers: number[] = []
    let i = 2
    while (i + 4 <= bytes.length && bytes[i] === 0xff) {
      const marker = bytes[i + 1]
      const len = (bytes[i + 2] << 8) | bytes[i + 3]
      markers.push(marker)
      i += 2 + len
    }
    return markers
  }
  const rich = new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
  const out = await embedRasterMetadata(rich, 'jpeg', { editable: { title: 'T', description: 'D' } } as never, { resolutionPpi: 72, width: 1, height: 1 })
  const bytes = new Uint8Array(await out.arrayBuffer())
  assert.strictEqual(bytes[0], 0xff, 'SOI kept')
  assert.strictEqual(bytes[1], 0xd8, 'SOI kept')
  const markers = walk(bytes)
  assert.strictEqual(markers.filter(m => m === 0xe1).length, 2, 'EXIF and XMP APP1 segments')
  assert.ok(markers.includes(0xed), 'an IPTC APP13 segment is added')
  const bare = await embedRasterMetadata(rich, 'jpeg', undefined, { resolutionPpi: 72, width: 1, height: 1 })
  const bareMarkers = walk(new Uint8Array(await bare.arrayBuffer()))
  assert.strictEqual(bareMarkers.filter(m => m === 0xe1).length, 1, 'only the EXIF APP1 without metadata')
  const notJpeg = new Blob([Uint8Array.from([0x00, 0x01, 0x02, 0x03])], { type: 'image/png' })
  assert.strictEqual(await embedRasterMetadata(notJpeg, 'jpeg', undefined, { resolutionPpi: 72, width: 1, height: 1 }), notJpeg, 'a non-JPEG blob passes through unchanged')
}

// embedRasterMetadata png/webp: pHYs/iTXt (PNG) and VP8X/EXIF/XMP (WebP) chunks.
{
  const enc = new TextEncoder()
  const cat = (...parts: Uint8Array[]): Uint8Array => {
    const size = parts.reduce((n, p) => n + p.length, 0)
    const out = new Uint8Array(size)
    let o = 0
    for (const p of parts) { out.set(p, o); o += p.length }
    return out
  }
  const pngChunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length, false)
    out.set(enc.encode(type), 4)
    out.set(data, 8)
    return out
  }
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const iend = pngChunk('IEND', new Uint8Array(0))
  const pngOf = (...chunks: Uint8Array[]) => new Blob([cat(sig, ...chunks) as unknown as BlobPart])
  const pngTypes = (bytes: Uint8Array): string[] => {
    const types: string[] = []
    let p = 8
    while (p + 12 <= bytes.length) {
      const len = new DataView(bytes.buffer, bytes.byteOffset + p, 4).getUint32(0, false)
      types.push(String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]))
      p += 12 + len
    }
    return types
  }
  const pngOut = await embedRasterMetadata(pngOf(iend), 'png', undefined, { resolutionPpi: 72, width: 1, height: 1 })
  const pngBytes = new Uint8Array(await pngOut.arrayBuffer())
  assert.deepStrictEqual(pngTypes(pngBytes), ['pHYs', 'IEND'], 'pHYs inserted before IEND without metadata')
  const physStart = 8 + 8
  assert.strictEqual(new DataView(pngBytes.buffer, pngBytes.byteOffset + physStart, 4).getUint32(0, false), 2835, 'pHYs x ppm = round(72 * 39.37)')
  assert.strictEqual(pngBytes[physStart + 8], 1, 'pHYs unit is meters')
  const richPng = await embedRasterMetadata(pngOf(iend), 'png', { editable: { title: 'T' } } as never, { resolutionPpi: 72, width: 1, height: 1 })
  assert.deepStrictEqual(pngTypes(new Uint8Array(await richPng.arrayBuffer())), ['pHYs', 'iTXt', 'IEND'], 'iTXt added with XMP metadata')
  const notPng = new Blob([Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9])])
  assert.strictEqual(await embedRasterMetadata(notPng, 'png', undefined, { resolutionPpi: 72, width: 1, height: 1 }), notPng, 'a non-PNG blob passes through')

  const webpIn = new Blob([cat(enc.encode('RIFF'), new Uint8Array(4), enc.encode('WEBP')) as unknown as BlobPart])
  const webpTypes = (bytes: Uint8Array): { type: string; flags: number }[] => {
    const out: { type: string; flags: number }[] = []
    let p = 12
    while (p + 8 <= bytes.length) {
      const type = String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3])
      const size = new DataView(bytes.buffer, bytes.byteOffset + p + 4, 4).getUint32(0, true)
      out.push({ type, flags: type === 'VP8X' ? bytes[p + 8] : -1 })
      p += 8 + size + (size & 1)
    }
    return out
  }
  const webpOut = await embedRasterMetadata(webpIn, 'webp', undefined, { resolutionPpi: 72, width: 10, height: 20 })
  const webpChunks = webpTypes(new Uint8Array(await webpOut.arrayBuffer()))
  assert.deepStrictEqual(webpChunks.map(c => c.type), ['VP8X', 'EXIF'], 'VP8X + EXIF chunks rebuilt')
  assert.strictEqual(webpChunks[0].flags & 0x08, 0x08, 'VP8X animation-less flag set')
  const richWebp = await embedRasterMetadata(webpIn, 'webp', { editable: { title: 'T' } } as never, { resolutionPpi: 72, width: 10, height: 20, hasAlpha: true })
  const richChunks = webpTypes(new Uint8Array(await richWebp.arrayBuffer()))
  assert.deepStrictEqual(richChunks.map(c => c.type), ['VP8X', 'EXIF', 'XMP '], 'XMP chunk added with metadata')
  assert.strictEqual(richChunks[0].flags & 0x10, 0x10, 'alpha flag set from hasAlpha')
  const notWebp = new Blob([Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])])
  assert.strictEqual(await embedRasterMetadata(notWebp, 'webp', undefined, { resolutionPpi: 72, width: 1, height: 1 }), notWebp, 'a non-WebP blob passes through')
}

console.log('metadata-write: hasWritableMetadata detection, buildWritableXmp/Iptc, buildPhotoshopMetadataResources bundling, buildExportExif TIFF encoding, and embedRasterMetadata JPEG/PNG/WebP segments verified.')


