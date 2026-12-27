// Pure helpers for the Fireworks Optimize panel and the 2-Up/4-Up document
// views: size-estimate heuristics, human-readable labels and pane captions.
// Kept free of React/engine so the heuristics stay headless-testable.

export type OptimizeFormat = 'jpeg' | 'png' | 'gif' | 'webp'

/** Heuristic exported-size estimate in bytes — documented approximations,
 *  not encoder output: PNG/GIF scale with pixel count, lossy formats with
 *  pixel count and quality. */
export function estimateOptimizedSizeBytes(format: OptimizeFormat, quality: number, pixels: number): number {
  if (format === 'png') return Math.round(pixels * 1.35)
  if (format === 'gif') return Math.round(pixels * 0.62)
  const compression = 0.06 + (quality / 100) * 0.34
  return Math.round(pixels * compression)
}

export function optimizeSizeLabel(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** Pane caption for the 2-Up/4-Up grid: the first pane is the live original,
 *  preview panes carry the current optimize settings. */
export function optimizePaneLabel(index: number, panes: number, format: OptimizeFormat, quality: number): string {
  if (panes === 1) return 'Preview'
  if (index === 0) return 'Original'
  const settings = format === 'jpeg' || format === 'webp' ? ` ${format.toUpperCase()} q${quality}` : ` ${format.toUpperCase()}`
  return panes === 2 ? `Preview${settings}` : `Preview ${index}${settings}`
}
