// Headless validation of the GIMP/Photoshop asset format detectors:
// detectBrushFormat (gimp-brush-import.ts), detectPatternFormat and
// detectGradientFormat (gimp-patterns.ts). Magic-byte / text sniffing.
import assert from 'node:assert/strict'
import { detectBrushFormat } from '../src/editor/plugins/gimp-brush-import'
import { detectPatternFormat, detectGradientFormat } from '../src/editor/plugins/gimp-patterns'

function u8(size: number): Uint8Array { return new Uint8Array(size) }
function putStr(u: Uint8Array, off: number, s: string): void { for (let i = 0; i < s.length; i++) u[off + i] = s.charCodeAt(i) }
function putU32BE(u: Uint8Array, off: number, v: number): void { u[off] = (v >>> 24) & 0xff; u[off + 1] = (v >>> 16) & 0xff; u[off + 2] = (v >>> 8) & 0xff; u[off + 3] = v & 0xff }
function putU32LE(u: Uint8Array, off: number, v: number): void { u[off] = v & 0xff; u[off + 1] = (v >>> 8) & 0xff; u[off + 2] = (v >>> 16) & 0xff; u[off + 3] = (v >>> 24) & 0xff }

// Brush formats: GBR (GIMP magic + v2/v3), VBR (LE v2), GIH (GIMP magic), ABR (8BIM).
{
  const u = u8(24); putU32BE(u, 4, 2); putStr(u, 20, 'GIMP')
  assert.strictEqual(detectBrushFormat(u.buffer), 'gbr', 'GBR magic + version 2')
}
{
  const u = u8(32); putU32LE(u, 0, 2)
  assert.strictEqual(detectBrushFormat(u.buffer), 'vbr', 'VBR version 2 (little-endian)')
}
{
  const u = u8(8); putStr(u, 0, 'GIMP')
  assert.strictEqual(detectBrushFormat(u.buffer), 'gih', 'GIH GIMP magic at offset 0')
}
{
  const u = u8(8); putStr(u, 0, '8BIM')
  assert.strictEqual(detectBrushFormat(u.buffer), 'abr', 'ABR 8BIM signature')
}
assert.strictEqual(detectBrushFormat(Uint8Array.from([1, 2, 3]).buffer), 'unknown', 'a short buffer is unknown')

// Pattern formats: GIMP .pat (v1 + GPAT magic), Photoshop (8BIM or v1/v2).
{
  const u = u8(24); putU32BE(u, 4, 1); putStr(u, 20, 'GPAT')
  assert.strictEqual(detectPatternFormat(u.buffer), 'gimp', 'GIMP .pat version 1 + GPAT magic')
}
{
  const u = u8(8); putStr(u, 0, '8BIM')
  assert.strictEqual(detectPatternFormat(u.buffer), 'photoshop', 'Photoshop 8BIM signature')
}
assert.strictEqual(detectPatternFormat(new Uint8Array(8).buffer), 'unknown', 'an unknown pattern buffer')

// Gradient format: a text buffer starting with GIMP Gradient.
{
  const buf = new TextEncoder().encode('GIMP Gradient Foo').buffer
  assert.strictEqual(detectGradientFormat(buf), 'gimp', 'a GIMP Gradient text buffer')
}
assert.strictEqual(detectGradientFormat(new Uint8Array(8).buffer), 'unknown', 'a non-gradient buffer')

console.log('asset format detection: brush GBR/VBR/GIH/ABR, pattern GIMP/Photoshop, and gradient detection verified.')