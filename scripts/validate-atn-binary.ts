// Headless validation of the big-endian .atn byte layer in
// src/editor/formats/atn-descriptor.ts: AtnReader primitives (u32/u16/i32/f64,
// truncation throws) and the writeAtn*/readAtn* round-trips for Unicode strings
// and ids. Pure byte math over Uint8Array buffers.
import assert from 'node:assert/strict'
import {
  AtnReader, AtnWriter, readAtnUnicode, writeAtnUnicode, readAtnId, writeAtnId,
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

console.log('ATN binary: AtnReader primitives/truncation and Unicode/id write-read round-trips verified.')
