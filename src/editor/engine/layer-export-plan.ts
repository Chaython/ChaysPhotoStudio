// Pure layer-export manifest (parity line 108 — "Export Layers to Files").
// Turns a document's layers into an ordered export manifest: each layer
// gets a sanitized, collision-safe filename in its format with bounds
// carried through for the async encoder to consume. Pure data; no IO.

export type LayerExportFormat = 'png' | 'jpeg' | 'webp' | 'gif'

export interface LayerExportInput {
  name: string
  format: LayerExportFormat
  x: number; y: number; width: number; height: number
}

export interface PlannedLayerExport {
  index: number
  source: string
  fileName: string
  format: LayerExportFormat
  bounds: { x: number; y: number; width: number; height: number }
}

/** Sanitize a layer name for the filesystem: whitespace and the Windows/
 *  POSIX reserved characters become underscores; empty names become
 *  "layer". */
function sanitizeName(name: string): string {
  const cleaned = name.replace(/[\s/:*?"<>|]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '')
  return cleaned.length > 0 ? cleaned : 'layer'
}

/** Build the ordered export manifest; null for an empty list, a non-finite
 *  or non-positive bound, or an unknown format. `pattern` supports
 *  {name} and {ext} (default "{name}.{ext}"); name collisions get a
 *  numeric suffix. */
export function planLayerExports(
  layers: readonly LayerExportInput[], pattern = '{name}.{ext}',
): PlannedLayerExport[] | null {
  if (layers.length === 0) return null
  const used = new Set<string>()
  const out: PlannedLayerExport[] = []
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i]
    if (!Number.isFinite(l.x) || !Number.isFinite(l.y) || !(l.width > 0) || !(l.height > 0)) return null
    if (l.format !== 'png' && l.format !== 'jpeg' && l.format !== 'webp' && l.format !== 'gif') return null
    const base = sanitizeName(l.name)
    let fileName = pattern.replace(/\{name\}/g, base).replace(/\{ext\}/g, l.format)
    let n = 2
    while (used.has(fileName.toLowerCase())) fileName = `${base}-${n}.${l.format}`
    used.add(fileName.toLowerCase())
    out.push({ index: i, source: l.name, fileName, format: l.format, bounds: { x: l.x, y: l.y, width: l.width, height: l.height } })
  }
  return out
}
