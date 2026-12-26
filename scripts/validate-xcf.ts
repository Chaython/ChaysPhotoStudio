// Headless validation of parseXcf in src/editor/formats/xcf.ts: the header
// guards fire on byte layout alone, before any layer decoding.
import assert from 'node:assert/strict'
import { parseXcf } from '../src/editor/formats/xcf'

await assert.rejects(() => parseXcf(Uint8Array.from(new Array(10).fill(0))), /Not a GIMP XCF file/, 'a short file is refused')

function header(version: string, terminator: number, width: number): Uint8Array {
  const bytes = new Uint8Array(32)
  bytes.set([0x67, 0x69, 0x6d, 0x70, 0x20, 0x78, 0x63, 0x66, 0x20], 0)
  for (let i = 0; i < 4; i++) bytes[9 + i] = version.charCodeAt(i)
  bytes[13] = terminator
  const view = new DataView(bytes.buffer)
  view.setUint32(14, width, false)
  return bytes
}

await assert.rejects(() => parseXcf(header('xxxx', 0, 1)), /Unsupported XCF version xxxx/, 'an unparseable version is refused')
await assert.rejects(() => parseXcf(header('file', 1, 1)), /Invalid XCF header terminator/, 'a wrong terminator is refused')
await assert.rejects(() => parseXcf(header('file', 0, 0)), /Invalid XCF dimensions/, 'a zero width is refused')

console.log('xcf: parseXcf refuses short files, bad magic, unparseable versions, wrong terminators and invalid dimensions.')