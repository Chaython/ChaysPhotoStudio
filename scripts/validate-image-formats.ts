// Headless validation of the image-format helpers in
// src/editor/plugins/gimp-formats.ts: detectFormat (magic-byte sniffing),
// formatSupports and getFormatInfo (SUPPORTED_FORMATS table lookups).
import assert from 'node:assert/strict'
import { detectFormat, formatSupports, getFormatInfo } from '../src/editor/plugins/gimp-formats'

function buf(bytes: number[]): ArrayBuffer { return Uint8Array.from(bytes).buffer }
function strBuf(s: string): ArrayBuffer {
  const u = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i)
  return u.buffer
}

// Magic-byte detection across the common signatures.
assert.strictEqual(detectFormat(buf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png', 'PNG signature')
assert.strictEqual(detectFormat(buf([0xff, 0xd8, 0xff, 0xe0])), 'jpg', 'JPEG signature')
assert.strictEqual(detectFormat(strBuf('GIF89a')), 'gif', 'GIF89a signature')
assert.strictEqual(detectFormat(strBuf('8BPS')), 'psd', 'PSD signature')
// WebP: RIFF + 4 size bytes + WEBP.
const webp = new Uint8Array(12)
new Uint8Array(strBuf('RIFF')).forEach((v, i) => { webp[i] = v })
new Uint8Array(strBuf('WEBP')).forEach((v, i) => { webp[8 + i] = v })
assert.strictEqual(detectFormat(webp.buffer), 'webp', 'WebP RIFF/WEBP signature')
assert.strictEqual(detectFormat(buf([0x49, 0x49, 0x2a, 0x00])), 'tiff', 'little-endian TIFF signature')
assert.strictEqual(detectFormat(buf([0x4d, 0x4d, 0x00, 0x2a])), 'tiff', 'big-endian TIFF signature')
// An all-zero buffer matches no signature.
assert.strictEqual(detectFormat(new Uint8Array(12).buffer), null, 'an unknown buffer is not detected')

// Table lookups: known formats resolve, unknown do not.
assert.strictEqual(formatSupports('png', 'transparency'), true, 'png supports transparency')
assert.strictEqual(formatSupports('jpg', 'transparency'), false, 'jpg does not support transparency')
assert.strictEqual(formatSupports('png', 'layers'), false, 'png does not support layers')
assert.strictEqual(formatSupports('nope', 'transparency'), false, 'an unknown format supports nothing')
assert.strictEqual(getFormatInfo('png')?.id, 'png', 'png info resolves')
assert.strictEqual(getFormatInfo('nope'), null, 'an unknown format has no info')

console.log('image formats: detectFormat magic bytes, formatSupports and getFormatInfo table lookups verified.')
