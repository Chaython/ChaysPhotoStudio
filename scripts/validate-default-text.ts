// Headless validation of DEFAULT_TEXT in src/editor/engine/defaults.ts — the
// default TextSpec a new text layer starts from. Pure data (type-only import).
import assert from 'node:assert/strict'
import { DEFAULT_TEXT } from '../src/editor/engine/defaults'

assert.strictEqual(DEFAULT_TEXT.content, 'Type here', 'default content')
assert.strictEqual(DEFAULT_TEXT.fontFamily, 'Arial', 'default font')
assert.strictEqual(DEFAULT_TEXT.fontSize, 48, 'default font size')
assert.strictEqual(DEFAULT_TEXT.color, '#000000', 'default color')
assert.strictEqual(DEFAULT_TEXT.align, 'left', 'default align')
assert.strictEqual(DEFAULT_TEXT.lineHeight, 1.2, 'default line height')
assert.strictEqual(DEFAULT_TEXT.bold, false, 'not bold by default')
assert.strictEqual(DEFAULT_TEXT.italic, false, 'not italic by default')

console.log('defaults: DEFAULT_TEXT default text spec verified.')