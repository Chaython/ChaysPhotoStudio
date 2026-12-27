// Headless byte-level validation of writeXcf in src/editor/formats/xcf.ts:
// the minimal XCF writer (v0, RGB+alpha, NONE compression). The validator
// re-parses the emitted bytes independently (no parseXcf, which needs a
// canvas) and checks the full round trip: structure, layer order, tile
// extraction (multi-tile + partial edge tiles), offsets, visibility,
// opacity and blend mode, plus the writer's input guards.
import assert from 'node:assert/strict'
import { writeXcf, parseXcf, type XcfWriteLayer } from '../src/editor/formats/xcf'

const fill = (w: number, h: number): Uint8ClampedArray => {
  const a = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4
    a[p] = (x * 7 + y * 13) % 256
    a[p + 1] = (x * 3 + y * 5) % 256
    a[p + 2] = (x + y) % 256
    a[p + 3] = 255
  }
  return a
}

// Bottom-first input: small, multi-tile (70x66 -> 2x2 tiles incl. partial
// edges), and tiny top layer.
const layers: XcfWriteLayer[] = [
  { name: 'bottom', width: 5, height: 4, x: 1, y: 2, rgba: fill(5, 4) },
  { name: 'big-mid', width: 70, height: 66, x: 0, y: 0, rgba: fill(70, 66), visible: false, opacity: 128, blendMode: 3 },
  { name: 'top', width: 3, height: 2, x: 10, y: 20, rgba: fill(3, 2), blendMode: 4 },
]
const bytes = writeXcf(layers, 72, 70)

// ---- Independent structural re-parse ----
const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const u32 = (off: number) => dv.getUint32(off, false)
assert.strictEqual(String.fromCharCode(...bytes.subarray(0, 9)), 'gimp xcf ', 'magic')
assert.strictEqual(String.fromCharCode(...bytes.subarray(9, 13)), 'file', 'version 0 marker')
assert.strictEqual(bytes[13], 0, 'header terminator')
assert.strictEqual(u32(14), 72, 'canvas width')
assert.strictEqual(u32(18), 70, 'canvas height')
assert.strictEqual(u32(22), 1, 'RGB+alpha base type')
let p = 26
// Main properties: COMPRESSION(17)=NONE, END(0).
assert.strictEqual(u32(p), 17, 'compression prop first')
assert.strictEqual(u32(p + 4), 1, 'compression data length')
assert.strictEqual(bytes[p + 8], 0, 'compression NONE')
p += 8 + u32(p + 4) // 8-byte property header + payload
assert.strictEqual(u32(p), 0, 'main END')
p += 8
const layerPtrs: number[] = []
while (u32(p) !== 0) { layerPtrs.push(u32(p)); p += 4 }
assert.strictEqual(layerPtrs.length, 3, 'three layer pointers')
assert.strictEqual(u32(p), 0, 'layer list terminator')
p += 4
assert.strictEqual(u32(p), 0, 'empty channel list')

interface Decoded { name: string; x: number; y: number; visible: boolean; opacity: number; mode: number; rgba: Uint8Array }
const decodeLayer = (ptr: number): Decoded => {
  let q = ptr
  const lw = u32(q), lh = u32(q + 4)
  assert.strictEqual(u32(q + 8), 1, 'layer RGB+alpha')
  const nameLen = u32(q + 12)
  const name = String.fromCharCode(...bytes.subarray(q + 16, q + 16 + nameLen)).replace(/\u0000$/, '')
  q += 16 + nameLen
  let x = 0, y = 0, visible = true, opacity = 255, mode = 0
  for (;;) {
    const type = u32(q), len = u32(q + 4)
    const data = bytes.subarray(q + 8, q + 8 + len)
    if (type === 15) { x = dv.getInt32(q + 8, false); y = dv.getInt32(q + 12, false) }
    else if (type === 8) visible = dv.getUint32(q + 8, false) !== 0
    else if (type === 7) mode = dv.getUint32(q + 8, false)
    else if (type === 6) opacity = dv.getUint32(q + 8, false)
    else if (type === 0) { q += 8; break }
    q += 8 + len
  }
  const hierPtr = u32(q), maskPtr = u32(q + 4)
  assert.strictEqual(maskPtr, 0, 'no mask')
  assert.strictEqual(u32(hierPtr + 8), 4, 'hierarchy bpp 4')
  const levelPtr = u32(hierPtr + 12)
  const tiles: number[] = []
  let t = levelPtr + 8
  while (u32(t) !== 0) { tiles.push(u32(t)); t += 4 }
  const cols = Math.ceil(lw / 64), rows = Math.ceil(lh / 64)
  assert.strictEqual(tiles.length, cols * rows, 'tile count matches the 64px grid')
  const rgba = new Uint8Array(lw * lh * 4)
  for (let ti = 0; ti < tiles.length; ti++) {
    const tx = (ti % cols) * 64, ty = Math.floor(ti / cols) * 64
    const tw = Math.min(64, lw - tx), th = Math.min(64, lh - ty)
    for (let yy = 0; yy < th; yy++) {
      const src = tiles[ti] + yy * tw * 4
      rgba.set(bytes.subarray(src, src + tw * 4), ((ty + yy) * lw + tx) * 4)
    }
  }
  return { name, x, y, visible, opacity, mode, rgba }
}

// Pointer list is top-first; the input is bottom-first, so reverse.
const decoded = layerPtrs.map(decodeLayer).reverse()
assert.deepStrictEqual(decoded.map(d => d.name), layers.map(l => l.name), 'layer order round-trips')
for (let i = 0; i < layers.length; i++) {
  const src = layers[i], got = decoded[i]
  assert.strictEqual(got.x, src.x, `${src.name} x offset`)
  assert.strictEqual(got.y, src.y, `${src.name} y offset`)
  assert.strictEqual(got.visible, src.visible !== false, `${src.name} visibility`)
  assert.strictEqual(got.mode, src.blendMode ?? 0, `${src.name} blend mode id`)
  assert.ok(Math.abs(got.opacity * 100 / 255 - (src.opacity ?? 255) * 100 / 255) < 0.01, `${src.name} opacity`)
  assert.deepStrictEqual(Array.from(got.rgba), Array.from(src.rgba), `${src.name} pixel round trip`)}

// Input guards.
assert.throws(() => writeXcf([], 8, 8), /at least one layer/, 'no layers throws')
assert.throws(() => writeXcf([{ name: 'a', width: 0, height: 4, x: 0, y: 0, rgba: new Uint8ClampedArray(0) }], 8, 8), /invalid dimensions/, 'zero-size layer throws')
assert.throws(() => writeXcf([{ name: 'a', width: 4, height: 4, x: 0, y: 0, rgba: new Uint8ClampedArray(10) }], 8, 8), /rgba length/, 'mismatched rgba throws')
assert.throws(() => writeXcf(layers, 0, 70), /Invalid XCF canvas dimensions/, 'zero canvas throws')


// ---- Round trip through the real parseXcf with a minimal canvas shim ----
// The shim only supplies the {data,width,height} ImageData shape and a fake
// 2D context; putImageData captures the decoded pixels for comparison.
class FakeImageData {
  data: Uint8ClampedArray
  width: number
  height: number
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data; this.width = width; this.height = height
  }
}
const g = globalThis as Record<string, unknown>
g.ImageData = FakeImageData
g.document = {
  createElement: () => {
    const c = { width: 0, height: 0, _img: null as FakeImageData | null }
    ;(c as Record<string, unknown>).getContext = () => ({
      putImageData: (img: FakeImageData) => { c._img = img },
      drawImage: () => {},
    })
    return c as unknown as HTMLCanvasElement
  },
}
const doc = await parseXcf(bytes)
assert.strictEqual(doc.width, 72, 'parsed canvas width')
assert.strictEqual(doc.height, 70, 'parsed canvas height')
assert.strictEqual(doc.layers.length, 3, 'three decoded layers')
const modeNames: Record<number, string> = { 0: 'normal', 3: 'multiply', 4: 'screen' }
for (let i = 0; i < doc.layers.length; i++) {
  const layer = doc.layers[i]
  const img = (layer.canvas as unknown as { _img: FakeImageData | null })._img
  assert.ok(img, `layer ${i} received putImageData`)
  assert.deepStrictEqual(Array.from(img.data), Array.from(layers[i].rgba), `layer ${i} pixel round trip via parseXcf`)
  assert.strictEqual(layer.name, layers[i].name, `layer ${i} name`)
  assert.strictEqual(layer.left, layers[i].x, `layer ${i} left`)
  assert.strictEqual(layer.top, layers[i].y, `layer ${i} top`)
  assert.strictEqual(layer.visible, layers[i].visible !== false, `layer ${i} visibility`)
  assert.ok(Math.abs((layer.opacity ?? 0) - (layers[i].opacity ?? 255) * 100 / 255) < 0.01, `layer ${i} opacity`)
  assert.strictEqual(layer.blendMode, modeNames[layers[i].blendMode ?? 0], `layer ${i} blend mode`)
}
console.log('xcf writer: byte-level and real-parser round trips (structure, order, multi-tile pixels, offsets, visibility, opacity, blend mode) plus input guards verified.')