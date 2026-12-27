// Pure animated WebP ANMF container assembly (closes the "ANMF container
// encoder is not implemented" gap in the animation plugin). Assembles
// per-frame compressed image payloads into a RIFF/WEBP container — ANIM
// (loop count + background) plus one ANMF frame-control chunk per frame
// followed by its image chunk (VP8L/VP8/ALPH), chunks padded to even sizes
// — and parses a container back into frames. Every frame carries its own
// ANMF so all hold times stay in-container. Pure data; no canvas, no IO.

export type WebpFrameKind = 'VP8L' | 'VP8' | 'ALPH'

export interface WebpAnmfFrame {
  /** Compressed image payload (VP8L/VP8 bytes, or ALPH plane bytes). */
  payload: Uint8Array
  kind: WebpFrameKind
  /** Frame hold time in milliseconds. */
  durationMs: number
  /** Blend flag (ANMF flags bit 0). */
  blend?: boolean
  /** Dispose flag (ANMF flags bit 1). */
  dispose?: boolean
  /** Frame offset within the canvas; default 0,0. */
  x?: number
  y?: number
}

export interface WebpAnmfOptions {
  width: number
  height: number
  /** Loop count; 0 = forever (default 0). */
  loopCount?: number
  /** Background RGBA; default transparent black. */
  background?: [number, number, number, number]
}

export interface WebpAnmfFrameOut {
  payload: Uint8Array
  kind: WebpFrameKind
  durationMs: number
  blend: boolean
  dispose: boolean
  x: number
  y: number
}

const fourcc = (bytes: Uint8Array, at: number): string =>
  String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3])

/** Encode frames into an animated WebP container; null for invalid
 *  dimensions, an empty frame list, an empty payload or a negative hold
 *  time. */
export function encodeAnimatedWebP(frames: readonly WebpAnmfFrame[], opts: WebpAnmfOptions): Uint8Array | null {
  const { width, height } = opts
  if (!(width > 0 && height > 0) || !Number.isInteger(width) || !Number.isInteger(height)) return null
  if (frames.length === 0) return null
  for (const f of frames) {
    if (f.payload.length === 0) return null
    if (!(f.durationMs >= 0) || !Number.isFinite(f.durationMs)) return null
    if (f.kind !== 'VP8L' && f.kind !== 'VP8' && f.kind !== 'ALPH') return null
  }
  const loopCount = opts.loopCount ?? 0
  const bg = opts.background ?? [0, 0, 0, 0]
  interface Chunk { fourcc: string; data: Uint8Array }
  const chunks: Chunk[] = [{
    fourcc: 'ANIM',
    data: Uint8Array.from([bg[0], bg[1], bg[2], bg[3], loopCount & 0xff, (loopCount >> 8) & 0xff]),
  }]
  for (const f of frames) {
    const x = f.x ?? 0, y = f.y ?? 0
    const d = Math.max(0, Math.round(f.durationMs))
    let flags = 0
    if (f.blend) flags |= 1
    if (f.dispose) flags |= 2
    chunks.push({
      fourcc: 'ANMF',
      data: Uint8Array.from([
        x & 0xff, (x >> 8) & 0xff, y & 0xff, (y >> 8) & 0xff,
        width & 0xff, (width >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff,
        d & 0xff, (d >>> 8) & 0xff, (d >>> 16) & 0xff, flags,
      ]),
    })
    chunks.push({ fourcc: f.kind, data: f.payload })
  }
  let size = 4
  for (const c of chunks) size += 8 + c.data.length + (c.data.length % 2)
  const out: number[] = []
  for (const ch of 'RIFF') out.push(ch.charCodeAt(0))
  out.push(size & 0xff, (size >>> 8) & 0xff, (size >>> 16) & 0xff, (size >>> 24) & 0xff)
  for (const ch of 'WEBP') out.push(ch.charCodeAt(0))
  for (const c of chunks) {
    // WebP fourccs are 4 bytes; the lossy image chunk is "VP8 " (trailing space).
    for (const ch of c.fourcc.padEnd(4, ' ')) out.push(ch.charCodeAt(0))
    const n = c.data.length
    out.push(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff)
    for (let i = 0; i < n; i++) out.push(c.data[i])
    if (n % 2 === 1) out.push(0)
  }
  return Uint8Array.from(out)
}

/** Parse an animated WebP container into frames; null when the RIFF/WEBP
 *  header is missing, the stream is truncated, or no image chunk was
 *  found. Unknown chunks are skipped; odd chunk sizes consume one pad
 *  byte. */
export function decodeAnimatedWebP(bytes: Uint8Array): {
  width: number; height: number; loopCount: number;
  background: [number, number, number, number]; frames: WebpAnmfFrameOut[];
} | null {
  if (bytes.length < 12 || fourcc(bytes, 0) !== 'RIFF' || fourcc(bytes, 8) !== 'WEBP') return null
  let p = 12
  let width = 0, height = 0, loopCount = 0
  const background: [number, number, number, number] = [0, 0, 0, 0]
  const frames: WebpAnmfFrameOut[] = []
  let pending: { x: number; y: number; w: number; h: number; duration: number; blend: boolean; dispose: boolean } | null = null
  while (p + 8 <= bytes.length) {
    const type = fourcc(bytes, p); p += 4
    const size = (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0; p += 4
    if (p + size > bytes.length) return null
    const data = bytes.subarray(p, p + size); p += size
    if (size % 2 === 1) p += 1
    if (type === 'ANIM') {
      if (size < 6) return null
      background[0] = data[0]; background[1] = data[1]; background[2] = data[2]; background[3] = data[3]
      loopCount = data[4] | (data[5] << 8)
    } else if (type === 'ANMF') {
      if (size < 12) return null
      pending = {
        x: data[0] | (data[1] << 8), y: data[2] | (data[3] << 8),
        w: data[4] | (data[5] << 8), h: data[6] | (data[7] << 8),
        duration: (data[8] | (data[9] << 8) | (data[10] << 16)) >>> 0,
        blend: (data[11] & 1) === 1, dispose: (data[11] & 2) === 2,
      }
    } else if (type === 'VP8L' || type === 'VP8 ' || type === 'ALPH') {
      const a = pending ?? { x: 0, y: 0, w: width, h: height, duration: 0, blend: false, dispose: false }
      if (!width) { width = a.w; height = a.h }
      frames.push({ payload: data, kind: type === 'VP8 ' ? 'VP8' : type, durationMs: a.duration, blend: a.blend, dispose: a.dispose, x: a.x, y: a.y })
      pending = null
    }
  }
  if (frames.length === 0) return null
  return { width, height, loopCount, background, frames }
}
