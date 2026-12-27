// Pure export-file consumption (parity row 237 — the "export-file
// consumption remains" gap). Turns a web export plan into the concrete
// file manifest the exporter writes: full image, HTML, layout, CSS and
// per-slice rasters (including @2x retina variants). Pure data; no
// filesystem.
import type { WebExportPlan } from '../web-assets'

export type PlannedOutputFileKind = 'full' | 'html' | 'layout' | 'css' | 'slice' | 'slice-retina'

export interface PlannedOutputFile { filename: string; kind: PlannedOutputFileKind }

/** Manifest of every file a web export plan produces, in write order:
 *  full image, HTML, layout and CSS, then each slice raster (and its @2x
 *  retina variant when present). Filenames pass through byte-exact. */
export function planOutputFiles(plan: WebExportPlan): PlannedOutputFile[] {
  const files: PlannedOutputFile[] = [
    { filename: plan.fullName, kind: 'full' },
    { filename: plan.htmlName, kind: 'html' },
    { filename: plan.layoutName, kind: 'layout' },
    { filename: plan.cssName, kind: 'css' },
  ]
  for (const slice of plan.slices) {
    files.push({ filename: slice.filename, kind: 'slice' })
    if (slice.retinaFilename) files.push({ filename: slice.retinaFilename, kind: 'slice-retina' })
  }
  return files
}
