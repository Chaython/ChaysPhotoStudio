// Headless validation of lzwEncodeTiff in src/editor/formats/encoders.ts — the
// TIFF LZW compressor (early code-width change, 9-bit start, Clear 256, EOI 257).
// The matching decoder is not exported, so this test replicates lzwDecodeCore
// (early=true) from decoders.ts and round-trips encoded output back to source.
import assert from 'node:assert/strict'
import { lzwEncodeTiff } from '../src/editor/formats/encoders'

// Replica of decoders.ts lzwDecodeCore(src, outLen, early=true).
function lzwDecodeEarly(src: Uint8Array, outLen: number): Uint8Array {
  const out = new Uint8Array(outLen)
  const prefix = new Int32Array(4096)
  const suffix = new Uint8Array(4096)
  const first = new Uint8Array(4096)
  for (let i = 0; i < 256; i++) { suffix[i] = i; first[i] = i; prefix[i] = -1 }
  const stack = new Uint8Array(4096)
  let width = 9, next = 258, prev = -1, op = 0, bytePos = 0, cur = 0, curBits = 0
  const srcLen = src.length
  for (;;) {
    while (curBits < width) {
      if (bytePos >= srcLen) return out
      cur = (cur << 8) | src[bytePos++]
      curBits += 8
    }
    curBits -= width
    const code = (cur >>> curBits) & ((1 << width) - 1)
    if (code === 257) return out
    if (code === 256) { width = 9; next = 258; prev = -1; continue }
    if (prev === -1) { out[op++] = code; prev = code; continue }
    if (code > next) throw new Error('LZW: invalid code')
    if (next < 4096) {
      const headFirst = code < next ? first[code] : first[prev]
      prefix[next] = prev
      suffix[next] = headFirst
      first[next] = first[prev]
      next++
      if (next === (1 << width) - 1 && width < 12) width++
    }
    let sp = 0, c = code
    while (c >= 258) { stack[sp++] = suffix[c]; c = prefix[c] }
    stack[sp++] = c
    while (sp > 0) out[op++] = stack[--sp]
    prev = code
  }
}

const roundTrip = (src: Uint8Array) => {
  const encoded = lzwEncodeTiff(src)
  return lzwDecodeEarly(encoded, src.length)
}

// A uniform run compresses and decodes back exactly.
{
  const src = new Uint8Array(512).fill(0x41)
  const decoded = roundTrip(src)
  assert.deepStrictEqual(Array.from(decoded), Array.from(src), 'uniform run round-trips')
  assert.ok(lzwEncodeTiff(src).length < src.length, 'uniform run compresses')
}

// A repeating gradient round-trips exactly.
{
  const src = new Uint8Array(300)
  for (let i = 0; i < src.length; i++) src[i] = i % 256
  assert.deepStrictEqual(Array.from(roundTrip(src)), Array.from(src), 'gradient round-trips')
}

// Deterministic: the same input always produces the same encoding.
{
  const src = new Uint8Array(200)
  for (let i = 0; i < src.length; i++) src[i] = (i * 7 + 3) & 0xff
  assert.deepStrictEqual(Array.from(lzwEncodeTiff(src)), Array.from(lzwEncodeTiff(src)), 'encoding is deterministic')
  assert.deepStrictEqual(Array.from(roundTrip(src)), Array.from(src), 'patterned data round-trips')
}

console.log('formats: lzwEncodeTiff round-trips (uniform/gradient/patterned), compresses runs, and is deterministic — verified against a replicated early-change decoder.')