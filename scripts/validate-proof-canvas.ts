// Headless end-to-end validation of the CLUT proof canvas path (hermetic):
// synthetic Lab-PCS CMYK profile -> registerIccProfile -> proofDisplayCanvas
// over document pixels. Proves the full wiring (settings -> loadedIcc -> B2A
// inverse CLUT -> preview) and the gamut-warning fill driven by the A2B hull.
// Regression this closes: the custom-cmyk branch once passed customPcs=false,
// so the browser-space D65 XYZ never adapted to the profile's D50 PCS and
// white/gray proofs came out tinted — the exact-pixel asserts below fail on
// that bug (white would be [255,125,108], gray [119,110,101]).
import assert from 'node:assert/strict'
import { registerIccProfile, proofDisplayCanvas, DEFAULT_PROOF_SETTINGS } from '../src/editor/engine/color-proof'

// --- minimal headless canvas shim (parameterised size, DOM only via createElement) ---
;(globalThis as any).document = (() => {
  function makeCanvas() {
    let w = 1, h = 1
    let data = new Uint8ClampedArray(w * h * 4)
    const resize = (nw: number, nh: number) => { w = nw; h = nh; data = new Uint8ClampedArray(w * h * 4) }
    const ctx: any = {
      canvas: null as any,
      getImageData: (_x: number, _y: number, gw: number, gh: number) => ({ data, width: gw, height: gh }),
      putImageData: (img: { data: Uint8ClampedArray }) => {
        for (let i = 0; i < img.data.length && i < data.length; i++) data[i] = img.data[i]
      },
      drawImage: () => undefined,
      getContextAttributes: () => ({}),
    }
    const canvas: any = {
      get width() { return w },
      set width(v) { resize(v, h) },
      get height() { return h },
      set height(v) { resize(w, v) },
      getContext: () => ctx,
    }
    ctx.canvas = canvas
    return canvas
  }
  return { createElement: () => makeCanvas() }
})()
;(globalThis as any).ImageData = class {
  data: Uint8ClampedArray
  width: number
  height: number
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data; this.width = width; this.height = height
  }
}

const ascii = (b: Uint8Array, o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) }
const aligned = (v: number) => (v + 3) & ~3

// mft1 B2A naive ink identity at pts=2: ink = [1-x, 1-y, 1-z, 1-max(x,y,z)].
// White/gray land near Lab (1, 0.5, 0.5) -> ink [0, 0.5, 0.5, 0] -> preview
// [255,128,127]; black lands at (0, 0.5, 0.5) -> ink [1,0.5,0.5,0.25]. The
// pre-adaptation bug shifts white to [255,125,108] and gray to [119,110,101].
const buildMft1Cmyk = (): Uint8Array => {
  const inCh = 3, outCh = 4, pts = 2
  const clutCount = outCh * pts ** inCh
  const d = new Uint8Array(48 + inCh * 256 + clutCount + outCh * 256)
  const dv = new DataView(d.buffer)
  ascii(d, 0, 'mft1')
  d[8] = inCh; d[9] = outCh; d[10] = pts; d[11] = 0
  for (let i = 0; i < 9; i++) dv.setInt32(12 + i * 4, i % 4 === 0 ? 65536 : 0, false)
  let pos = 48
  for (let ch = 0; ch < inCh; ch++) for (let j = 0; j < 256; j++) d[pos + ch * 256 + j] = j
  pos += inCh * 256
  for (let i = 0; i < pts ** inCh; i++) {
    const x = Math.floor(i / 4), y = Math.floor(i / 2) % 2, z = i % 2
    const ink = [1 - x, 1 - y, 1 - z, 1 - Math.max(x, y, z)]
    for (let c = 0; c < outCh; c++) d[pos + i * outCh + c] = Math.round(ink[c] * 255)
  }
  pos += clutCount
  for (let ch = 0; ch < outCh; ch++) for (let j = 0; j < 256; j++) d[pos + ch * 256 + j] = j
  return d
}

// mft2 A2B for the gamut hull: 4 in / 3 out, 2^4 grid; PCS = Lab-normalised with
// L = 1 - max(ink) (full [0,1] range), a = 0.5 + 0.4*(m - c), b = 0.5 + 0.4*(y - k)
// — a diamond hull {|a-0.5| + |b-0.5| <= 0.4}; saturated blue falls outside it.
const buildMft2CmykA2b = (): Uint8Array => {
  const inCh = 4, outCh = 3, pts = 2
  const clutCount = outCh * pts ** inCh
  const d = new Uint8Array(52 + inCh * 2 * 2 + clutCount * 2 + outCh * 2 * 2)
  const dv = new DataView(d.buffer)
  ascii(d, 0, 'mft2')
  d[8] = inCh; d[9] = outCh; d[10] = pts; d[11] = 0
  for (let i = 0; i < 9; i++) dv.setInt32(12 + i * 4, i % 4 === 0 ? 65536 : 0, false)
  dv.setUint16(48, 2, false); dv.setUint16(50, 2, false)
  let pos = 52
  for (let ch = 0; ch < inCh; ch++) { dv.setUint16(pos + ch * 4, 0, false); dv.setUint16(pos + ch * 4 + 2, 65535, false) }
  pos += inCh * 2 * 2
  for (let i = 0; i < pts ** inCh; i++) {
    const c = Math.floor(i / 8), m = Math.floor(i / 4) % 2, y = Math.floor(i / 2) % 2, k = i % 2
    const pcs = [1 - Math.max(c, m, y, k), 0.5 + 0.4 * (m - c), 0.5 + 0.4 * (y - k)]
    for (let ch = 0; ch < outCh; ch++) dv.setUint16(pos + (i * outCh + ch) * 2, Math.round(pcs[ch] * 65535), false)
  }
  pos += clutCount * 2
  for (let ch = 0; ch < outCh; ch++) { dv.setUint16(pos + ch * 4, 0, false); dv.setUint16(pos + ch * 4 + 2, 65535, false) }
  return d
}

const buildProfile = (deviceClass: string, tags: [string, Uint8Array][], illuminant = 'XYZ '): Uint8Array => {
  const header = aligned(128 + 4 + 12 * tags.length)
  let pos = header
  const offs = tags.map(([, data]) => { const o = pos; pos += aligned(data.length); return o })
  const out = new Uint8Array(pos)
  ascii(out, 16, deviceClass); ascii(out, 20, illuminant); ascii(out, 36, 'acsp')
  const dv = new DataView(out.buffer)
  dv.setUint32(128, tags.length, false)
  tags.forEach(([name], i) => { ascii(out, 132 + i * 12, name); dv.setUint32(136 + i * 12, offs[i], false); dv.setUint32(140 + i * 12, tags[i][1].length, false) })
  tags.forEach(([, data], i) => out.set(data, offs[i]))
  return out
}

// --- register and run the canvas pipeline ---
const prof = buildProfile('CMYK', [['A2B0', buildMft2CmykA2b()], ['B2A0', buildMft1Cmyk()]], 'Lab ')
assert.ok(registerIccProfile(prof, 'validator-proof-canvas'), 'fixture registers')

// 2x2 source: white, black, gray, saturated blue (all opaque).
const src = document.createElement('canvas') as any
src.width = 2
src.height = 2
const sctx = src.getContext('2d')
const img = sctx.getImageData(0, 0, 2, 2)
img.data.set([255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255, 0, 0, 255, 255])
sctx.putImageData(img, 0, 0)

const baseProof = { ...DEFAULT_PROOF_SETTINGS, enabled: true, gamutWarning: true, profile: 'custom-cmyk' as const, customIccKey: 'validator-proof-canvas', gamutColor: [255, 0, 0] as [number, number, number] }
const doc = { workingColorSpace: 'srgb', _epoch: 1, proof: baseProof } as any
const out = proofDisplayCanvas(doc, src)
const d = (out as any).getContext('2d').getImageData(0, 0, 2, 2).data
// white -> D50-adapted Lab (1, ~0.5, ~0.5) -> ink [0, 0.5, 0.5, 0] -> [255,128,127].
// Without the D65->D50 adaptation white is [255,125,108] (b* off by -19).
assert.deepEqual(Array.from(d.slice(0, 4)), [255, 128, 127, 255], 'white preview (D65->D50 adaptation)')
// black -> Lab (0, 0.5, 0.5) -> ink [1, 0.5, 0.5, 0.25] -> [0,96,96].
assert.deepEqual(Array.from(d.slice(4, 8)), [0, 96, 96, 255], 'black preview (R channel black)')
// gray 128 -> Lab (0.536, ~0.5, ~0.5) -> [121,113,113]; pre-adaptation
// [119,110,101] would mean the source white point leaked in.
assert.deepEqual(Array.from(d.slice(8, 12)), [121, 113, 113, 255], 'gray preview (D65->D50 adaptation)')
// saturated blue -> outside the A2B hull -> warning fill [255,0,0].
assert.deepEqual(Array.from(d.slice(12, 16)), [255, 0, 0, 255], 'out-of-gamut blue painted with warning colour')

// gamutWarning off -> blue keeps its preview (no warning fill).
const docNoWarn = { workingColorSpace: 'srgb', _epoch: 1, proof: { ...baseProof, gamutWarning: false } } as any
const outNoWarn = proofDisplayCanvas(docNoWarn, src)
const dNoWarn = (outNoWarn as any).getContext('2d').getImageData(0, 0, 2, 2).data
// blue -> ink [0.704, 0.233, 0.938, 0.154] -> preview [64,165,13].
assert.deepEqual(Array.from(dNoWarn.slice(12, 16)), [64, 165, 13, 255], 'warning off: blue shows preview')

console.log('Proof canvas end-to-end (hermetic): registration, D65->D50-adapted white/gray/black previews, gamut-warning fill on out-of-gamut blue, warning-off passthrough passed')