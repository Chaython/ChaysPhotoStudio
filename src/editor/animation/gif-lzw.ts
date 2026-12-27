// Pure GIF LZW codec (parity line 210 — "GIF/APNG remains narrower"). A
// self-contained GIF-flavour LZW encoder and its matching decoder (min code
// size 8, clear 256 / EOI 257, 12-bit max, clear-code table reset, code width
// grown right after the entry with value 2^codeSize is defined). Round-trip
// stable. Pure data; no canvas, no Blob.

const CLEAR = 256
const EOI = 257

/** GIF LZW-encode an index stream into packed LSB-first code bytes. */
export function lzwEncodeGif(indices: Uint8Array): Uint8Array {
  const dict = new Map<number, number>()
  let codeSize = 9, next = 258
  let acc = 0, nbits = 0
  const out: number[] = []
  const emit = (code: number) => {
    acc |= code << nbits
    nbits += codeSize
    while (nbits >= 8) { out.push(acc & 0xff); acc >>>= 8; nbits -= 8 }
  }
  emit(CLEAR)
  if (!indices.length) {
    emit(EOI)
    if (nbits > 0) out.push(acc & 0xff)
    return Uint8Array.from(out)
  }
  let prefix = indices[0]
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]
    const key = (prefix << 8) | k
    const hit = dict.get(key)
    if (hit !== undefined) { prefix = hit; continue }
    emit(prefix)
    if (next < 4096) {
      dict.set(key, next)
      if (next === (1 << codeSize) && codeSize < 12) codeSize++
      next++
    } else {
      emit(CLEAR)
      dict.clear()
      codeSize = 9
      next = 258
    }
    prefix = k
  }
  emit(prefix)
  emit(EOI)
  if (nbits > 0) out.push(acc & 0xff)
  return Uint8Array.from(out)
}

/** GIF LZW-decode packed code bytes back to the index stream; stops at EOI or
 *  the end of the bit stream. Clear codes reset the table in lockstep. */
export function lzwDecodeGif(data: Uint8Array): Uint8Array {
  let codeSize = 9, nextCode = 258
  let dict: number[][] = []
  const resetDict = () => { dict = []; for (let i = 0; i < 256; i++) dict.push([i]) }
  resetDict()
  const out: number[] = []
  let bitPos = 0
  const totalBits = data.length * 8
  const readCode = (): number => {
    let code = 0
    for (let b = 0; b < codeSize; b++) {
      const p = bitPos + b
      code |= ((data[p >> 3] >> (p & 7)) & 1) << b
    }
    bitPos += codeSize
    return code
  }
  let prevCode = -1
  while (bitPos + codeSize <= totalBits) {
    const code = readCode()
    if (code === CLEAR) { resetDict(); codeSize = 9; nextCode = 258; prevCode = -1; continue }
    if (code === EOI) break
    let entry: number[]
    if (code < nextCode) {
      entry = dict[code]
      for (const v of entry) out.push(v)
      if (prevCode >= 0) {
        dict[nextCode] = [...dict[prevCode], entry[0]]
        nextCode++
        if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++
      }
    } else {
      if (prevCode < 0) break
      const prevEntry = dict[prevCode]
      entry = [...prevEntry, prevEntry[0]]
      for (const v of entry) out.push(v)
      dict[nextCode] = entry
      nextCode++
      if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++
    }
    prevCode = code
  }
  return Uint8Array.from(out)
}
