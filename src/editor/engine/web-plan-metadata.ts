// Pure per-slice output wiring for web export plans (parity row 237 —
// the "per-slice output wiring remains" follow-through). Builds the export
// plan with optimization-metadata overrides: a metadata entry matching a
// slice's region id replaces that slice's format/quality; unmatched slices
// keep region/global values. Pure data; no canvas.
import {
  normalizeWebRegions, fileStem,
  type WebExportPlan, type WebExportSlicePlan, type WebRegionFormat,
} from '../web-assets'
import type { OptimizationMetadata } from './web-optimization-metadata'

/** Build a web export plan whose per-slice format/quality honour matching
 *  optimization-metadata entries (matched by region id). A null metadata
 *  behaves exactly like the plain plan builder. */
export function buildWebExportPlanWithMetadata(
  docName: string, rawRegions: unknown, width: number, height: number,
  globalFormat: WebRegionFormat, globalQuality: number,
  metadata: OptimizationMetadata | null, retina = false,
): WebExportPlan {
  const stem = fileStem(docName)
  const ext = globalFormat === 'jpeg' ? 'jpg' : globalFormat
  const byId = new Map((metadata?.slices ?? []).map(s => [s.id, s]))
  const slices: WebExportSlicePlan[] = normalizeWebRegions(rawRegions, width, height)
    .filter(r => r.kind === 'slice')
    .map((r, i) => {
      const entry = byId.get(r.id)
      const format = entry?.format ?? r.format ?? globalFormat
      const quality = entry?.quality ?? r.quality ?? globalQuality
      const sliceExt = format === 'jpeg' ? 'jpg' : format
      const base = stem + '-slice-' + String(i + 1).padStart(3, '0') + '-' + fileStem(r.name)
      return {
        filename: base + '.' + sliceExt,
        format, quality,
        ...(retina ? { retinaFilename: base + '@2x.' + sliceExt } : {}),
      }
    })
  return { fullName: stem + '-full.' + ext, htmlName: stem + '-web.html', layoutName: stem + '-layout.html', cssName: stem + '-web.css', slices }
}
