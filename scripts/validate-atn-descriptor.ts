// Headless validation of the pure Photoshop Action descriptor builders in
// src/editor/formats/atn-descriptor.ts: atnIdIs (id byte compare), atnUnicode
// (text -> UTF-16 code units), atnDescriptor (class + name + items), and
// atnGetAll (every item value for a key). Complements validate-atn-text.ts.
import assert from 'node:assert/strict'
import {
  atnId, atnIdIs, atnUnicode, atnUnicodeText, atnDescriptor, atnGetAll,
} from '../src/editor/formats/atn-descriptor'

// atnIdIs: a missing id is false; the text must match exactly.
assert.strictEqual(atnIdIs(undefined, 'x'), false, 'a missing id never matches')
assert.strictEqual(atnIdIs(atnId('abc'), 'abc'), true, 'a matching id matches')
assert.strictEqual(atnIdIs(atnId('abc'), 'xyz'), false, 'a differing id does not match')

// atnUnicode: text becomes UTF-16 code units; surrogate pairs stay paired.
assert.deepStrictEqual(atnUnicode('Hi').units, [72, 105], 'ASCII becomes its code units')
assert.deepStrictEqual(atnUnicode('').units, [], 'empty text has no units')
assert.deepStrictEqual(atnUnicode('\u{1F600}').units, [0xd83d, 0xde00], 'an emoji stays a surrogate pair')
assert.strictEqual(atnUnicodeText(atnUnicode('Hello')), 'Hello', 'atnUnicode round-trips through atnUnicodeText')

// atnDescriptor: the class id and name are stored; items start empty.
{
  const d = atnDescriptor('Adjm', 'Name')
  assert.strictEqual(d.classId.text, 'Adjm', 'the class id is kept')
  assert.deepStrictEqual(d.items, [], 'a fresh descriptor has no items')
  assert.strictEqual(atnUnicodeText(d.name), 'Name', 'the display name round-trips')
  assert.strictEqual(atnUnicodeText(atnDescriptor('Cstm').name), '', 'the name defaults to empty')
}

// atnGetAll: collects every item value for a key; a missing key yields [].
{
  const d = atnDescriptor('Cstm')
  d.items.push({ key: atnId('brightness'), value: { type: 'integer', value: 5 } })
  d.items.push({ key: atnId('contrast'), value: { type: 'integer', value: 2 } })
  d.items.push({ key: atnId('brightness'), value: { type: 'integer', value: 9 } })
  const bright = atnGetAll(d, 'brightness')
  assert.strictEqual(bright.length, 2, 'two brightness items are collected')
  assert.strictEqual((bright[0] as any).value, 5, 'the first brightness value is kept in order')
  assert.strictEqual(atnGetAll(d, 'contrast').length, 1, 'the single contrast item is collected')
  assert.deepStrictEqual(atnGetAll(d, 'missing'), [], 'a missing key yields no items')
  assert.deepStrictEqual(atnGetAll(undefined, 'x'), [], 'a missing descriptor yields no items')
}

console.log('ATN descriptor: atnIdIs, atnUnicode, atnDescriptor, and atnGetAll verified.')
