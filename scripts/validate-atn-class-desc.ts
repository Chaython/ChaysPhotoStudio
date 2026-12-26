// Headless validation of the class/descriptor binary round-trips in
// src/editor/formats/atn-descriptor.ts: writeAtnClass/readAtnClass and
// writeAtnDescriptor/readAtnDescriptor over a Uint8Array buffer. Pure byte math.
import assert from 'node:assert/strict'
import {
  AtnReader, AtnWriter, readAtnClass, writeAtnClass, readAtnDescriptor, writeAtnDescriptor,
} from '../src/editor/formats/atn-descriptor'
import { atnDescriptor, atnId, atnUnicode, atnUnicodeText } from '../src/editor/formats/atn-descriptor'

// Class reference round-trip: a Unicode name plus an id.
{
  const w = new AtnWriter()
  writeAtnClass(w, { name: { units: [65, 66] }, id: { text: 'setB', code: true } })
  const back = readAtnClass(new AtnReader(w.finish()))
  assert.deepStrictEqual(back.name.units, [65, 66], 'the class name units round-trip')
  assert.strictEqual(back.id.text, 'setB', 'the class id text round-trips')
  assert.strictEqual(back.id.code, true, 'the class id stays a code')
}

// Descriptor round-trip: name, class id, and items with simple value types.
{
  const d = atnDescriptor('Cstm', 'Test')
  d.items.push({ key: atnId('brightness'), value: { type: 'integer', value: 5 } })
  d.items.push({ key: atnId('label'), value: { type: 'text', value: atnUnicode('Hi') } })
  const w = new AtnWriter()
  writeAtnDescriptor(w, d)
  const back = readAtnDescriptor(new AtnReader(w.finish()))
  assert.strictEqual(back.classId.text, 'Cstm', 'the descriptor class id round-trips')
  assert.strictEqual(atnUnicodeText(back.name), 'Test', 'the descriptor name round-trips')
  assert.strictEqual(back.items.length, 2, 'the item count round-trips')
  assert.strictEqual(back.items[0].key.text, 'brightness', 'the first key round-trips')
  const v0 = back.items[0].value as any
  assert.strictEqual(v0.type, 'integer', 'the integer value keeps its type')
  assert.strictEqual(v0.value, 5, 'the integer value survives')
  const v1 = back.items[1].value as any
  assert.strictEqual(v1.type, 'text', 'the text value keeps its type')
  assert.deepStrictEqual(v1.value.units, [72, 105], 'the text units survive')
}

console.log('ATN class/descriptor: writeAtnClass/readAtnClass and writeAtnDescriptor/readAtnDescriptor round-trips verified.')
