// Headless validation of choosePdfPages in src/editor/formats/pdf-page-picker.ts:
// the page dialog is only built in a browser, so every headless call falls
// back to the first page (choice 0).
import assert from 'node:assert/strict'
import { choosePdfPages } from '../src/editor/formats/pdf-page-picker'

assert.strictEqual(await choosePdfPages('a.pdf', 1), 0, 'a single page imports the first')
assert.strictEqual(await choosePdfPages('a.pdf', 0), 0, 'an empty document imports nothing extra')
assert.strictEqual(await choosePdfPages('a.pdf', 12), 0, 'headless multi-page import falls back to the first page')

console.log('pdf-page-picker: choosePdfPages headless guards fall back to the first page for single, empty and multi-page documents.')