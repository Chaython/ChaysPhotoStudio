// Headless validation of parseGihBrush in src/editor/plugins/gimp-assets.ts:
// the .gih image-hose guards fire on byte layout alone, before any canvas.
import assert from 'node:assert/strict'
import { parseGihBrush } from '../src/editor/plugins/gimp-assets'

function header(version: number, ranks: number, length = 20): ArrayBuffer {
  const buf = new ArrayBuffer(length)
  const view = new DataView(buf)
  new Uint8Array(buf, 0, 4).set([0x47, 0x49, 0x4d, 0x50])
  view.setUint32(4, version, true)
  view.setUint32(8, 0.25 * 65536, true)
  view.setUint32(12, ranks, true)
  view.setUint32(16, 0, true)
  return buf
}

await assert.rejects(() => parseGihBrush(new ArrayBuffer(10)), /Truncated GIMP image hose/, 'a short buffer is refused')
await assert.rejects(() => parseGihBrush(new Uint8Array(24).buffer), /Not a GIMP \.gih image hose/, 'a wrong magic is refused')
await assert.rejects(() => parseGihBrush(header(1, 0)), /Unsupported GIMP \.gih version 1/, 'version 1 is unsupported')
await assert.rejects(() => parseGihBrush(header(2, 1)), /Truncated GIMP \.gih frame count/, 'a rank without its frame count is refused')

console.log('gimp-gih: parseGihBrush refuses short buffers, wrong magic, unsupported versions and truncated frame counts.')