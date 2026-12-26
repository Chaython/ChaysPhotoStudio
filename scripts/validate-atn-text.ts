// Headless validation of the pure Photoshop Action (ATN) text/value helpers in
// src/editor/formats/atn-descriptor.ts: textToLatin1/latin1ToText (Latin-1 byte
// round-trip), atnUnicodeText (unit array -> string, trailing-NUL trim, surrogate
// pairs), atnNumber and atnText (typed-value accessors). The module is
// self-contained, so it is safe to import headlessly.
import assert from 'node:assert/strict'
import {
  textToLatin1, latin1ToText, atnUnicodeText, atnNumber, atnText,
} from '../src/editor/formats/atn-descriptor'

// textToLatin1 / latin1ToText: every Latin-1 byte survives the round trip.
assert.deepStrictEqual([...textToLatin1('Hi')], [72, 105], 'textToLatin1 emits code units masked to a byte')
assert.strictEqual(latin1ToText(new Uint8Array([72, 105])), 'Hi', 'latin1ToText rebuilds the text')
assert.strictEqual(latin1ToText(textToLatin1('Café')), 'Café', 'a Latin-1 string round-trips')
assert.strictEqual(latin1ToText(textToLatin1('')), '', 'an empty string round-trips to empty')

// atnUnicodeText: trailing NUL units are trimmed; a surrogate pair combines.
assert.strictEqual(atnUnicodeText(undefined), '', 'a missing Unicode string is empty')
assert.strictEqual(atnUnicodeText({ units: [72, 101, 108, 108, 111, 0, 0] }), 'Hello', 'trailing NUL units are trimmed')
assert.strictEqual(atnUnicodeText({ units: [0xd83d, 0xde00] }), '\u{1F600}', 'a surrogate pair combines into one character')

// atnNumber: numeric types pass through, booleans become 0/1, others are undefined.
assert.strictEqual(atnNumber(undefined), undefined, 'a missing value has no number')
assert.strictEqual(atnNumber({ type: 'double', value: 3.5 } as any), 3.5, 'a double passes through')
assert.strictEqual(atnNumber({ type: 'integer', value: 7 } as any), 7, 'an integer passes through')
assert.strictEqual(atnNumber({ type: 'boolean', value: true } as any), 1, 'true becomes 1')
assert.strictEqual(atnNumber({ type: 'boolean', value: false } as any), 0, 'false becomes 0')
assert.strictEqual(atnNumber({ type: 'text', value: { units: [65] } } as any), undefined, 'text has no number')

// atnText: text/enum/double carry text; integer does not.
assert.strictEqual(atnText(undefined), undefined, 'a missing value has no text')
assert.strictEqual(atnText({ type: 'double', value: 2.5 } as any), '2.5', 'a double stringifies')
assert.strictEqual(atnText({ type: 'text', value: { units: [65, 66] } } as any), 'AB', 'a text value decodes')
assert.strictEqual(atnText({ type: 'integer', value: 5 } as any), undefined, 'an integer carries no text')

console.log('ATN text: latin1 round-trip, atnUnicodeText trim/surrogates, atnNumber and atnText accessors verified.')
