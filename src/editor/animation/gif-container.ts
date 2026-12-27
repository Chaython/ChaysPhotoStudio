// Pure GIF89a container assembly (parity line 210 — full GIF/APNG container
// encoding). Assembles indexed-pixel frames plus a palette into a complete
// GIF89a byte stream — header, logical screen descriptor with global colour
// table, optional NETSCAPE2.0 loop extension, per-frame graphic control and
// image descriptors, LZW-compressed image data via the pure GIF LZW codec —
// and parses a stream back into frames. Pure data; no canvas, no Blob, no IO.
import { lzwEncodeGif, lzwDecodeGif } from './gif-lzw'

export interface GifContainerFrame {
  /** Indexed pixel indices, width*height entries. */
  indices: Uint8Array
  /** Frame delay in milliseconds (stored as GIF centiseconds, rounded). */
  delayMs: number
  /** Palette index treated as transparent for this frame; absent/-1 = none. */
  transparentIndex?: number
}

export interface GifContainer {
  width: number
  height: number
  /** Palette as RGB triples; padded to the next power of two on write. */
  palette: Uint8Array
  frames: GifContainerFrame[]
}

/** Encode a container into GIF89a bytes; null for invalid dimensions, an
 *  empty frame list, a palette that is not RGB triples or out of range, or a
 *  frame whose index count does not match width*height. */
export function encodeGifContainer(c: GifContainer, opts: { loopForever?: boolean } = {}): Uint8Array | null {
  const { width, height, palette, frames } = c
  if (!(width > 0 && height > 0) || !Number.isInteger(width) || !Number.isInteger(height)) return null
  if (frames.length === 0) return null
  const entries = palette.length / 3
  if (entries < 2 || entries > 256 || !Number.isInteger(entries)) return null
  for (const f of frames) {
    if (f.indices.length !== width * height) return null
    if (f.transparentIndex !== undefined && (f.transparentIndex < 0 || f.transparentIndex >= entries)) return null
  }
  let tableSize = 2
  while (tableSize < entries) tableSize *= 2
  const sizeBits = Math.log2(tableSize)
  const out: number[] = []
  for (const ch of 'GIF89a') out.push(ch.charCodeAt(0))
  out.push(width & 0xff, (width >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff)
  out.push(0x80 | (sizeBits - 1), 0, 0)
  for (let i = 0; i < palette.length; i++) out.push(palette[i])
  for (let i = palette.length; i < tableSize * 3; i++) out.push(0)
  if (opts.loopForever) {
    out.push(0x21, 0xff, 0x0b)
    for (const ch of 'NETSCAPE2.0') out.push(ch.charCodeAt(0))
    out.push(0x03, 0x01, 0x00, 0x00, 0x00)
  }
  for (const f of frames) {
    const centis = Number.isFinite(f.delayMs) ? Math.max(0, Math.round(f.delayMs / 10)) : 0
    const transparent = f.transparentIndex !== undefined && f.transparentIndex >= 0
    out.push(0x21, 0xf9, 0x04)
    out.push(transparent ? 0x01 : 0x00, centis & 0xff, (centis >> 8) & 0xff)
    out.push(transparent ? f.transparentIndex! : 0, 0x00)
    out.push(0x2c, 0, 0, 0, 0, width & 0xff, (width >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff, 0x00)
    out.push(0x08)
    const data = lzwEncodeGif(f.indices)
    for (let i = 0; i < data.length;) {
      const len = Math.min(255, data.length - i)
      out.push(len)
      for (let j = 0; j < len; j++) out.push(data[i + j])
      i += len
    }
    out.push(0x00)
  }
  out.push(0x3b)
  return Uint8Array.from(out)
}

export interface GifContainerFrameOut {
  indices: Uint8Array
  delayMs: number
  transparentIndex: number | null
}

/** Parse GIF89a bytes into frames; null when the header/trailer are missing
 *  or the stream is truncated. Extensions (incl. NETSCAPE2.0) and local
 *  colour tables are skipped; only image descriptors yield frames. */
export function decodeGifContainer(bytes: Uint8Array): { width: number; height: number; frames: GifContainerFrameOut[] } | null {
  const head = bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38
  if (!head) return null
  let p = 6
  const read = (n: number): Uint8Array | null => {
    if (p + n > bytes.length) return null
    const out = bytes.subarray(p, p + n)
    p += n
    return out
  }
  const lsd = read(7)
  if (!lsd) return null
  const width = lsd[0] | (lsd[1] << 8)
  const height = lsd[2] | (lsd[3] << 8)
  if (!(width > 0 && height > 0)) return null
  const global = (lsd[4] & 0x80) !== 0
  const tableSize = global ? 1 << ((lsd[4] & 0x07) + 1) : 0
  if (tableSize && !read(tableSize * 3)) return null
  const frames: GifContainerFrameOut[] = []
  let delayMs = 0
  let transparent: number | null = null
  for (;;) {
    const tag = read(1)
    if (!tag) return null
    const b = tag[0]
    if (b === 0x3b) break
    if (b === 0x21) {
      const label = read(1)
      if (!label) return null
      if (label[0] === 0xf9) {
        const size = read(1)
        if (!size || size[0] !== 4) return null
        const gce = read(4)
        if (!gce) return null
        delayMs = (gce[1] | (gce[2] << 8)) * 10
        transparent = (gce[0] & 0x01) ? gce[3] : null
      } else if (label[0] === 0xff) {
        // Application extension: block-size byte + that many identifier bytes.
        const size = read(1)
        if (!size) return null
        if (!read(size[0])) return null
      }
      for (;;) {
        const len = read(1)
        if (!len) return null
        if (len[0] === 0) break
        if (!read(len[0])) return null
      }
      continue
    }
    if (b === 0x2c) {
      const desc = read(9)
      if (!desc) return null
      const local = (desc[9 - 1] & 0x80) !== 0
      const localSize = local ? 1 << ((desc[9 - 1] & 0x07) + 1) : 0
      if (localSize && !read(localSize * 3)) return null
      const minCode = read(1)
      if (!minCode) return null
      const chunks: Uint8Array[] = []
      for (;;) {
        const len = read(1)
        if (!len) return null
        if (len[0] === 0) break
        const chunk = read(len[0])
        if (!chunk) return null
        chunks.push(chunk)
      }
      const total = chunks.reduce((n, c) => n + c.length, 0)
      const data = new Uint8Array(total)
      let off = 0
      for (const c of chunks) { data.set(c, off); off += c.length }
      const indices = lzwDecodeGif(data)
      if (indices.length !== width * height) return null
      frames.push({ indices, delayMs, transparentIndex: transparent })
      continue
    }
    return null
  }
  return { width, height, frames }
}
