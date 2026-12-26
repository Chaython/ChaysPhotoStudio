// Headless validation of the big-endian .atn byte layer in
// src/editor/formats/atn-descriptor.ts: AtnReader primitives (u32/u16/i32/f64,
// truncation throws) and the writeAtn*/readAtn* round-trips for Unicode strings
// and ids. Pure byte math over Uint8Array buffers.
import assert from 'node:assert/strict'
import {
  AtnReader, AtnWriter, readAtnUnicode, writeAtnUnicode, readAtnId, writeAtnId,
  writeAtnReference, readAtnReference, readAtnBlob, atnUnicode, type AtnReference,
} from '../src/editor/formats/atn-descriptor'

// AtnReader primitives read big-endian; a truncated buffer throws.
{
  const r = new AtnReader(Uint8Array.from([0x00, 0x00, 0x01, 0x00]))
  assert.strictEqual(r.u32(), 256, 'u32 reads big-endian')
  const r2 = new AtnReader(Uint8Array.from([0x01, 0x02]))
  assert.strictEqual(r2.u16(), 258, 'u16 reads big-endian')
  const r3 = new AtnReader(Uint8Array.from([0xff, 0xff, 0xff, 0xff]))
  assert.strictEqual(r3.i32(), -1, 'i32 reads two-complement')
  assert.throws(() => new AtnReader(Uint8Array.from([0x00])).u32(), /truncated/, 'a short buffer throws')
}

// f64 round-trips through the writer and reader.
{
  const w = new AtnWriter()
  w.f64(1.5)
  assert.strictEqual(new AtnReader(w.finish()).f64(), 1.5, 'f64 round-trips')
}

// Unicode string round-trip (length-prefixed u16 units).
{
  const w = new AtnWriter()
  writeAtnUnicode(w, { units: [72, 101, 108, 108, 111] })
  const back = readAtnUnicode(new AtnReader(w.finish()))
  assert.deepStrictEqual(back.units, [72, 101, 108, 108, 111], 'a Unicode string round-trips')
  const w2 = new AtnWriter()
  writeAtnUnicode(w2, { units: [] })
  assert.deepStrictEqual(readAtnUnicode(new AtnReader(w2.finish())).units, [], 'an empty string round-trips')
}

// Id round-trip: a 4-byte code id and a length-prefixed text id.
{
  const w = new AtnWriter()
  writeAtnId(w, { text: 'setB', code: true })
  const code = readAtnId(new AtnReader(w.finish()))
  assert.strictEqual(code.text, 'setB', 'a code id keeps its text')
  assert.strictEqual(code.code, true, 'a code id stays a code')
  const w2 = new AtnWriter()
  writeAtnId(w2, { text: 'brightness', code: false })
  const text = readAtnId(new AtnReader(w2.finish()))
  assert.strictEqual(text.text, 'brightness', 'a text id keeps its text')
  assert.strictEqual(text.code, false, 'a text id stays text')
}

// writeAtnReference/readAtnReference round-trip every reference variant.
{
  const cls = { name: atnUnicode('Doc'), id: { text: 'Dcmn', code: true } }
  const refs: AtnReference[] = [
    { type: 'property', cls, key: { text: 'Mdmn', code: true } },
    { type: 'class', cls },
    { type: 'enumerated', cls, typeId: { text: 'Tmnl', code: true }, value: { text: 'Nnnn', code: true } },
    { type: 'offset', cls, offset: -7 },
    { type: 'identifier', cls, id: 42 },
    { type: 'index', cls, index: 3 },
    { type: 'name', cls, name: atnUnicode('Layer 1') },
  ]
  for (const ref of refs) {
    const w = new AtnWriter()
    writeAtnReference(w, ref)
    const back = readAtnReference(new AtnReader(w.finish()))
    assert.deepStrictEqual(back, ref, ref.type + ' reference round-trips')
  }
  // An unsupported four-char type throws.
  assert.throws(() => readAtnReference(new AtnReader(Uint8Array.from([88, 88, 88, 88]))), /unsupported \.atn reference type/, 'an unknown reference type throws')
}

// readAtnBlob reads a length-prefixed byte run and rejects over-length blobs.
{
  const buf = new Uint8Array(4 + 3)
  new DataView(buf.buffer).setUint32(0, 3)
  buf.set([1, 2, 3], 4)
  assert.deepStrictEqual([...readAtnBlob(new AtnReader(buf), 'blob')], [1, 2, 3], 'a blob round-trips')
  const over = new Uint8Array(4 + 3)
  new DataView(over.buffer).setUint32(0, 10)
  over.set([1, 2, 3], 4)
  assert.throws(() => readAtnBlob(new AtnReader(over), 'blob'), /longer than the file/, 'an over-length blob throws')
}

console.log('ATN binary: AtnReader primitives/truncation, Unicode/id round-trips, all seven reference variants and blob reads verified.')
