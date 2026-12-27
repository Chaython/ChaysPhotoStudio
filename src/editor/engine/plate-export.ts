// Pure separation plate export encoding (parity row 224 — the
// "separations preview/plate export remains" gap; preview compositing
// landed in compositeCmykPlates). A deterministic byte layout for handoff:
// magic 'CPS1', little-endian uint32 pixel count, then the four 0-255
// plate planes back to back. Pure data; no canvas.
import type { CmykPlates } from './separations'

const PLATE_MAGIC = [0x43, 0x50, 0x53, 0x31] // 'CPS1'

/** Encode plates into the CPS1 export layout. Non-positive pixel count
 *  yields just the header. */
export function encodePlateSet(plates: CmykPlates, pixelCount: number): Uint8Array {
  const n = pixelCount > 0 ? pixelCount : 0
  const out = new Uint8Array(8 + n * 4)
  out.set(PLATE_MAGIC, 0)
  new DataView(out.buffer).setUint32(4, n, true)
  out.set(plates.c, 8)
  out.set(plates.m, 8 + n)
  out.set(plates.y, 8 + n * 2)
  out.set(plates.k, 8 + n * 3)
  return out
}

/** Decode a CPS1 export back into plates; null on bad magic, wrong size or
 *  a truncated payload. */
export function decodePlateSet(bytes: Uint8Array): CmykPlates | null {
  if (bytes.length < 8) return null
  for (let i = 0; i < 4; i++) if (bytes[i] !== PLATE_MAGIC[i]) return null
  const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true)
  if (bytes.length !== 8 + n * 4) return null
  return {
    c: bytes.slice(8, 8 + n),
    m: bytes.slice(8 + n, 8 + n * 2),
    y: bytes.slice(8 + n * 2, 8 + n * 3),
    k: bytes.slice(8 + n * 3, 8 + n * 4),
  }
}
