// Headless validation of the Photoshop Action JSON round-trip in
// src/editor/formats/atn-actions.ts: descriptorToJson (descriptor -> JSON-safe
// form) and descriptorFromJson (rebuild, or null when malformed). The module's
// imports are pure constants/types, so it is safe to import headlessly.
import assert from 'node:assert/strict'
import { descriptorToJson, descriptorFromJson } from '../src/editor/formats/atn-actions'
import { atnDescriptor, atnId, atnUnicode, atnUnicodeText, atnGet } from '../src/editor/formats/atn-descriptor'

// A descriptor with simple value types that round-trip cleanly.
function sample(): any {
  const d = atnDescriptor('Cstm', 'Test')
  d.items.push({ key: atnId('brightness'), value: { type: 'integer', value: 5 } })
  d.items.push({ key: atnId('scale'), value: { type: 'double', value: 1.5 } })
  d.items.push({ key: atnId('flag'), value: { type: 'boolean', value: true } })
  d.items.push({ key: atnId('label'), value: { type: 'text', value: atnUnicode('Hi') } })
  return d
}

// descriptorToJson produces a JSON-safe shape: name units array, classId copy,
// and one mapped entry per item.
{
  const json = descriptorToJson(sample())
  assert.ok(Array.isArray(json.name), 'the name becomes a units array')
  assert.strictEqual(json.classId.text, 'Cstm', 'the class id is copied')
  assert.strictEqual(json.items.length, 4, 'every item is mapped')
}

// descriptorFromJson rebuilds the descriptor faithfully.
{
  const back = descriptorFromJson(descriptorToJson(sample()))
  assert.ok(back, 'a well-formed JSON descriptor rebuilds')
  assert.strictEqual(back!.classId.text, 'Cstm', 'the class id survives')
  assert.strictEqual(atnUnicodeText(back!.name), 'Test', 'the display name survives')
  assert.strictEqual(back!.items.length, 4, 'the item count survives')
  const bright = atnGet(back!, 'brightness') as any
  assert.strictEqual(bright.type, 'integer', 'the brightness value keeps its type')
  assert.strictEqual(bright.value, 5, 'the brightness value survives')
  const label = atnGet(back!, 'label') as any
  assert.deepStrictEqual(label.value.units, [72, 105], 'the text value units survive')
}

// descriptorFromJson rejects malformed input.
assert.strictEqual(descriptorFromJson(null), null, 'null is malformed')
assert.strictEqual(descriptorFromJson({}), null, 'a missing name array is malformed')
assert.strictEqual(descriptorFromJson({ name: 'x', classId: { text: 'a', code: false }, items: [] }), null, 'a non-array name is malformed')
assert.strictEqual(descriptorFromJson({ name: [65], classId: null, items: [] }), null, 'a missing class id is malformed')

console.log('ATN JSON: descriptorToJson shape, descriptorFromJson round-trip, and malformed rejection verified.')
