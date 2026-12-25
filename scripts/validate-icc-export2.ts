import assert from 'node:assert/strict'
import * as zlib from 'node:zlib'
import { encodeTiff } from '../src/editor/formats/encoders'
import { encodePng } from '../src/editor/formats/encoders'
import { buildPsd } from '../src/editor/formats/psd'
import { generateSrgbIccV2 } from '../src/editor/formats/srgb-icc'
import { convertCanvasColorSpace, convertColorSpace } from '../src/editor/plugins/gimp-color-management'

// validate-icc-export2.ts — headless checks for EC7 residual fixes:
//
// 1. PSD export embeds the assigned ICC profile as Photoshop image resource
//    1037 (0x040D), carried verbatim through buildPsd()'s image-resource path
//    (doc-dialogs.tsx appends an 8BIM 0x040D block; psd.ts writes it unchanged).
// 2. Export As convert-to-target converts pixels via convertCanvasColorSpace()
//    before encoding — pixel conversion, distinct from embedding.
// 3. TIFF tag 34675 and PNG iCCP embedding (pre-existing, re-asserted).

// --- minimal headless canvas shim (DOM only via createElement + 2D context) --
;(globalThis as any).document = (() => {
  function canvas(w: number, h: number) {
    const data = new Uint8ClampedArray(w * h * 4)
    const ctx: any = {
      canvas: null as any,
      _data: data,
      getImageData: () => ({ data, width: w, height: h }),
      putImageData: (img: { data: Uint8ClampedArray }) => {
        for (let i = 0; i < img.data.length; i++) data[i] = img.data[i]
      },
      drawImage: () => undefined,
      getContextAttributes: () => ({}),
    }
    ctx.canvas = { width: w, height: h, getContext: () => ctx, _data: data }
    return ctx.canvas
  }
  return { createElement: () => canvas(2, 2) } as any
})()

function contains8BIM(data: Uint8Array, id: number): { found: boolean; payload: Uint8Array | null } {
  for (let i = 0; i <= data.length - 8; i++) {
    if (data[i] !== 0x38 || data[i + 1] !== 0x42 || data[i + 2] !== 0x49 || data[i + 3] !== 0x4d) continue
    const rid = (data[i + 4] << 8) | data[i + 5]
    if (rid !== id) continue
    const nameLen = (data[i + 6] << 8) | data[i + 7]
    const namePad = nameLen + (nameLen & 1)
    const size = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(i + 8 + namePad, false)
    return { found: true, payload: data.subarray(i + 12 + namePad, i + 12 + namePad + size) }
  }
  return { found: false, payload: null }
}

function psdIccResource(icc: Uint8Array): Uint8Array {
  // Same block builder as doc-dialogs.tsx: '8BIM' + u16be 0x040d + empty name + u32be size + data (+ pad).
  const pad = icc.length & 1
  const block = new Uint8Array(12 + icc.length + pad)
  block.set([0x38, 0x42, 0x49, 0x4d], 0)
  block[4] = 0x04
  block[5] = 0x0d
  new DataView(block.buffer).setUint32(8, icc.length, false)
  block.set(icc, 12)
  return block
}

const shimCanvas = (): HTMLCanvasElement => document.createElement('canvas') as any

const srgbIcc = generateSrgbIccV2()
assert.ok(srgbIcc.length >= 128 && srgbIcc.length <= 1024 * 1024, 'generated sRGB ICC is a realistic size')

// --- 1. TIFF: ICC embedded as tag 34675, bytes exact at the tag offset ----
const tiffRgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255])
const tiff = encodeTiff(tiffRgba, 2, 1, false, { iccProfile: srgbIcc })
assert.equal(tiff[0], 0x49, 'TIFF little-endian signature')
const tiffView = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
assert.equal(tiffView.getUint16(2, true), 42, 'TIFF magic')
let ifdCount = tiffView.getUint16(8, true)
let tiffTagFound = false
let tiffTagOffset = 0
let tiffTagCount = 0
for (let i = 0; i < ifdCount; i++) {
  const e = 8 + 2 + i * 12
  const tag = tiffView.getUint16(e, true)
  if (tag !== 34675) continue
  tiffTagFound = true
  assert.equal(tiffView.getUint16(e + 2, true), 7, 'TIFF ICC tag type is BYTE (7)')
  tiffTagCount = tiffView.getUint32(e + 4, true)
  tiffTagOffset = tiffView.getUint32(e + 8, true)
  assert.equal(tiffTagCount, srgbIcc.length, 'TIFF ICC tag count matches profile length')
  break
}
assert.ok(tiffTagFound, 'TIFF IFD contains tag 34675 (ICC profile)')
assert.ok(
  tiffTagOffset + tiffTagCount <= tiff.length &&
    tiff.subarray(tiffTagOffset, tiffTagOffset + tiffTagCount).every((b, j) => b === srgbIcc[j]),
  'TIFF tag 34675 payload equals the embedded profile bytes',
)

// --- 2. PNG: ICC embedded as iCCP chunk, inflated content equals profile --
const pngRgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255])
const png = encodePng(pngRgba, 2, 1, { iccProfile: srgbIcc })
assert.equal(png[0], 0x89, 'PNG signature')
let pos = 8
let iccpFound = false
while (pos + 12 <= png.length) {
  const len = new DataView(png.buffer, png.byteOffset, png.byteLength).getUint32(pos, false)
  const type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7])
  if (type === 'iCCP') {
    iccpFound = true
    const chunk = png.subarray(pos + 8, pos + 8 + len)
    const nul = chunk.indexOf(0)
    assert.ok(nul > 0, 'iCCP chunk has null-separated profile name')
    assert.equal(chunk[nul + 1], 0, 'iCCP compression method 0')
    const inflated = zlib.inflateRawSync(chunk.subarray(nul + 2))
    assert.ok(
      Buffer.from(inflated).equals(Buffer.from(srgbIcc)),
      'iCCP inflated content equals profile bytes',
    )
    break
  }
  pos += 12 + len
}
assert.ok(iccpFound, 'PNG contains an iCCP chunk')

// --- 3. PSD: ICC profile lands as image resource 1037 (0x040D) -----------
const layer = {
  name: 'Background',
  canvas: shimCanvas(),
  left: 0, top: 0, opacity: 100, blendMode: 'normal' as const, visible: true,
} as any
const composite = shimCanvas()
composite.width = 2
composite.height = 2

const psdWithIcc = buildPsd(2, 2, [layer], composite, {
  imageResources: [psdIccResource(srgbIcc)],
})
const psdBytes = new Uint8Array(await psdWithIcc.arrayBuffer())
const iccBlock = contains8BIM(psdBytes, 0x040d)
assert.ok(iccBlock.found, 'PSD contains image resource 1037 (0x040D, ICC profile)')
assert.ok(
  iccBlock.payload!.length === srgbIcc.length &&
    iccBlock.payload!.every((b, j) => b === srgbIcc[j]),
  'PSD ICC resource payload equals the embedded profile bytes',
)

// PSD without embedding carries no 0x040D block
const psdPlain = buildPsd(2, 2, [layer], composite, {})
const psdPlainBytes = new Uint8Array(await psdPlain.arrayBuffer())
assert.ok(!contains8BIM(psdPlainBytes, 0x040d).found, 'PSD without ICC embedding has no 0x040D resource')

// --- 4. Convert-to-target changes pixels (embedding-only does not) -------
const fromSpace = 'sRGB' as const
const toSpace = 'AdobeRGB' as const
const convCanvas = shimCanvas()
const convCtx = convCanvas.getContext('2d') as any
const convImg = convCtx.getImageData(0, 0, 2, 2)
// non-gray pixels so sRGB->AdobeRGB conversion moves values
convImg.data.set([100, 150, 200, 255, 200, 50, 80, 255, 30, 170, 90, 255, 240, 240, 30, 255])
convCtx.putImageData(convImg, 0, 0)
const before = Array.from(convImg.data)
const converted = await convertCanvasColorSpace(convCanvas, fromSpace, toSpace)
assert.notEqual(converted, convCanvas, 'convertCanvasColorSpace returns a new canvas')
const after = converted.getContext('2d')!.getImageData(0, 0, 2, 2).data
let pixelsChanged = false
for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) { pixelsChanged = true; break }
assert.ok(pixelsChanged, 'convert-to-target changes exported pixels (sRGB->AdobeRGB)')
// identity conversion is a no-op on the canvas reference
assert.equal(await convertCanvasColorSpace(convCanvas, fromSpace, fromSpace), convCanvas, 'same-space conversion is identity')
// pixel-level sanity at the color-math level
const convertedGray = convertColorSpace(128, 128, 128, 'sRGB', 'AdobeRGB')
assert.notDeepEqual(convertedGray, [128, 128, 128], 'convertColorSpace sRGB->AdobeRGB changes values')

console.log('validate-icc-export2: TIFF 34675 + PNG iCCP + PSD 0x040D ICC embedding + convert-to-target pixel change passed')
