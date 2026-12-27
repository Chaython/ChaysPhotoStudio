// Headless validation of the frame thumbnail guard in
// src/editor/animation/frames.ts and the empty-frames rejection of the APNG
// encoder in src/editor/animation/apng-encoder.ts.
import assert from 'node:assert/strict'
import { frameThumb } from '../src/editor/animation/frames'
import { encodeApng } from '../src/editor/animation/apng-encoder'
import { exportApng, DEFAULT_ANIMATION_SETTINGS, type AnimationFrame } from '../src/editor/plugins/gimp-animation'

// A missing frame returns null before the cache or the engine composite.
const emptyDoc = { id: 'd1', frames: [] } as never
const stubEngine = {} as never
assert.strictEqual(frameThumb(emptyDoc, stubEngine, 0), null, 'an empty frame list yields no thumbnail')
assert.strictEqual(frameThumb(emptyDoc, stubEngine, 5), null, 'an out-of-range index yields no thumbnail')

// A frame without a composite also yields null (the cache is never populated).
{
  const doc = { id: 'd2', width: 100, height: 100, layers: [], frames: [{ id: 'f1', layers: [] }] } as never
  const engine = { getFrameComposite: () => undefined } as never
  assert.strictEqual(frameThumb(doc, engine, 0), null, 'a frame without a composite yields no thumbnail')
}

// The APNG encoder refuses an empty frame list before any encoding.
await assert.rejects(encodeApng([]), /No frames to encode/)

// The real APNG encoder emits a valid animated PNG: signature, IHDR, acTL,
// per-frame fcTL, frame-0 IDAT verbatim, later frames as sequenced fdATs,
// IEND. The encoder never inspects IDAT payloads, so a minimal 1x1 PNG is
// enough to exercise the container assembly headlessly.
{
  const crcTable = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 }
    return t
  })()
  const crc32 = (buf: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length)
    const dv = new DataView(out.buffer)
    dv.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
    return out
  }
  const ihdr = new Uint8Array(13)
  const ihdrDv = new DataView(ihdr.buffer)
  ihdrDv.setUint32(0, 1); ihdrDv.setUint32(4, 1); ihdr[8] = 8; ihdr[9] = 0
  const minimalPng = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...chunk('IHDR', ihdr), ...chunk('IDAT', new Uint8Array([0, 0x80])), ...chunk('IEND', new Uint8Array()),
  ])
  const dvOf = (u: Uint8Array) => new DataView(u.buffer, u.byteOffset, u.byteLength)
  const stubCanvas = () => ({ width: 1, height: 1, toBlob: (cb: (b: Blob | null) => void) => cb(new Blob([minimalPng])) }) as unknown as HTMLCanvasElement
  const parseChunks = (bytes: Uint8Array) => {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const out: { type: string; data: Uint8Array }[] = []
    let p = 8
    while (p + 8 <= bytes.length) {
      const len = dv.getUint32(p)
      out.push({ type: String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]), data: bytes.subarray(p + 8, p + 8 + len) })
      p += 12 + len
      if (out[out.length - 1].type === 'IEND') break
    }
    return out
  }
  const two = await encodeApng([{ canvas: stubCanvas(), delayMs: 100 }, { canvas: stubCanvas(), delayMs: 200 }])
  const chunks = parseChunks(new Uint8Array(await two.arrayBuffer()))
  assert.deepEqual(chunks.map(c => c.type), ['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'IEND'], 'APNG chunk sequence')
  const actl = dvOf(chunks[1].data)
  assert.deepEqual([actl.getUint32(0), actl.getUint32(4)], [2, 0], 'acTL: two frames, loop forever')
  assert.equal(dvOf(chunks[2].data).getUint16(20), 100, 'frame 1 delay 100ms')
  assert.equal(dvOf(chunks[4].data).getUint16(20), 200, 'frame 2 delay 200ms')
  assert.equal(dvOf(chunks[5].data).getUint32(0), 2, 'fdAT sequence continues after both fcTLs')
  const once = await encodeApng([{ canvas: stubCanvas(), delayMs: 100 }], { loopForever: false })
  assert.equal(dvOf(parseChunks(new Uint8Array(await once.arrayBuffer()))[1].data).getUint32(4), 1, 'loopForever false plays once')
}

// exportApng delegates to the real encoder: it keeps only visible frames and
// maps each frame duration onto the APNG delay.
{
  const crcTable = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 }
    return t
  })()
  const crc32 = (buf: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length)
    const dv = new DataView(out.buffer)
    dv.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
    return out
  }
  const ihdr = new Uint8Array(13)
  const ihdrDv = new DataView(ihdr.buffer)
  ihdrDv.setUint32(0, 1); ihdrDv.setUint32(4, 1); ihdr[8] = 8; ihdr[9] = 0
  const minimalPng = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...chunk('IHDR', ihdr), ...chunk('IDAT', new Uint8Array([0, 0x80])), ...chunk('IEND', new Uint8Array()),
  ])
  const dvOf = (u: Uint8Array) => new DataView(u.buffer, u.byteOffset, u.byteLength)
  const frame = (duration: number, visible: boolean): AnimationFrame =>
    ({ id: 'f' + duration, name: 'F', canvas: { width: 1, height: 1, toBlob: (cb: (b: Blob | null) => void) => cb(new Blob([minimalPng])) }, duration, disposal: 'none', blend: 'normal', opacity: 1, visible }) as unknown as AnimationFrame
  await assert.rejects(exportApng([], DEFAULT_ANIMATION_SETTINGS), /No visible frames to export/, 'exportApng rejects an empty frame list')
  await assert.rejects(exportApng([frame(100, false)], DEFAULT_ANIMATION_SETTINGS), /No visible frames to export/, 'invisible-only frames are rejected')
  const parse = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const out: { type: string; data: Uint8Array }[] = []
    let p = 8
    while (p + 8 <= bytes.length) {
      const len = view.getUint32(p)
      out.push({ type: String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]), data: bytes.subarray(p + 8, p + 8 + len) })
      p += 12 + len
      if (out[out.length - 1].type === 'IEND') break
    }
    return out
  }
  const out = await exportApng([frame(150, true), frame(250, false)], DEFAULT_ANIMATION_SETTINGS)
  const chunks = parse(new Uint8Array(await out.arrayBuffer()))
  assert.deepEqual(chunks.map(c => c.type), ['IHDR', 'acTL', 'fcTL', 'IDAT', 'IEND'], 'only the visible frame is encoded')
  assert.equal(dvOf(chunks[1].data).getUint32(0), 1, 'acTL num_frames is one')
  assert.equal(dvOf(chunks[2].data).getUint16(20), 150, 'visible frame duration becomes the APNG delay')
}

console.log('animation-frames-apng: frame thumbnail guards, APNG empty-frames rejection, real APNG container structure and exportApng delegation verified.')