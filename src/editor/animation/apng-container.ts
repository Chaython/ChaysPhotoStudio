// Pure APNG container assembly (parity line 210 — APNG container encoding).
// Assembles indexed-pixel frames plus a palette into a complete APNG byte
// stream — PNG signature, IHDR, PLTE, acTL, per-frame fcTL + IDAT/fdAT with
// zlib stored-block (uncompressed deflate) image data and IEND — and parses
// a stream back into frames. Pure data; no canvas, no Blob, no IO.

export interface ApngContainerFrame {
  /** Indexed pixel indices, width*height entries. */
  indices: Uint8Array
  /** Frame delay in milliseconds (stored as delay_num/delay_den 1000). */
  delayMs: number
  /** Dispose op 0..3 (default 0 = none). */
  disposeOp?: number
  /** Blend op 0 (source) or 1 (over); default 0. */
  blendOp?: number
}

export interface ApngContainer {
  width: number
  height: number
  /** Palette as RGB triples. */
  palette: Uint8Array
  frames: ApngContainerFrame[]
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function adler32(bytes: Uint8Array): number {
  let a = 1, b = 0
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

/** Encode a container into APNG bytes; null for invalid dimensions, an
 *  empty frame list, a palette that is not RGB triples or out of range, or a
 *  frame whose index count does not match width*height. */
export function encodeApngContainer(c: ApngContainer, opts: { loopForever?: boolean } = {}): Uint8Array | null {
  const { width, height, palette, frames } = c
  if (!(width > 0 && height > 0) || !Number.isInteger(width) || !Number.isInteger(height)) return null
  if (frames.length === 0) return null
  const entries = palette.length / 3
  if (entries < 1 || entries > 256 || !Number.isInteger(entries)) return null
  for (const f of frames) if (f.indices.length !== width * height) return null
  const out: number[] = []
  for (const b of PNG_SIGNATURE) out.push(b)
  const chunk = (type: string, data: Uint8Array): void => {
    out.push((data.length >>> 24) & 0xff, (data.length >>> 16) & 0xff, (data.length >>> 8) & 0xff, data.length & 0xff)
    for (let i = 0; i < 4; i++) out.push(type.charCodeAt(i))
    for (let i = 0; i < data.length; i++) out.push(data[i])
    const crc = crc32(Uint8Array.from([...type.split('').map(ch => ch.charCodeAt(0)), ...data]))
    out.push((crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff)
  }
  const u32 = (v: number): Uint8Array => Uint8Array.from([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff])
  const u16 = (v: number): Uint8Array => Uint8Array.from([(v >>> 8) & 0xff, v & 0xff])
  chunk('IHDR', new Uint8Array([...u32(width), ...u32(height), 8, 3, 0, 0, 0]))
  chunk('PLTE', palette)
  chunk('acTL', new Uint8Array([...u32(frames.length), ...u32(opts.loopForever === false ? 1 : 0)]))
  let seq = 0
  for (const f of frames) {
    const delay = Number.isFinite(f.delayMs) ? Math.max(0, Math.round(f.delayMs)) : 0
    const dispose = f.disposeOp ?? 0
    const blend = f.blendOp ?? 0
    chunk('fcTL', new Uint8Array([...u32(seq), ...u32(width), ...u32(height), ...u32(0), ...u32(0), ...u16(delay), ...u16(1000), dispose, blend]))
    seq++
    // Raw scanlines: filter byte 0 + width index bytes per row.
    const raw = new Uint8Array(height * (1 + width))
    for (let y = 0; y < height; y++) {
      raw[y * (1 + width)] = 0
      for (let x = 0; x < width; x++) raw[y * (1 + width) + 1 + x] = f.indices[y * width + x]
    }
    // zlib stored blocks: header, one or more stored blocks, adler32.
    const zlib: number[] = [0x78, 0x01]
    for (let off = 0; off < raw.length || off === 0; ) {
      const len = Math.min(65535, raw.length - off)
      const final = off + len >= raw.length
      zlib.push(final ? 1 : 0, len & 0xff, (len >>> 8) & 0xff, (~len) & 0xff, ((~len) >>> 8) & 0xff)
      for (let i = 0; i < len; i++) zlib.push(raw[off + i])
      off += len
      if (len === 0) break
    }
    const ad = adler32(raw)
    zlib.push((ad >>> 24) & 0xff, (ad >>> 16) & 0xff, (ad >>> 8) & 0xff, ad & 0xff)
    const payload = Uint8Array.from(zlib)
    if (seq === 1) chunk('IDAT', payload)
    else chunk('fdAT', new Uint8Array([...u32(seq), ...payload]))
    seq++
  }
  chunk('IEND', new Uint8Array(0))
  return Uint8Array.from(out)
}

export interface ApngContainerFrameOut {
  indices: Uint8Array
  delayMs: number
  disposeOp: number
  blendOp: number
}

/** Parse APNG bytes into frames; null when the signature is missing, the
 *  stream is truncated, or a frame's index count does not match. Only
 *  stored-block (uncompressed) zlib payloads are decoded. */
export function decodeApngContainer(bytes: Uint8Array): { width: number; height: number; frames: ApngContainerFrameOut[] } | null {
  if (bytes.length < 8) return null
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIGNATURE[i]) return null
  let p = 8
  const read = (n: number): Uint8Array | null => {
    if (p + n > bytes.length) return null
    const out = bytes.subarray(p, p + n)
    p += n
    return out
  }
  let width = 0, height = 0
  let seqExpected = 0
  const frames: ApngContainerFrameOut[] = []
  let delayMs = 0, disposeOp = 0, blendOp = 0
  for (;;) {
    const head = read(8)
    if (!head) return null
    const len = (head[0] << 24) | (head[1] << 16) | (head[2] << 8) | head[3]
    const type = String.fromCharCode(head[4], head[5], head[6], head[7])
    const data = read(len)
    if (!data) return null
    if (!read(4)) return null
    if (type === 'IHDR') {
      if (len !== 13) return null
      width = (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]
      height = (data[4] << 24) | (data[5] << 16) | (data[6] << 8) | data[7]
      if (!(width > 0 && height > 0)) return null
    } else if (type === 'fcTL') {
      if (len !== 26) return null
      delayMs = ((data[20] << 8) | data[21]) * 1000 / ((data[22] << 8) | data[23])
      disposeOp = data[24]
      blendOp = data[25]
    } else if (type === 'IDAT' || type === 'fdAT') {
      let payload = data
      if (type === 'fdAT') {
        if (len < 4) return null
        payload = data.subarray(4)
      }
      if (payload.length < 6) return null
      // Stored-block zlib: header, then blocks until BFINAL, then adler32.
      let q = 2
      const raw: number[] = []
      for (;;) {
        if (q + 5 > payload.length) return null
        const final = (payload[q] & 1) === 1
        const blen = payload[q + 1] | (payload[q + 2] << 8)
        if (q + 5 + blen > payload.length) return null
        for (let i = 0; i < blen; i++) raw.push(payload[q + 5 + i])
        q += 5 + blen
        if (final) break
      }
      if (raw.length !== height * (1 + width)) return null
      const indices = new Uint8Array(width * height)
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          indices[y * width + x] = raw[y * (1 + width) + 1 + x]
      frames.push({ indices, delayMs, disposeOp, blendOp })
    } else if (type === 'IEND') {
      break
    }
  }
  if (frames.length === 0) return null
  return { width, height, frames }
}
