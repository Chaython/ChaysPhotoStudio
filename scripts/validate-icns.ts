// Headless validation of decodeIcns in src/editor/formats/legacy-raster.ts:
// the header guard and the no-decodable-representation guard fire before any
// canvas decoder is needed.
import assert from 'node:assert/strict'
import { decodeIcns } from '../src/editor/formats/legacy-raster'

function be32(value: number): Uint8Array {
  return Uint8Array.from([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255])
}
function four(text: string): Uint8Array {
  return Uint8Array.from([...text].map(character => character.charCodeAt(0)))
}

// A short file is not an ICNS file.
await assert.rejects(() => decodeIcns(Uint8Array.from([1, 2, 3])), /Not an ICNS file/, 'a short file is refused')
await assert.rejects(() => decodeIcns(Uint8Array.from([...four('riff'), ...be32(4)])), /Not an ICNS file/, 'a wrong magic is refused')

{
  // A well-formed ICNS with a PNG icon: the headless runtime cannot decode it,
  // so the copy reports that no browser-decodable representation exists.
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8])
  const entryLength = 8 + png.length
  const file = new Uint8Array(8 + entryLength)
  file.set(four('icns'), 0)
  file.set(be32(8 + entryLength), 4)
  file.set(four('ic07'), 8)
  file.set(be32(entryLength), 12)
  file.set(png, 16)
  await assert.rejects(() => decodeIcns(file), /no browser-decodable PNG\/JP2 icon representation/, 'the headless runtime cannot decode the icon')
}

console.log('icns: decodeIcns refuses short and wrong-magic files and reports the missing browser decoder for a well-formed icon.')