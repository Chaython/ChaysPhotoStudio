// Headless validation of pure format helpers: scanAlpha in
// src/editor/formats/decoders.ts and the zip-entry readers in
// src/editor/formats/archive.ts (no imports — headless-safe).
import assert from 'node:assert/strict'
import { scanAlpha } from '../src/editor/formats/decoders'
import { textEntry, jsonEntry, findEntry, type ZipEntry } from '../src/editor/formats/archive'

// scanAlpha reports whether any pixel has alpha below 255.
assert.strictEqual(scanAlpha(new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255])), false, 'all opaque is false')
assert.strictEqual(scanAlpha(new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 128])), true, 'any translucent is true')
assert.strictEqual(scanAlpha(new Uint8ClampedArray(0)), false, 'empty is false')

// Zip-entry readers pull UTF-8 text / JSON out of a name-keyed map.
const enc = (s: string) => new TextEncoder().encode(s)
const entries = new Map<string, ZipEntry>([
  ['a.txt', { name: 'a.txt', data: enc('hello'), compression: 0, uncompressedSize: 5 }],
  ['a.json', { name: 'a.json', data: enc('{"x":1}'), compression: 0, uncompressedSize: 7 }],
])
assert.strictEqual(textEntry(entries, 'a.txt'), 'hello', 'textEntry decodes utf-8')
assert.strictEqual(textEntry(entries, 'missing'), null, 'textEntry miss is null')
assert.deepStrictEqual(jsonEntry(entries, 'a.json'), { x: 1 }, 'jsonEntry parses')
assert.strictEqual(jsonEntry(entries, 'missing'), null, 'jsonEntry miss is null')
assert.strictEqual(findEntry(entries, n => n.endsWith('.json'))?.name, 'a.json', 'findEntry matches')
assert.strictEqual(findEntry(entries, n => n.endsWith('.png')), null, 'findEntry miss is null')

console.log('formats helpers: scanAlpha translucency and the zip textEntry/jsonEntry/findEntry readers verified.')