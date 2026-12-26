// Headless validation of chooseImagePages in src/editor/formats/page-select.ts:
// the native page dialog is only built in a browser, so every headless call
// short-circuits to 'all' (single page, or no document / no HTMLDialogElement).
import assert from 'node:assert/strict'
import { chooseImagePages, type PageSelection } from '../src/editor/formats/page-select'

// A single page never opens the dialog.
assert.strictEqual(await chooseImagePages('a.tif', [{}, {}].slice(0, 1)), 'all', 'a single page imports all')

// Multiple pages headlessly: no document, so the dialog is skipped and 'all' wins.
const many = Array.from({ length: 5 }, (_, i) => ({ name: 'p' + i }))
assert.strictEqual(await chooseImagePages('a.tif', many), 'all', 'headless multi-page import is all')

// An empty page list is also 'all', and the result is always a PageSelection.
const empty: PageSelection = await chooseImagePages('a.tif', [])
assert.strictEqual(empty, 'all', 'an empty page list is all')

console.log('page-select: chooseImagePages headless guards resolve to all for single/multi/empty page lists.')