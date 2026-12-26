// Headless validation of the PDF font-mapping helpers in
// src/editor/formats/pdf-fonts.ts: pick the primary family, map it to a bundled
// font role (mono/serif/sans), and pick the bold/italic style.
import assert from 'node:assert/strict'
import { primaryFontFamily, pdfFontRoleFor, pdfFontStyleFor, pdfFontFileName, pdfFontUrl } from '../src/editor/formats/pdf-fonts'

// primaryFontFamily takes the first comma-separated family, unquotes and lowercases.
assert.strictEqual(primaryFontFamily('"Times New Roman", serif'), 'times new roman', 'first family, unquoted, lowercased')
assert.strictEqual(primaryFontFamily(''), '', 'an empty family stays empty')

// pdfFontRoleFor maps a family to a bundled role.
assert.strictEqual(pdfFontRoleFor('Courier New'), 'mono', 'monospace family')
assert.strictEqual(pdfFontRoleFor('Georgia'), 'serif', 'serif family')
assert.strictEqual(pdfFontRoleFor('Arial'), 'sans', 'sans family')
assert.strictEqual(pdfFontRoleFor(''), 'sans', 'empty family defaults to sans')

// pdfFontStyleFor picks the bold/italic style.
assert.strictEqual(pdfFontStyleFor(true, true), 'boldItalic', 'bold + italic')
assert.strictEqual(pdfFontStyleFor(true, false), 'bold', 'bold only')
assert.strictEqual(pdfFontStyleFor(false, true), 'italic', 'italic only')
assert.strictEqual(pdfFontStyleFor(false, false), 'regular', 'neither')

// Font-file lookup by role + style, and the base-URI resolution guard.
assert.strictEqual(pdfFontFileName('sans', 'regular'), 'LiberationSans-Regular.ttf', 'sans regular file')
assert.strictEqual(pdfFontFileName('mono', 'bold'), 'Cousine-Bold.ttf', 'mono bold file')
assert.strictEqual(pdfFontFileName('serif', 'italic'), 'Tinos-Italic.ttf', 'serif italic file')
// With no document there is no base URI, so resolution yields null.
assert.strictEqual(pdfFontUrl('x.ttf'), null, 'no base URI headlessly')

console.log('pdf fonts: primary family, font role mapping, bold/italic style, font-file lookup and base-URI guard verified.')
