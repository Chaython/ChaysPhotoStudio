import assert from 'node:assert/strict'
import * as zlib from 'node:zlib'
import { encodeTiff } from '../src/editor/formats/encoders'
import { encodePng } from '../src/editor/formats/encoders'
import { generateSrgbIccV2 } from '../src/editor/formats/srgb-icc'

// validate-export-icc.ts — headless checks that ICC profile bytes land inside
// exported TIFF and PNG containers produced by the Export As encoder paths.

function containsSubarray(haystack: Uint8Array, needle: Uint8Array): boolean {
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let match = true
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) { match = false; break }
    if (match) return true
  }
  return false
}

const srgbIcc = generateSrgbIccV2()
assert.ok(srgbIcc.length >= 128, 'profile is a realistic ICC size')

// --- TIFF: ICC embedded as tag 34675 ---
const tiffRgba = new Uint8ClampedArray([255,0,0,255, 0,255,0,255])
const tiff = encodeTiff(tiffRgba, 2, 1, true, { iccProfile: srgbIcc })
assert.ok(tiff[0]===0x49 && tiff[1]===0x49, 'TIFF little-endian signature')
const sigView = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
if (!(sigView.getUint16(2, true)===42)) { throw new Error('bad TIFF magic') }
assert.ok(containsSubarray(tiff, srgbIcc), 'TIFF payload contains ICC profile bytes')

let ifdCount = sigView.getUint16(8, true)
let foundTag = false
for (let i = 0; i < ifdCount; i++) {
  const e = 8 + 2 + i*12
  const tag = sigView.getUint16(e, true)
  if (tag === 34675) {
    foundTag = true
    const type = sigView.getUint16(e+2, true)
    const count = sigView.getUint32(e+4, true)
    assert.equal(type, 7, 'TIFF ICC tag type is BYTE (7)')
    assert.equal(count, srgbIcc.length, 'TIFF ICC tag count matches profile length')
    break
  }
}
assert.ok(foundTag, 'TIFF IFD contains tag 34675 (ICC profile)')

// --- PNG: ICC embedded as iCCP chunk ---
const pngRgba = new Uint8ClampedArray([255,0,0,255, 0,255,0,255])
const png = encodePng(pngRgba, 2, 1, { iccProfile: srgbIcc })
assert.ok(png[0]===0x89 && png[1]===0x50 && png[2]===0x4e && png[3]===0x47 && png[4]===0x0d && png[5]===0x0a && png[6]===0x1a && png[7]===0x0a, 'PNG signature')

// Round-trip: scan PNG chunks for iCCP, inflate and compare to profile bytes
// PNG chunk = 4(len)+4(type)+len(data)+4(crc) = 12 + len bytes
let pos = 8
let iccpFound = false
while (pos + 12 <= png.length) {
  const len = new DataView(png.buffer, png.byteOffset + pos, 4).getUint32(0, false)
  const type = String.fromCharCode(png[pos+4], png[pos+5], png[pos+6], png[pos+7])
  if (type === 'iCCP') {
    iccpFound = true
    const chunk = png.subarray(pos+8, pos+8+len)
    const nul = chunk.indexOf(0)
    assert.ok(nul > 0, 'iCCP chunk has null-separated profile name')
    assert.equal(chunk[nul+1], 0, 'iCCP compression method 0')
    const inflated = zlib.inflateRawSync(chunk.subarray(nul+2))
    assert.ok(Buffer.from(inflated).equals(Buffer.from(srgbIcc)), 'iCCP inflated content equals profile bytes')
    break
  }
  pos += 12 + len
}
assert.ok(iccpFound, 'PNG contains an iCCP chunk')

console.log('validate-export-icc: TIFF tag 34675 + PNG iCCP embedding checks passed')