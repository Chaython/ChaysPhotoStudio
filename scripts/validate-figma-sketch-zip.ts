// Headless validation of the dependency-free ZIP reader in
// src/editor/formats/archive.ts and the missing-entry rejections of the Figma
// and Sketch parsers: a hand-built stored (uncompressed) ZIP fixture exercises
// the reader end to end without any compression library.
import assert from 'node:assert/strict'
import { readZipEntries } from '../src/editor/formats/archive'
import { parseFigma } from '../src/editor/formats/figma'
import { parseSketch } from '../src/editor/formats/sketch'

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

// The fixture round-trips through the reader: name, size and bytes match.
{
  const data = new TextEncoder().encode('hello zip')
  const entries = await readZipEntries(storedZip([{ name: 'note.txt', data }]))
  assert.strictEqual(entries.size, 1, 'one entry round-trips')
  const entry = entries.get('note.txt')!
  assert.strictEqual(entry.compression, 0, 'stored entries are uncompressed')
  assert.deepStrictEqual(Array.from(entry.data), Array.from(data), 'entry bytes match')
}

// Truncated and EOCD-less archives are rejected before any entry is read.
await assert.rejects(readZipEntries(new Uint8Array(10)), /Truncated ZIP archive/)
await assert.rejects(readZipEntries(new Uint8Array(30)), /end-of-central-directory not found/)

// The Figma and Sketch parsers reject archives missing their required entries.
const stray = storedZip([{ name: 'readme.txt', data: new TextEncoder().encode('x') }])
await assert.rejects(parseFigma(stray), /no canvas\.fig/)
await assert.rejects(parseSketch(stray), /document\.json is missing/)
// Garbage bytes never reach the entry stage.
await assert.rejects(parseSketch(new Uint8Array(10)), /Truncated ZIP archive/)
await assert.rejects(parseFigma(new Uint8Array([1, 2, 3])), Error)

console.log('figma-sketch-zip: stored-ZIP fixture round-trip, truncated/EOCD rejections and parser missing-entry rejections verified.')