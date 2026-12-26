// Headless validation of the pure color/coercion helpers in
// src/editor/formats/parser-utils.ts (the module's utils/canvas import is
// headless-safe; these helpers are pure).
import assert from 'node:assert/strict'
import { clampByte, rgbHex, rgbaCss, finite, percentOpacity, safeName, mimeForExtension } from '../src/editor/formats/parser-utils'

// clampByte rounds and clamps to 0..255, treating non-finite as 0.
assert.strictEqual(clampByte(0), 0, 'clampByte(0)')
assert.strictEqual(clampByte(255), 255, 'clampByte(255)')
assert.strictEqual(clampByte(-5), 0, 'clampByte(-5) clamps low')
assert.strictEqual(clampByte(300), 255, 'clampByte(300) clamps high')
assert.strictEqual(clampByte(127.6), 128, 'clampByte rounds')
assert.strictEqual(clampByte(NaN), 0, 'clampByte(NaN) is 0')

// rgbHex pads each channel to two hex digits.
assert.strictEqual(rgbHex(255, 0, 0), '#ff0000', 'rgbHex red')
assert.strictEqual(rgbHex(0, 0, 0), '#000000', 'rgbHex black')
assert.strictEqual(rgbHex(255, 255, 255), '#ffffff', 'rgbHex white')
assert.strictEqual(rgbHex(16, 16, 16), '#101010', 'rgbHex pads')

// rgbaCss: RGB mode, 0-255 and 0-1 component forms, alpha, and fallback.
assert.strictEqual(rgbaCss({ mode: 'RGB', value: { r: 255, g: 0, b: 0 }, alpha: 1 }), '#ff0000', 'RGB mode opaque is hex')
assert.strictEqual(rgbaCss({ mode: 'RGB', value: { r: 255, g: 0, b: 0 }, alpha: 0.5 }), 'rgba(255,0,0,0.5)', 'RGB mode translucent is rgba()')
assert.strictEqual(rgbaCss({ r: 255, g: 0, b: 0 }), '#ff0000', '0-255 components')
assert.strictEqual(rgbaCss({ r: 1, g: 0, b: 0 }), '#ff0000', '0-1 components scale to 255')
assert.strictEqual(rgbaCss(null), '#000000', 'null falls back')
assert.strictEqual(rgbaCss('nope'), '#000000', 'a non-object falls back')

// finite coerces and falls back on non-finite input.
assert.strictEqual(finite(5), 5, 'finite(5)')
assert.strictEqual(finite('12'), 12, 'finite("12")')
assert.strictEqual(finite('abc'), 0, 'finite("abc") is the fallback')

// percentOpacity: non-finite falls back; <=1 scales to percent, 2..255 to percent, >255 clamps.
assert.strictEqual(percentOpacity(undefined), 100, 'missing value uses the default')
assert.strictEqual(percentOpacity('x'), 100, 'non-finite uses the default')
assert.strictEqual(percentOpacity(0.5), 50, '0..1 scales to percent')
assert.ok(Math.abs(percentOpacity(128) - 128 * 100 / 255) < 1e-9, '2..255 scales to percent')
assert.strictEqual(percentOpacity(300), 100, 'above 255 clamps to 100')

// safeName: trims, falls back when blank, caps at 255 chars.
assert.strictEqual(safeName(null), 'Layer', 'blank falls back')
assert.strictEqual(safeName('  hi  '), 'hi', 'trims surrounding whitespace')
assert.strictEqual(safeName('x'.repeat(300)).length, 255, 'caps at 255 chars')

// mimeForExtension: known image extensions, unknown falls back to octet-stream.
assert.strictEqual(mimeForExtension('PNG'), 'image/png', 'case-insensitive png')
assert.strictEqual(mimeForExtension('jpg'), 'image/jpeg', 'jpg')
assert.strictEqual(mimeForExtension('svg'), 'image/svg+xml', 'svg')
assert.strictEqual(mimeForExtension('zzz'), 'application/octet-stream', 'unknown falls back')

console.log('parser-utils: clampByte, rgbHex, rgbaCss (RGB/0-255/0-1/alpha/fallback), finite, percentOpacity, safeName and mimeForExtension verified.')