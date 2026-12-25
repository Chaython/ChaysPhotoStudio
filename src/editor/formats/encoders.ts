// ============================================================
// Chay's Photo Studio — Image format encoders (TASK 9-a)
// From-scratch encoders for TIFF, BMP, TGA, QOI, PPM and ICO.
// All take tightly packed RGBA (ImageData.data) + dimensions;
// ICO additionally needs a canvas (PNG-encodes each size).
// ============================================================

import { createCanvas, ctx2d, canvasToBlob } from '../utils/canvas'

export type ExportFormatId = 'png' | 'jpeg' | 'webp' | 'pdf' | 'tiff' | 'bmp' | 'tga' | 'qoi' | 'ppm' | 'ico' | 'psd' | 'ora'

// ============================================================
// TIFF — baseline little-endian, RGB + unassociated alpha, strips
// ============================================================

/** TIFF-flavor LZW: MSB-first codes, 9→12 bits, early-change width
 *  increments (TIFF 6.0 spec), ClearCode + dictionary reset when the
 *  table approaches 4096 entries. Flat typed-array dictionary with a
 *  generation stamp so resets never pay a full-table clear. */
export function lzwEncodeTiff(src: Uint8Array | Uint8ClampedArray): Uint8Array {
  // worst case: ~9 output bits per input byte + clear codes
  const out = new Uint8Array(src.length + (src.length >> 3) + 1024)
  let op = 0
  let acc = 0
  let accBits = 0
  // dictionary: (prefixCode << 8 | byte) → (stamp << 12) | code ; 0 = empty
  const table = new Int32Array(4096 * 256)
  const prefix = new Int32Array(4096)
  const suffix = new Uint8Array(4096)
  let next = 258
  let width = 9
  let stamp = 1

  const emit = (code: number) => {
    acc = (acc << width) | code
    accBits += width
    while (accBits >= 8) {
      accBits -= 8
      out[op++] = (acc >>> accBits) & 0xff
    }
  }

  let prefixCode = -1 // empty string
  for (let i = 0; i < src.length; i++) {
    const b = src[i]
    if (prefixCode === -1) {
      prefixCode = b
      continue
    }
    const key = (prefixCode << 8) | b
    const entry = table[key]
    if (entry >= (stamp << 12) && entry < ((stamp + 1) << 12) && entry !== 0) {
      prefixCode = entry & 0xfff
      continue
    }
    // emit the current string, add the new entry
    emit(prefixCode)
    if (next < 4094) {
      table[key] = (stamp << 12) | next
      prefix[next] = prefixCode
      suffix[next] = b
      next++
      // early change (TIFF 6.0 / libtiff): the code width grows right after
      // entry (2^w − 1) is added — emit() runs BEFORE the add, so the bump
      // threshold is 2^w, matching the decoder's read-time transition
      if (next === (1 << width) && width < 12) width++
    } else {
      emit(256) // ClearCode — dictionary reset when the table is nearly full
      next = 258
      width = 9
      stamp++
    }
    prefixCode = b
  }
  if (prefixCode !== -1) emit(prefixCode)
  emit(257) // EOI
  if (accBits > 0) out[op++] = (acc << (8 - accBits)) & 0xff
  return out.subarray(0, op)
}

export interface TiffMetadataOptions {
  resolutionPpi?: number
  xmp?: Uint8Array
  /** Full output ICC profile, embedded as TIFF tag 34675 without pixel conversion. */
  iccProfile?: Uint8Array
}

function writeTiffResolution(out: Uint8Array, offset: number, ppi: number) {
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  const denominator = 1000
  const numerator = Math.max(1, Math.round(Math.max(1, ppi || 72) * denominator))
  view.setUint32(offset, numerator, true)
  view.setUint32(offset + 4, denominator, true)
  view.setUint32(offset + 8, numerator, true)
  view.setUint32(offset + 12, denominator, true)
}

/** baseline little-endian RGBA 8-bit strip TIFF (compression None or LZW) */
export function encodeTiff(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  lzw: boolean,
  meta: TiffMetadataOptions = {},
): Uint8Array {
  const bytesPerRow = width * 4
  const rowsPerStrip = Math.max(1, Math.min(height, Math.floor((1 << 20) / bytesPerRow) || 1))
  const numStrips = Math.ceil(height / rowsPerStrip)

  const strips: (Uint8Array | Uint8ClampedArray)[] = []
  for (let s = 0; s < numStrips; s++) {
    const rows = Math.min(rowsPerStrip, height - s * rowsPerStrip)
    const raw = rgba.subarray(s * rowsPerStrip * bytesPerRow, s * rowsPerStrip * bytesPerRow + rows * bytesPerRow)
    strips.push(lzw ? lzwEncodeTiff(raw) : raw)
  }

  const tags: { tag: number; type: number; count: number }[] = [
    { tag: 256, type: 4, count: 1 },
    { tag: 257, type: 4, count: 1 },
    { tag: 258, type: 3, count: 4 },
    { tag: 259, type: 3, count: 1 },
    { tag: 262, type: 3, count: 1 },
    { tag: 273, type: 4, count: numStrips },
    { tag: 277, type: 3, count: 1 },
    { tag: 278, type: 4, count: 1 },
    { tag: 279, type: 4, count: numStrips },
    { tag: 284, type: 3, count: 1 },
    { tag: 338, type: 3, count: 1 },
  ]
  const hasResolution = Number.isFinite(meta.resolutionPpi) && Number(meta.resolutionPpi) > 0
  if (hasResolution) {
    tags.push({ tag: 282, type: 5, count: 1 }, { tag: 283, type: 5, count: 1 }, { tag: 296, type: 3, count: 1 })
  }
  if (meta.xmp?.length) tags.push({ tag: 700, type: 1, count: meta.xmp.length })
  if (meta.iccProfile?.length) {
    if(meta.iccProfile.length<128||meta.iccProfile.length>1024*1024)
      throw Error('Unsupported ICC profile length')
    tags.push({ tag: 34675, type: 7, count: meta.iccProfile.length })
  }
  tags.sort((a, b) => a.tag - b.tag)

  const ifdOff = 8
  const ifdSize = 2 + tags.length * 12 + 4
  const bitsOff = ifdOff + ifdSize
  const stripOffArr = bitsOff + 8
  const countArr = stripOffArr + 4 * numStrips
  let extra = countArr + 4 * numStrips
  const resolutionOff = hasResolution ? ((extra + 3) & ~3) : 0
  if (hasResolution) extra = resolutionOff + 16
  const xmpOff = meta.xmp?.length ? ((extra + 3) & ~3) : 0
  if (meta.xmp?.length) extra = xmpOff + meta.xmp.length
  const iccOff = meta.iccProfile?.length ? ((extra + 3) & ~3) : 0
  if (meta.iccProfile?.length) extra = iccOff + meta.iccProfile.length
  const dataStart = (extra + 3) & ~3

  const stripOffsets: number[] = []
  let acc = dataStart
  for (const s of strips) { stripOffsets.push(acc); acc += s.length }
  const out = new Uint8Array(acc)
  const view = new DataView(out.buffer)

  out.set([0x49, 0x49], 0)
  view.setUint16(2, 42, true)
  view.setUint32(4, ifdOff, true)
  for (let i = 0; i < 4; i++) view.setUint16(bitsOff + i * 2, 8, true)
  for (let s = 0; s < numStrips; s++) view.setUint32(stripOffArr + s * 4, stripOffsets[s], true)
  for (let s = 0; s < numStrips; s++) view.setUint32(countArr + s * 4, strips[s].length, true)
  if (hasResolution) writeTiffResolution(out, resolutionOff, Number(meta.resolutionPpi))
  if (meta.xmp?.length) out.set(meta.xmp, xmpOff)
  if (meta.iccProfile?.length) out.set(meta.iccProfile, iccOff)

  view.setUint16(ifdOff, tags.length, true)
  let e = ifdOff + 2
  for (const t of tags) {
    view.setUint16(e, t.tag, true)
    view.setUint16(e + 2, t.type, true)
    view.setUint32(e + 4, t.count, true)
    const field = e + 8
    switch (t.tag) {
      case 256: view.setUint32(field, width, true); break
      case 257: view.setUint32(field, height, true); break
      case 258: view.setUint32(field, bitsOff, true); break
      case 259: view.setUint16(field, lzw ? 5 : 1, true); break
      case 262: view.setUint16(field, 2, true); break
      case 273: view.setUint32(field, numStrips > 1 ? stripOffArr : stripOffsets[0] ?? 0, true); break
      case 277: view.setUint16(field, 4, true); break
      case 278: view.setUint32(field, rowsPerStrip, true); break
      case 279: view.setUint32(field, numStrips > 1 ? countArr : strips[0]?.length ?? 0, true); break
      case 282: view.setUint32(field, resolutionOff, true); break
      case 283: view.setUint32(field, resolutionOff + 8, true); break
      case 284: view.setUint16(field, 1, true); break
      case 296: view.setUint16(field, 2, true); break
      case 338: view.setUint16(field, 2, true); break
      case 700: view.setUint32(field, xmpOff, true); break
      case 34675: view.setUint32(field, iccOff, true); break
    }
    e += 12
  }
  view.setUint32(e, 0, true)

  let o = dataStart
  for (const s of strips) { out.set(s, o); o += s.length }
  return out
}


/** 16-bit/channel RGBA TIFF. Input may be normalized floats (0..1)
 * from Float16 Canvas, or native Uint16Array LibRaw samples (0..65535).
 * Preserve integer values exactly instead of round-tripping via 8-bit Canvas. */
export function encodeTiff16(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  lzw: boolean,
  meta: TiffMetadataOptions = {},
): Uint8Array {
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||
    rgba.length!==width*height*4)throw Error('Invalid 16-bit TIFF sample dimensions')
  const integerSamples=rgba instanceof Uint16Array
  const samplesPerPixel = 4
  const bytesPerRow = width * samplesPerPixel * 2
  const rowsPerStrip = Math.max(1, Math.min(height, Math.floor((1 << 20) / bytesPerRow) || 1))
  const numStrips = Math.ceil(height / rowsPerStrip)
  const strips: Uint8Array[] = []
  for (let s = 0; s < numStrips; s++) {
    const y0 = s * rowsPerStrip
    const rows = Math.min(rowsPerStrip, height - y0)
    const raw = new Uint8Array(rows * bytesPerRow)
    const view = new DataView(raw.buffer)
    let o = 0
    const start = y0 * width * 4
    const end = start + rows * width * 4
    for (let i = start; i < end; i++) {
      if(integerSamples){
        view.setUint16(o,rgba[i],true)
      }else{
        const sample = Math.max(0, Math.min(1, Number(rgba[i]) || 0))
        view.setUint16(o, Math.round(sample * 65535), true)
      }
      o += 2
    }
    strips.push(lzw ? lzwEncodeTiff(raw) : raw)
  }

  const tags: { tag: number; type: number; count: number }[] = [
    { tag: 256, type: 4, count: 1 },
    { tag: 257, type: 4, count: 1 },
    { tag: 258, type: 3, count: 4 },
    { tag: 259, type: 3, count: 1 },
    { tag: 262, type: 3, count: 1 },
    { tag: 273, type: 4, count: numStrips },
    { tag: 277, type: 3, count: 1 },
    { tag: 278, type: 4, count: 1 },
    { tag: 279, type: 4, count: numStrips },
    { tag: 284, type: 3, count: 1 },
    { tag: 338, type: 3, count: 1 },
  ]
  const hasResolution = Number.isFinite(meta.resolutionPpi) && Number(meta.resolutionPpi) > 0
  if (hasResolution) {
    tags.push({ tag: 282, type: 5, count: 1 }, { tag: 283, type: 5, count: 1 }, { tag: 296, type: 3, count: 1 })
  }
  if (meta.xmp?.length) tags.push({ tag: 700, type: 1, count: meta.xmp.length })
  if (meta.iccProfile?.length) {
    if(meta.iccProfile.length<128||meta.iccProfile.length>1024*1024)
      throw Error('Unsupported ICC profile length')
    tags.push({ tag: 34675, type: 7, count: meta.iccProfile.length })
  }
  tags.sort((a, b) => a.tag - b.tag)

  const ifdOff = 8
  const ifdSize = 2 + tags.length * 12 + 4
  const bitsOff = ifdOff + ifdSize
  const stripOffArr = bitsOff + 8
  const countArr = stripOffArr + 4 * numStrips
  let extra = countArr + 4 * numStrips
  const resolutionOff = hasResolution ? ((extra + 3) & ~3) : 0
  if (hasResolution) extra = resolutionOff + 16
  const xmpOff = meta.xmp?.length ? ((extra + 3) & ~3) : 0
  if (meta.xmp?.length) extra = xmpOff + meta.xmp.length
  const iccOff = meta.iccProfile?.length ? ((extra + 3) & ~3) : 0
  if (meta.iccProfile?.length) extra = iccOff + meta.iccProfile.length
  const dataStart = (extra + 3) & ~3
  const stripOffsets: number[] = []
  let acc = dataStart
  for (const strip of strips) { stripOffsets.push(acc); acc += strip.length }

  const out = new Uint8Array(acc)
  const view = new DataView(out.buffer)
  out.set([0x49, 0x49], 0)
  view.setUint16(2, 42, true)
  view.setUint32(4, ifdOff, true)
  for (let i = 0; i < 4; i++) view.setUint16(bitsOff + i * 2, 16, true)
  for (let s = 0; s < numStrips; s++) {
    view.setUint32(stripOffArr + s * 4, stripOffsets[s], true)
    view.setUint32(countArr + s * 4, strips[s].length, true)
  }
  if (hasResolution) writeTiffResolution(out, resolutionOff, Number(meta.resolutionPpi))
  if (meta.xmp?.length) out.set(meta.xmp, xmpOff)
  if (meta.iccProfile?.length) out.set(meta.iccProfile, iccOff)

  view.setUint16(ifdOff, tags.length, true)
  let e = ifdOff + 2
  for (const t of tags) {
    view.setUint16(e, t.tag, true)
    view.setUint16(e + 2, t.type, true)
    view.setUint32(e + 4, t.count, true)
    const field = e + 8
    switch (t.tag) {
      case 256: view.setUint32(field, width, true); break
      case 257: view.setUint32(field, height, true); break
      case 258: view.setUint32(field, bitsOff, true); break
      case 259: view.setUint16(field, lzw ? 5 : 1, true); break
      case 262: view.setUint16(field, 2, true); break
      case 273: view.setUint32(field, numStrips > 1 ? stripOffArr : stripOffsets[0] ?? 0, true); break
      case 277: view.setUint16(field, 4, true); break
      case 278: view.setUint32(field, rowsPerStrip, true); break
      case 279: view.setUint32(field, numStrips > 1 ? countArr : strips[0]?.length ?? 0, true); break
      case 282: view.setUint32(field, resolutionOff, true); break
      case 283: view.setUint32(field, resolutionOff + 8, true); break
      case 284: view.setUint16(field, 1, true); break
      case 296: view.setUint16(field, 2, true); break
      case 338: view.setUint16(field, 2, true); break
      case 700: view.setUint32(field, xmpOff, true); break
      case 34675: view.setUint32(field, iccOff, true); break
    }
    e += 12
  }
  view.setUint32(e, 0, true)
  let o = dataStart
  for (const strip of strips) { out.set(strip, o); o += strip.length }
  return out
}

// ============================================================
// BMP — 24-bit BGR (flattened) or 32-bit BGRA, bottom-up
// ============================================================

export function encodeBmp(
  rgba: Uint8ClampedArray, width: number, height: number,
  opts: { keepAlpha?: boolean; bg?: [number, number, number] } = {},
): Uint8Array {
  const withAlpha = (opts.keepAlpha !== false) && hasAlphaChannel(rgba)
  if (!withAlpha) {
    const [br, bgc, bb] = opts.bg ?? [255, 255, 255]
    const rowBytes = ((width * 3 + 3) >> 2) << 2
    const dataSize = rowBytes * height
    const out = new Uint8Array(54 + dataSize)
    const view = new DataView(out.buffer)
    out.set([0x42, 0x4d], 0)
    view.setUint32(2, 54 + dataSize, true)
    view.setUint32(10, 54, true)
    view.setUint32(14, 40, true)
    view.setInt32(18, width, true)
    view.setInt32(22, height, true)
    view.setUint16(26, 1, true)
    view.setUint16(28, 24, true)
    view.setUint32(34, dataSize, true)
    for (let y = 0; y < height; y++) {
      const src = (height - 1 - y) * width * 4
      const dst = 54 + y * rowBytes
      for (let x = 0; x < width; x++) {
        const o = src + x * 4
        const a = rgba[o + 3] / 255
        out[dst + x * 3] = Math.round(rgba[o + 2] * a + bb * (1 - a))
        out[dst + x * 3 + 1] = Math.round(rgba[o + 1] * a + bgc * (1 - a))
        out[dst + x * 3 + 2] = Math.round(rgba[o] * a + br * (1 - a))
      }
    }
    return out
  }
  // 32-bit BGRA
  const dataSize = width * height * 4
  const out = new Uint8Array(54 + dataSize)
  const view = new DataView(out.buffer)
  out.set([0x42, 0x4d], 0)
  view.setUint32(2, 54 + dataSize, true)
  view.setUint32(10, 54, true)
  view.setUint32(14, 40, true)
  view.setInt32(18, width, true)
  view.setInt32(22, height, true)
  view.setUint16(26, 1, true)
  view.setUint16(28, 32, true)
  view.setUint32(34, dataSize, true)
  const rowBytes = width * 4
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * rowBytes
    const dst = 54 + y * rowBytes
    for (let x = 0; x < width; x++) {
      const o = src + x * 4
      out[dst + x * 4] = rgba[o + 2]
      out[dst + x * 4 + 1] = rgba[o + 1]
      out[dst + x * 4 + 2] = rgba[o]
      out[dst + x * 4 + 3] = rgba[o + 3]
    }
  }
  return out
}

function hasAlphaChannel(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 255) return true
  return false
}

// ============================================================
// TGA — 24/32-bit, optional RLE, bottom-left origin
// ============================================================

export function encodeTga(
  rgba: Uint8ClampedArray, width: number, height: number,
  opts: { rle?: boolean; keepAlpha?: boolean; bg?: [number, number, number] } = {},
): Uint8Array {
  const withAlpha = (opts.keepAlpha !== false) && hasAlphaChannel(rgba)
  const bpp = withAlpha ? 32 : 24
  const bytesPP = bpp >> 3
  const useRle = opts.rle !== false

  // build bottom-up BGR(A) pixel buffer
  const pixels = new Uint8Array(width * height * bytesPP)
  const bg = opts.bg ?? [255, 255, 255]
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4
    const dst = y * width * bytesPP
    for (let x = 0; x < width; x++) {
      const o = src + x * 4
      const p = dst + x * bytesPP
      if (withAlpha) {
        pixels[p] = rgba[o + 2]
        pixels[p + 1] = rgba[o + 1]
        pixels[p + 2] = rgba[o]
        pixels[p + 3] = rgba[o + 3]
      } else {
        const a = rgba[o + 3] / 255
        pixels[p] = Math.round(rgba[o + 2] * a + bg[2] * (1 - a))
        pixels[p + 1] = Math.round(rgba[o + 1] * a + bg[1] * (1 - a))
        pixels[p + 2] = Math.round(rgba[o] * a + bg[0] * (1 - a))
      }
    }
  }

  const rle = useRle ? tgaRleEncode(pixels, width, height, bytesPP) : pixels
  // header: 18 bytes (TGA is little-endian)
  const out = new Uint8Array(18 + rle.length)
  const view = new DataView(out.buffer)
  out[2] = useRle ? 10 : 2   // image type: RLE / uncompressed true-color
  view.setUint16(12, width, true)
  view.setUint16(14, height, true)
  out[16] = bpp
  // image descriptor: alpha depth (bits 0-3) + origin bits; bottom-left origin
  out[17] = withAlpha ? 0x08 : 0x00
  out.set(rle, 18)
  return out
}

/** per-scanline RLE packets (raw + run, max 128 pixels each) */
function tgaRleEncode(pixels: Uint8Array, width: number, height: number, bytesPP: number): Uint8Array {
  const chunks: Uint8Array[] = []
  const rowBytes = width * bytesPP
  for (let y = 0; y < height; y++) {
    const row = y * rowBytes
    let x = 0
    while (x < width) {
      // find a run at x
      let run = 1
      while (x + run < width && run < 128) {
        let same = true
        for (let j = 0; j < bytesPP; j++) {
          if (pixels[row + (x + run) * bytesPP + j] !== pixels[row + x * bytesPP + j]) { same = false; break }
        }
        if (!same) break
        run++
      }
      if (run >= 2) {
        const pkt = new Uint8Array(2 + bytesPP)
        pkt[0] = 0x80 | (run - 1)
        for (let j = 0; j < bytesPP; j++) pkt[1 + j] = pixels[row + x * bytesPP + j]
        chunks.push(pkt)
        x += run
      } else {
        // raw packet — extend until a 2-pixel run appears or 128 reached
        const start = x
        x++
        while (x < width && x - start < 128) {
          if (x + 1 < width) {
            let same = true
            for (let j = 0; j < bytesPP; j++) {
              if (pixels[row + x * bytesPP + j] !== pixels[row + (x + 1) * bytesPP + j]) { same = false; break }
            }
            if (same) break
          }
          x++
        }
        const cnt = x - start
        const pkt = new Uint8Array(1 + cnt * bytesPP)
        pkt[0] = cnt - 1
        for (let i = 0; i < cnt; i++) {
          for (let j = 0; j < bytesPP; j++) pkt[1 + i * bytesPP + j] = pixels[row + (start + i) * bytesPP + j]
        }
        chunks.push(pkt)
      }
    }
  }
  let total = 0
  for (const c of chunks) total += c.length
  const out = new Uint8Array(total)
  let o = 0
  for (const c of chunks) { out.set(c, o); o += c.length }
  return out
}

// ============================================================
// QOI — full encoder (index, run, diff, luma, rgb, rgba)
// ============================================================

export function encodeQoi(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const n = width * height
  const out = new Uint8Array(14 + n * 5 + 8) // generous upper bound
  const view = new DataView(out.buffer)
  out.set([0x71, 0x6f, 0x69, 0x66], 0) // 'qoif'
  view.setUint32(4, width)
  view.setUint32(8, height)
  out[12] = 4 // channels
  out[13] = 0 // sRGB with linear alpha

  const index = new Uint8Array(64 * 4)
  let prevR = 0, prevG = 0, prevB = 0, prevA = 255
  let op = 14
  let run = 0
  for (let i = 0; i < n; i++) {
    const px = i * 4
    const r = rgba[px], g = rgba[px + 1], b = rgba[px + 2], a = rgba[px + 3]
    if (r === prevR && g === prevG && b === prevB && a === prevA) {
      run++
      if (run === 62 || i === n - 1) {
        out[op++] = 0xc0 | (run - 1)
        run = 0
      }
    } else {
      if (run > 0) {
        out[op++] = 0xc0 | (run - 1)
        run = 0
      }
      const hash = (r * 3 + g * 5 + b * 7 + a * 11) % 64
      if (index[hash * 4] === r && index[hash * 4 + 1] === g && index[hash * 4 + 2] === b && index[hash * 4 + 3] === a) {
        out[op++] = hash
      } else {
        index[hash * 4] = r; index[hash * 4 + 1] = g; index[hash * 4 + 2] = b; index[hash * 4 + 3] = a
        const dr = r - prevR, dg = g - prevG, db = b - prevB
        if (a === prevA && dr > -3 && dr < 2 && dg > -3 && dg < 2 && db > -3 && db < 2) {
          out[op++] = 0x40 | ((dr + 2) << 4) | ((dg + 2) << 2) | (db + 2)
        } else if (a === prevA && dg > -33 && dg < 32 && dr - dg > -9 && dr - dg < 8 && db - dg > -9 && db - dg < 8) {
          out[op++] = 0x80 | (dg + 32)
          out[op++] = ((dr - dg + 8) << 4) | (db - dg + 8)
        } else if (a === prevA) {
          out[op++] = 0xfe
          out[op++] = r; out[op++] = g; out[op++] = b
        } else {
          out[op++] = 0xff
          out[op++] = r; out[op++] = g; out[op++] = b; out[op++] = a
        }
      }
      prevR = r; prevG = g; prevB = b; prevA = a
    }
  }
  if (run > 0) out[op++] = 0xc0 | (run - 1)
  // end marker
  out.fill(0, op, op + 7)
  out[op + 7] = 1
  op += 8
  return out.subarray(0, op)
}

// ============================================================
// PNG — signature, IHDR, optional iCCP, IDAT (stored deflate), IEND
// A minimal from-scratch writer: the browser encoder (canvasToBlob) cannot
// carry an ICC profile, so PNG export needs its own writer to embed iCCP.
// Stored (uncompressed) deflate blocks keep this dependency-free and valid
// for every inflate implementation (browsers, Node). No pixel conversion.
// ============================================================

export interface PngEncodeOptions {
  /** Embed the profile as PNG iCCP (compression method 0) without pixel conversion. */
  iccProfile?: Uint8Array
}

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// CRC-32 (IEEE, reflected polynomial 0xEDB88320)
const crcTable: Uint32Array = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    table[n] = c >>> 0
  }
  return table
})()
function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function adler32(data: Uint8Array): number {
  let a = 1, b = 0
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521
    b = (b + a) % 65521
  }
  return (b << 16) | a
}

/** Raw deflate (stored blocks only, no zlib header / Adler-32 trailer),
 *  which is what PNG IDAT and iCCP carry. BTYPE=00 stored blocks are decodable
 *  by every inflate implementation. No pixel conversion. */
function rawDeflateStored(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = []
  for (let o = 0; o < data.length; o += 65535) {
    const chunk = data.subarray(o, Math.min(o + 65535, data.length))
    const finalBlock = o + chunk.length >= data.length
    const block = new Uint8Array(5 + chunk.length)
    block[0] = finalBlock ? 0x01 : 0x00        // BFINAL + BTYPE=00 (stored)
    new DataView(block.buffer, block.byteOffset + 1, 2).setUint16(0, chunk.length, true)
    new DataView(block.buffer, block.byteOffset + 3, 2).setUint16(0, (~chunk.length) & 0xffff, true)
    block.set(chunk, 5)
    parts.push(block)
  }
  let total = 0
  for (const p of parts) total += p.length
  const out = new Uint8Array(total)
  let k = 0
  for (const p of parts) { out.set(p, k); k += p.length }
  return out
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type)
  const crcInput = new Uint8Array(typeBytes.length + data.length)
  crcInput.set(typeBytes, 0)
  crcInput.set(data, typeBytes.length)
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length, false)
  out.set(typeBytes, 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(crcInput), false)
  return out
}

/** Minimal PNG (8-bit RGBA, non-interlaced, filter none per row). */
export function encodePng(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: PngEncodeOptions = {},
): Uint8Array {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 ||
    width > 0xffff || height > 0xffff || !rgba || rgba.length < width * height * 4)
    throw Error('Invalid PNG dimensions')
  const ihdr = new Uint8Array(13)
  const iv = new DataView(ihdr.buffer)
  iv.setUint32(0, width, false)
  iv.setUint32(4, height, false)
  ihdr[8] = 8   // bit depth
  ihdr[9] = 6   // color type: RGBA
  ihdr[10] = 0  // compression method: deflate
  ihdr[11] = 0  // filter method
  ihdr[12] = 0  // interlace: none

  // One scanline per row, each starting with filter byte 0 (none).
  const rowBytes = width * 4
  const scan = new Uint8Array(height * (1 + rowBytes))
  let p = 0
  for (let y = 0; y < height; y++) {
    scan[p++] = 0
    scan.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), p)
    p += rowBytes
  }
  const idat = rawDeflateStored(scan)

  const chunks: Uint8Array[] = [pngChunk('IHDR', ihdr)]
  if (opts.iccProfile?.length) {
    if (opts.iccProfile.length < 128 || opts.iccProfile.length > 1024 * 1024)
      throw Error('Unsupported ICC profile length')
    const name = new TextEncoder().encode("Chay's Photo Studio")
    const compressed = rawDeflateStored(opts.iccProfile)
    const iccp = new Uint8Array(name.length + 1 + 1 + compressed.length)
    iccp.set(name, 0)
    iccp[name.length] = 0                       // null separator
    iccp[name.length + 1] = 0                   // compression method 0 (deflate)
    iccp.set(compressed, name.length + 2)
    chunks.push(pngChunk('iCCP', iccp))
  }
  chunks.push(pngChunk('IDAT', idat))
  chunks.push(pngChunk('IEND', new Uint8Array(0)))

  let total = PNG_SIGNATURE.length
  for (const c of chunks) total += c.length
  const out = new Uint8Array(total)
  out.set(PNG_SIGNATURE, 0)
  let o = PNG_SIGNATURE.length
  for (const c of chunks) { out.set(c, o); o += c.length }
  return out
}

// ============================================================
// PPM — P6 binary RGB (alpha flattened)
// ============================================================

export function encodePpm(rgba: Uint8ClampedArray, width: number, height: number, bg: [number, number, number]): Uint8Array {
  const header = new TextEncoder().encode(`P6\n${width} ${height}\n255\n`)
  const out = new Uint8Array(header.length + width * height * 3)
  out.set(header, 0)
  let o = header.length
  for (let i = 0; i < width * height; i++) {
    const p = i * 4
    const a = rgba[p + 3] / 255
    out[o++] = Math.round(rgba[p] * a + bg[0] * (1 - a))
    out[o++] = Math.round(rgba[p + 1] * a + bg[1] * (1 - a))
    out[o++] = Math.round(rgba[p + 2] * a + bg[2] * (1 - a))
  }
  return out
}

// ============================================================
// ICO — multi-size Windows icon (each entry PNG-encoded)
// ============================================================

export const ICO_SIZE_POOL = [16, 24, 32, 48, 64, 128, 256]

export async function encodeIco(canvas: HTMLCanvasElement, sizes?: number[]): Promise<Uint8Array> {
  const pool = (sizes?.length ? sizes : ICO_SIZE_POOL)
    .filter(s => ICO_SIZE_POOL.includes(s) && s <= Math.min(canvas.width, canvas.height))
  const useSizes = pool.length ? [...new Set(pool)].sort((a, b) => a - b) : [Math.min(16, canvas.width, canvas.height) || 1]
  const pngs: Uint8Array[] = []
  for (const s of useSizes) {
    const c = createCanvas(s, s)
    const ctx = ctx2d(c)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, s, s)
    const blob = await canvasToBlob(c, 'image/png')
    pngs.push(new Uint8Array(await blob.arrayBuffer()))
  }
  const headerSize = 6 + useSizes.length * 16
  let total = headerSize
  for (const p of pngs) total += p.length
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint16(0, 0, true)     // reserved
  view.setUint16(2, 1, true)     // type: icon
  view.setUint16(4, useSizes.length, true)
  let offset = headerSize
  for (let i = 0; i < useSizes.length; i++) {
    const e = 6 + i * 16
    out[e] = useSizes[i] >= 256 ? 0 : useSizes[i]        // width (0 = 256)
    out[e + 1] = useSizes[i] >= 256 ? 0 : useSizes[i]    // height
    out[e + 2] = 0                                        // color count
    out[e + 3] = 0                                        // reserved
    view.setUint16(e + 4, 1, true)                        // planes
    view.setUint16(e + 6, 32, true)                       // bit count
    view.setUint32(e + 8, pngs[i].length, true)           // bytes in resource
    view.setUint32(e + 12, offset, true)                  // image offset
    out.set(pngs[i], offset)
    offset += pngs[i].length
  }
  return out
}
