// Headless validation of the OpenRaster parser rejections in
// src/editor/formats/openraster.ts: the mimetype/stack rejections run on a
// hand-built stored ZIP fixture and buildOpenRaster's dimension/layer guard
// fires before any canvas work.
import assert from 'node:assert/strict'
import { parseOpenRaster, buildOpenRaster } from '../src/editor/formats/openraster'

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
// A foreign mimetype is rejected before the stack is read.
await assert.rejects(parseOpenRaster(storedZip([{ name: 'mimetype', data: enc.encode('image/png') }])), /Not an OpenRaster archive \(invalid mimetype\)/)
// The OpenRaster mimetype without a stack is rejected next.
await assert.rejects(parseOpenRaster(storedZip([{ name: 'mimetype', data: enc.encode('image/openraster') }])), /OpenRaster stack\.xml is missing/)
// buildOpenRaster validates dimensions and the layer count before encoding.
await assert.rejects(buildOpenRaster(0, 10, [], null as never), /Invalid OpenRaster canvas dimensions or layer count/)
await assert.rejects(buildOpenRaster(10, 10, Array(10001).fill({}), null as never), /Invalid OpenRaster canvas dimensions or layer count/)

console.log('openraster-zip: mimetype/stack rejections and the build dimension/layer guard verified.')