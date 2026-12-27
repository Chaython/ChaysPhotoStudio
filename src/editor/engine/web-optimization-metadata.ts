// Pure Fireworks-class optimization metadata interchange (parity row 237 —
// the "optimization metadata interchange remains" gap). Serializes
// per-slice optimization metadata (bounds + output settings) to a
// byte-stable JSON document and imports it back with validation; malformed
// documents are rejected before use. Pure data; no canvas.

export type SliceFormat = 'png' | 'jpeg' | 'webp'

export interface SliceOptimizationEntry {
  id: string
  name: string
  x: number
  y: number
  width: number
  height: number
  format: SliceFormat
  /** JPEG/WebP quality 1-100; ignored for png. */
  quality: number
}

export interface OptimizationMetadata {
  version: 1
  slices: SliceOptimizationEntry[]
}

const FORMATS: readonly string[] = ['png', 'jpeg', 'webp']

/** Export per-slice optimization metadata as a byte-stable JSON document
 *  (fixed key order per entry, entries in the given order). */
export function exportOptimizationMetadata(slices: readonly SliceOptimizationEntry[]): string {
  return JSON.stringify({
    version: 1,
    slices: slices.map(s => ({
      id: s.id, name: s.name,
      x: s.x, y: s.y, width: s.width, height: s.height,
      format: s.format, quality: s.quality,
    })),
  })
}

/** Import and validate an optimization metadata document; null when the
 *  JSON is malformed, the version is unsupported, or any entry carries bad
 *  bounds, an unknown format or an out-of-range quality. */
export function importOptimizationMetadata(json: string): OptimizationMetadata | null {
  let parsed: unknown
  try { parsed = JSON.parse(json) } catch { return null }
  if (!parsed || typeof parsed !== 'object') return null
  const obj = parsed as Record<string, unknown>
  if (obj.version !== 1) return null
  if (!Array.isArray(obj.slices)) return null
  const slices: SliceOptimizationEntry[] = []
  for (const raw of obj.slices) {
    if (!raw || typeof raw !== 'object') return null
    const r = raw as Record<string, unknown>
    if (typeof r.id !== 'string' || typeof r.name !== 'string') return null
    const nums = [r.x, r.y, r.width, r.height]
    if (!nums.every(v => typeof v === 'number' && Number.isFinite(v))) return null
    if (typeof r.format !== 'string' || !FORMATS.includes(r.format)) return null
    if (typeof r.quality !== 'number' || !Number.isInteger(r.quality) || r.quality < 1 || r.quality > 100) return null
    slices.push({
      id: r.id, name: r.name,
      x: r.x as number, y: r.y as number, width: r.width as number, height: r.height as number,
      format: r.format as SliceFormat, quality: r.quality as number,
    })
  }
  return { version: 1, slices }
}
