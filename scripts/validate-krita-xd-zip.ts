// Headless validation of the Krita and Adobe XD archive rejections in
// src/editor/formats/krita.ts and src/editor/formats/xd.ts. The DOMParser
// path is browser-only, so only the pre-parse rejections run headlessly, on a
// hand-built stored ZIP fixture.
import assert from 'node:assert/strict'
import { parseKrita } from '../src/editor/formats/krita'
import { parseXd } from '../src/editor/formats/xd'

/** Build a minimal stored ZIP: local headers + data + central directory + EOCD. */
function storedZip(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const e of entries) {
    const nameBytes = enc.encode(e.name)
    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(8, 0, true)
    lv.setUint16(12, 0x21, true)
    lv.setUint32(18, e.data.length, true)
    lv.setUint32(22, e.data.length, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    parts.push(local, e.data)
    const ch = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(ch.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(14, 0x21, true)
    cv.setUint32(20, e.data.length, true)
    cv.setUint32(24, e.data.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    ch.set(nameBytes, 46)
    central.push(ch)
    offset += local.length + e.data.length
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  const all = [...parts, ...central, eocd]
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of all) { out.set(p, o); o += p.length }
  return out
}

const enc = new TextEncoder()
// Krita: a foreign mimetype is rejected before anything else is read.
await assert.rejects(parseKrita(storedZip([{ name: 'mimetype', data: enc.encode('application/zip') }])), /Not a Krita \.kra archive/)
// A Krita mimetype without the document is rejected next.
await assert.rejects(parseKrita(storedZip([{ name: 'mimetype', data: enc.encode('application/x-krita') }])), /Krita maindoc.xml is missing/)
// XD: a missing manifest is rejected before the artboard scan.
await assert.rejects(parseXd(storedZip([{ name: 'readme.txt', data: enc.encode('x') }])), /XD manifest is missing/)
// An empty manifest yields no artboards.
await assert.rejects(parseXd(storedZip([{ name: 'manifest', data: enc.encode('{}') }])), /XD document contains no artboards/)

console.log('krita-xd-zip: mimetype/document and manifest/artboard rejections verified on a stored-ZIP fixture.')