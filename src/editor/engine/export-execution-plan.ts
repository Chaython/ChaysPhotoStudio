// Pure export execution plan (parity row 108 — the "async exportFiles/
// applyPreset execution path remains" gap, planning half). Turns a
// persona's format/quality/naming config and an input file list into a
// deterministic ordered execution plan (resolved output names, per-file
// steps, byte total) the async executor consumes; real encoding and
// filesystem writes remain. Pure data; no canvas, no File objects.

export interface PlanInputFile { name: string; size: number; width?: number; height?: number }

export interface PlanNamingOptions { pattern: string }

export interface PlannedExportStep { index: number; input: string; output: string; size: number }

export interface PlannedExport {
  steps: PlannedExportStep[]
  format: string
  quality: number
  totalBytes: number
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

/** Resolve one output name from the naming pattern; {name}/{ext}/{date}/
 *  {time}/{width}/{height} placeholders fill from the file, format and clock. */
export function resolveExportName(
  pattern: string, file: PlanInputFile, format: string, now: Date,
): string {
  const iso = now.toISOString()
  const date = iso.slice(0, 10).replace(/-/g, '')
  const time = iso.slice(11, 19).replace(/:/g, '-')
  return pattern
    .replace(/\{name\}/g, baseName(file.name))
    .replace(/\{ext\}/g, format)
    .replace(/\{date\}/g, date)
    .replace(/\{time\}/g, time)
    .replace(/\{width\}/g, String(file.width ?? 0))
    .replace(/\{height\}/g, String(file.height ?? 0))
}

/** Build the ordered export plan for `inputs` under `config`; deterministic
 *  for a given `now` (default: a fixed epoch so plans are reproducible). */
export function planExportExecution(
  inputs: readonly PlanInputFile[],
  config: { format: string; quality: number; naming: PlanNamingOptions },
  now: Date = new Date('2026-12-27T00:00:00Z'),
): PlannedExport {
  const steps: PlannedExportStep[] = inputs.map((file, index) => ({
    index,
    input: file.name,
    output: resolveExportName(config.naming.pattern, file, config.format, now),
    size: file.size,
  }))
  const totalBytes = steps.reduce((sum, step) => sum + step.size, 0)
  return { steps, format: config.format, quality: config.quality, totalBytes }
}
