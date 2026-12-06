// ============================================================
// Animated GIF87a / GIF89a decoder — from scratch, no npm.
// Parsing, LZW and frame compositing are pure buffer work, so the same code is
// regression-tested in Node. Only the final step creates canvases.
// ============================================================
import { createCanvas, ctx2d } from '../utils/canvas'

/** Hard cap on imported layers; one document layer per frame. */
export const MAX_GIF_FRAMES = 400
/** A logical screen larger than this is refused instead of exhausting memory. */
export const MAX_GIF_SCREEN_PIXELS = 24 * 1024 * 1024
/** Total composited pixels per GIF; bounds full-screen snapshots and raw frame patches. */
export const MAX_GIF_TOTAL_PIXELS = 48 * 1024 * 1024

export interface GifRawFrame {
  /** Frame rectangle inside the logical screen, before clipping. */
  left: number
  top: number
  width: number
  height: number
  /** Patch pixels, non-premultiplied RGBA. Transparent palette entries use alpha 0. */
  rgba: Uint8ClampedArray
  /** Delay before the next frame in milliseconds (0 when the file omits it). */
  delayMs: number
  /** 0 unspecified, 1 do not dispose, 2 restore background, 3 restore previous. */
  disposal: number
  /** True when the frame declares a transparent palette index. */
  hasTransparency: boolean
}

export interface ParsedGif {
  width: number
  height: number
  frames: GifRawFrame[]
  /** NETSCAPE/ANIMEXTS loop count; 0 means forever, null when unspecified. */
  loopCount: number | null
  hasTransparency: boolean
  /** More image data remains after a frame or pixel safety limit was hit. */
  truncated: boolean
  warnings: string[]
}

export interface DecodedGifFrame {
  canvas: HTMLCanvasElement
  /** Composited frame pixels, non-premultiplied RGBA. */
  rgba: Uint8ClampedArray
  delayMs: number
  disposal: number
}

export interface DecodedGif {
  width: number
  height: number
  frames: DecodedGifFrame[]
  loopCount: number | null
  hasTransparency: boolean
  warnings: string[]
}

export interface GifDecodeOptions {
  /** Stop after this many frames. Defaults to MAX_GIF_FRAMES. */
  maxFrames?: number
  /** Suppress the frame/memory limit warning for previews / single-frame imports. */
  quiet?: boolean
}

function u16(bytes: Uint8Array, offset: number): number {
  return offset + 1 < bytes.length ? bytes[offset] | (bytes[offset + 1] << 8) : 0
}

function readColorTable(bytes: Uint8Array, offset: number, entries: number): Uint8Array | null {
  const length = entries * 3
  if (offset + length > bytes.length) return null
  return bytes.subarray(offset, offset + length)
}

/** GIF LZW is LSB-first, unlike the TIFF decoder in decoders.ts. */
function decodeLzw(data: Uint8Array, minCodeSize: number, expected: number): {
  data: Uint8Array
  complete: boolean
} {
  const out = new Uint8Array(expected)
  if (!data.length || expected <= 0) return { data: out, complete: expected <= 0 }
  const clear = 1 << minCodeSize
  const end = clear + 1
  const prefix = new Int32Array(4096)
  const suffix = new Uint8Array(4096)
  const stack = new Uint8Array(4097)
  for (let i = 0; i < 256; i++) { suffix[i] = i; prefix[i] = -1 }
  let codeSize = minCodeSize + 1
  let next = end + 1
  let previous = -1
  let bytePos = 0
  let bitBuffer = 0
  let bitCount = 0
  let op = 0

  const readCode = (): number => {
    while (bitCount < codeSize) {
      if (bytePos >= data.length) return -1
      bitBuffer |= data[bytePos++] << bitCount
      bitCount += 8
    }
    const code = bitBuffer & ((1 << codeSize) - 1)
    bitBuffer >>>= codeSize
    bitCount -= codeSize
    return code
  }

  for (;;) {
    const code = readCode()
    if (code < 0 || code === end) {
      return { data: out, complete: op >= expected }
    }
    if (code === clear) {
      codeSize = minCodeSize + 1
      next = end + 1
      previous = -1
      continue
    }
    if (previous < 0) {
      if (code >= clear) throw new Error('GIF LZW: invalid first code')
      if (op < expected) out[op++] = code
      previous = code
      continue
    }
    if (code > next) break
    const startsWithPrevious = code === next
    // Build the string for this code in the stack, then emit it.
    let stackSize = 0
    let cursor = startsWithPrevious ? previous : code
    let guard = 0
    while (cursor >= clear + 2 && stackSize < stack.length) {
      stack[stackSize++] = suffix[cursor]
      cursor = prefix[cursor]
      if (++guard > 4096) throw new Error('GIF LZW: corrupt dictionary chain')
    }
    if (cursor < 0 || cursor >= clear) throw new Error('GIF LZW: corrupt dictionary root')
    const first = cursor & 0xff
    stack[stackSize++] = first
    while (stackSize > 0 && op < expected) out[op++] = stack[--stackSize]
    if (startsWithPrevious && op < expected) {
      // KwKwK: this code is defined as the previous string plus its first byte.
      out[op++] = first
    }
    if (next < 4096) {
      prefix[next] = previous
      suffix[next] = first
      next++
      if (next === (1 << codeSize) && codeSize < 12) codeSize++
    }
    previous = code
    if (op >= expected) break
  }
  return { data: out, complete: op >= expected }
}

function readSubBlocks(bytes: Uint8Array, start: number): { segments: Uint8Array[]; next: number } {
  const segments: Uint8Array[] = []
  let pos = start
  while (pos < bytes.length) {
    const size = bytes[pos++]
    if (!size) return { segments, next: pos }
    if (pos + size > bytes.length) break
    segments.push(bytes.subarray(pos, pos + size))
    pos += size
  }
  return { segments, next: pos }
}

function joinSegments(segments: Uint8Array[]): Uint8Array {
  let size = 0
  for (const segment of segments) size += segment.length
  const out = new Uint8Array(size)
  let pos = 0
  for (const segment of segments) { out.set(segment, pos); pos += segment.length }
  return out
}

function interlaceRow(row: number, height: number): number {
  // GIF interlacing stores rows in four passes: 8, 8, 4 and 2.
  const passes: Array<[number, number]> = [[0, 8], [4, 8], [2, 4], [1, 2]]
  let remaining = row
  for (const [start, step] of passes) {
    const count = Math.max(0, Math.ceil((height - start) / step))
    if (remaining < count) return start + remaining * step
    remaining -= count
  }
  return -1
}

/**
 * Parse every frame patch in a GIF. Kept free of DOM APIs so malformed files
 * and disposal modes can be tested directly.
 */
export function parseGif(bytes: Uint8Array, maxFrames = MAX_GIF_FRAMES): ParsedGif {
  if (bytes.length < 13) throw new Error('GIF file is truncated')
  const signature = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5])
  if (signature !== 'GIF87a' && signature !== 'GIF89a') throw new Error('Not a GIF87a/GIF89a file')
  const width = u16(bytes, 6)
  const height = u16(bytes, 8)
  if (!width || !height) throw new Error('GIF logical screen has no dimensions')
  if (width * height > MAX_GIF_SCREEN_PIXELS) {
    throw new Error('GIF logical screen exceeds the pixel limit')
  }
  const packed = bytes[10]
  let pos = 13
  let globalTable: Uint8Array | null = null
  if (packed & 0x80) {
    const entries = 1 << ((packed & 7) + 1)
    globalTable = readColorTable(bytes, pos, entries)
    if (!globalTable) throw new Error('GIF global color table is truncated')
    pos += entries * 3
  }

  const frames: GifRawFrame[] = []
  const warnings: string[] = []
  let loopCount: number | null = null
  let hasTransparency = false
  let truncated = false
  let stopReason: 'count' | 'pixels' | null = null
  let patchPixels = 0
  // Snapshot arrays double the pixel budget; leave room for both.
  const memoryLimit = Math.max(1, Math.floor(MAX_GIF_TOTAL_PIXELS / (width * height)))
  const frameLimit = Math.max(0, Math.min(maxFrames, memoryLimit))
  let pendingDelay = 0
  let pendingDisposal = 0
  let pendingTransparent = -1

  while (pos < bytes.length) {
    if (frames.length >= frameLimit) {
      stopReason = memoryLimit < maxFrames ? 'pixels' : 'count'
      break
    }
    const marker = bytes[pos++]
    if (marker === 0x3b) break
    if (marker === 0x21) {
      if (pos >= bytes.length) break
      const label = bytes[pos++]
      const blocks = readSubBlocks(bytes, pos)
      pos = blocks.next
      if (label === 0xf9 && blocks.segments[0]?.length >= 4) {
        const control = blocks.segments[0]
        pendingDisposal = (control[0] >> 2) & 7
        if (pendingDisposal > 3) pendingDisposal = 0
        pendingDelay = u16(control, 1) * 10
        pendingTransparent = control[0] & 1 ? control[3] : -1
      } else if (label === 0xff && blocks.segments[0]) {
        const identifier = String.fromCharCode(...blocks.segments[0])
        if (identifier === 'NETSCAPE2.0' || identifier === 'ANIMEXTS1.0') {
          const loop = blocks.segments[1]
          if (loop && loop.length >= 3 && loop[0] === 1) loopCount = loop[1] | (loop[2] << 8)
        }
      }
      continue
    }
    if (marker !== 0x2c) {
      warnings.push('GIF contains an unknown block and was stopped at its first unreadable frame.')
      break
    }
    if (pos + 9 > bytes.length) {
      warnings.push('GIF image descriptor is truncated.')
      break
    }
    const left = u16(bytes, pos)
    const top = u16(bytes, pos + 2)
    const frameWidth = u16(bytes, pos + 4)
    const frameHeight = u16(bytes, pos + 6)
    const framePacked = bytes[pos + 8]
    pos += 9
    let colorTable = globalTable
    if (framePacked & 0x80) {
      const entries = 1 << ((framePacked & 7) + 1)
      colorTable = readColorTable(bytes, pos, entries)
      if (!colorTable) {
        warnings.push('GIF local color table is truncated; the frame was skipped.')
        truncated = true
        break
      }
      pos += entries * 3
    }
    if (!colorTable) {
      warnings.push('GIF frame has no color table; the frame was skipped.')
      truncated = true
      break
    }
    if (pos >= bytes.length) {
      warnings.push('GIF frame is missing its LZW stream.')
      break
    }
    const minCodeSize = bytes[pos++]
    if (minCodeSize < 2 || minCodeSize > 8) {
      warnings.push('GIF frame has an invalid LZW code size; the frame was skipped.')
      truncated = true
      break
    }
    const dataBlocks = readSubBlocks(bytes, pos)
    pos = dataBlocks.next
    const lzw = joinSegments(dataBlocks.segments)
    const pixelCount = frameWidth * frameHeight
    if (!pixelCount) {
      warnings.push('GIF frame has zero dimensions; the frame was skipped.')
      truncated = true
      pendingDelay = 0
      pendingDisposal = 0
      pendingTransparent = -1
      continue
    }
    if (pixelCount > MAX_GIF_SCREEN_PIXELS) {
      warnings.push('GIF frame exceeds the pixel limit; the frame was skipped.')
      truncated = true
      pendingDelay = 0
      pendingDisposal = 0
      pendingTransparent = -1
      continue
    }
    // Frame patches are kept alongside the composited snapshots. A crafted
    // small-screen GIF must not be able to allocate hundreds of large patches.
    if (patchPixels + pixelCount > MAX_GIF_TOTAL_PIXELS) {
      warnings.push('GIF frame patches exceed the pixel budget; remaining frames were not imported.')
      truncated = true
      break
    }
    patchPixels += pixelCount
    let decodedLzw: { data: Uint8Array; complete: boolean }
    try {
      decodedLzw = decodeLzw(lzw, minCodeSize, pixelCount)
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : 'GIF frame LZW data is corrupt.')
      truncated = true
      pendingDelay = 0
      pendingDisposal = 0
      pendingTransparent = -1
      continue
    }
    if (!decodedLzw.complete) {
      warnings.push('GIF frame pixel data was truncated.')
      truncated = true
    }
    const indices = decodedLzw.data
    const rgba = new Uint8ClampedArray(pixelCount * 4)
    const interlaced = (framePacked & 0x40) !== 0
    const transparent = pendingTransparent >= 0 && pendingTransparent < (colorTable.length / 3)
      ? pendingTransparent : -1
    if (transparent >= 0) hasTransparency = true
    for (let row = 0; row < frameHeight; row++) {
      const targetRow = interlaced ? interlaceRow(row, frameHeight) : row
      if (targetRow < 0) continue
      const target = targetRow * frameWidth * 4
      const source = row * frameWidth
      for (let x = 0; x < frameWidth; x++) {
        const index = indices[source + x]
        const out = target + x * 4
        if (index === transparent) continue
        const table = index * 3
        rgba[out] = colorTable[table]
        rgba[out + 1] = colorTable[table + 1]
        rgba[out + 2] = colorTable[table + 2]
        rgba[out + 3] = 255
      }
    }
    frames.push({
      left, top, width: frameWidth, height: frameHeight, rgba,
      delayMs: pendingDelay,
      disposal: pendingDisposal,
      hasTransparency: transparent >= 0,
    })
    pendingDelay = 0
    pendingDisposal = 0
    pendingTransparent = -1
  }

  if (!frames.length) throw new Error('GIF does not contain a readable frame')
  if (stopReason && pos < bytes.length && bytes[pos] === 0x3b) {
    // The limit landed exactly on the trailer; every frame was imported.
    pos++
  } else if (stopReason && pos < bytes.length) {
    truncated = true
  }
  return {
    width, height, frames, loopCount, hasTransparency, truncated,
    warnings,
  }
}

function clearPatch(
  display: Uint8ClampedArray, screenWidth: number, screenHeight: number,
  left: number, top: number, width: number, height: number,
): void {
  const x0 = Math.max(0, left)
  const y0 = Math.max(0, top)
  const x1 = Math.min(screenWidth, left + width)
  const y1 = Math.min(screenHeight, top + height)
  for (let y = y0; y < y1; y++) {
    const row = y * screenWidth
    for (let x = x0; x < x1; x++) {
      const offset = (row + x) * 4
      display[offset] = 0
      display[offset + 1] = 0
      display[offset + 2] = 0
      display[offset + 3] = 0
    }
  }
}

/** Composite raw frame patches into full logical-screen snapshots. */
export function composeGifFrames(parsed: ParsedGif): Uint8ClampedArray[] {
  const { width, height, frames } = parsed
  let display = new Uint8ClampedArray(width * height * 4)
  const snapshots: Uint8ClampedArray[] = []
  for (const frame of frames) {
    const previous = frame.disposal === 3 ? display.slice() : null
    const x0 = Math.max(0, frame.left)
    const y0 = Math.max(0, frame.top)
    const x1 = Math.min(width, frame.left + frame.width)
    const y1 = Math.min(height, frame.top + frame.height)
    for (let y = y0; y < y1; y++) {
      const sourceRow = (y - frame.top) * frame.width
      const targetRow = y * width
      for (let x = x0; x < x1; x++) {
        const source = (sourceRow + (x - frame.left)) * 4
        if (frame.rgba[source + 3] === 0) continue
        const target = (targetRow + x) * 4
        display[target] = frame.rgba[source]
        display[target + 1] = frame.rgba[source + 1]
        display[target + 2] = frame.rgba[source + 2]
        display[target + 3] = 255
      }
    }
    snapshots.push(display.slice())
    if (frame.disposal === 2) {
      clearPatch(display, width, height, frame.left, frame.top, frame.width, frame.height)
    } else if (frame.disposal === 3 && previous) {
      display = previous
    }
  }
  return snapshots
}

/** Parse, composite and expose every frame as a canvas for the import picker. */
export async function decodeGifFrames(
  bytes: Uint8Array,
  options: GifDecodeOptions = {},
): Promise<DecodedGif> {
  const maxFrames = Math.max(1, Math.min(MAX_GIF_FRAMES, Math.round(options.maxFrames ?? MAX_GIF_FRAMES)))
  const parsed = parseGif(bytes, maxFrames)
  const snapshots = composeGifFrames(parsed)
  const frames: DecodedGifFrame[] = parsed.frames.map((frame, index) => {
    // GIF carries 8-bit palette colors in sRGB; do not inherit a 16-bit
    // working profile from the current document defaults.
    const canvas = createCanvas(parsed.width, parsed.height, { bitDepth: 8, colorSpace: 'srgb' })
    const rgba = snapshots[index]
    ctx2d(canvas).putImageData(
      new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, parsed.width, parsed.height), 0, 0)
    return {
      canvas,
      rgba,
      delayMs: frame.delayMs,
      disposal: frame.disposal,
    }
  })
  const warnings = [...parsed.warnings]
  if (parsed.truncated && options.quiet !== true) {
    warnings.push('GIF exceeds the frame or memory limit; only the first ' + frames.length + ' frames were imported.')
  }
  return {
    width: parsed.width,
    height: parsed.height,
    frames,
    loopCount: parsed.loopCount,
    hasTransparency: parsed.hasTransparency,
    warnings,
  }
}
