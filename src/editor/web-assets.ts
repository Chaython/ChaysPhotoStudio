// Fireworks-inspired web regions. Not a native Fireworks PNG decoder.
// Exported image maps must stay at intrinsic pixel size: scaling the <img>
// without recalculating <area> coords makes the clickable hotspots misalign.
export type WebRegionKind = 'slice' | 'hotspot'
 // Slices are rect or polygon; circles apply to hotspots only.
export type WebRegionShape = 'rect' | 'circle' | 'poly'
/** Per-slice raster export format. Hotspots are image-map areas, never raster-exported. */
 export type WebRegionFormat = 'png' | 'jpeg' | 'webp'
export interface WebRegion {
  id: string
  kind: WebRegionKind
  name: string
  x: number
  y: number
  width: number
  height: number
  shape?: WebRegionShape
  /** Flat integer [x0,y0,x1,y1,...] polygon vertices; polygon hotspots only. */
  points?: number[]
  href?: string
  alt?: string
  target?: '_self' | '_blank'
  /** Per-slice raster export overrides; only slices raster-export. */
  format?: WebRegionFormat
  /** Per-slice JPEG/WebP quality (1-100); png ignores quality. */
  quality?: number
}
export const MAX_WEB_REGIONS = 128
/** Polygon hotspots accept at most 60 vertices (120 coordinate entries). */
export const MAX_WEB_REGION_POINTS = 60

export function regionShape(r: Pick<WebRegion, 'kind' | 'shape'>): WebRegionShape {
  if (r.shape === 'poly') return 'poly'
  return r.kind === 'hotspot' && r.shape === 'circle' ? 'circle' : 'rect'
}

/** Circle hotspots are stored as their square bounding box; derive center/radius. */
export function circleMetrics(r: Pick<WebRegion, 'x' | 'y' | 'width' | 'height'>): { cx: number; cy: number; radius: number } {
  return { cx: r.x + r.width / 2, cy: r.y + r.height / 2, radius: Math.min(r.width, r.height) / 2 }
}

export function fileStem(value: string): string {
  return value.replace(/\.zproj\.json$/i, '').replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/\s+/g, '-')
    .replace(/^\.+/, '').slice(0, 90) || 'Artwork'
}

export function webSafeHref(value: string): string {
  const text = value.trim()
  if (!text || /[\x00-\x20\x7f"'<>\\]/.test(text) || text.startsWith('//')) return ''
  if (/^(?:https?:\/\/|mailto:)/i.test(text)) return text
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) || text.includes(':')) return ''
  return text
}

export function normalizeWebRegions(input: unknown, width: number, height: number): WebRegion[] {
  if (!Array.isArray(input) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) return []
  const out: WebRegion[] = []
  const ids = new Set<string>()
  for (const candidate of input.slice(0, MAX_WEB_REGIONS)) {
    if (!candidate || typeof candidate !== 'object') continue
    const r = candidate as Record<string, unknown>
    if (r.kind !== 'slice' && r.kind !== 'hotspot') continue
    if (typeof r.id !== 'string' || !r.id || ids.has(r.id) || r.id.length > 100) continue
    const coords = [r.x, r.y, r.width, r.height].map(Number)
    if (coords.some(n => !Number.isSafeInteger(n))) continue
    let [x, y, w, h] = coords
    if (w < 1 || h < 1 || x >= width || y >= height || x + w <= 0 || y + h <= 0) continue
    const kind = r.kind
    const shape: WebRegionShape = kind === 'hotspot' && r.shape === 'circle' ? 'circle'
      : r.shape === 'poly' ? 'poly' : 'rect'
    let points: number[] | undefined
    if (shape === 'poly') {
      // Polygon vertices: flat integer pairs clamped to the document, with a
      // recomputed bounding box so legacy rect code paths keep working.
      if (!Array.isArray(r.points)) continue
      const raw = r.points.slice(0, MAX_WEB_REGION_POINTS * 2)
      if (raw.length < 6 || raw.length % 2 !== 0) continue
      if (raw.some(n => !Number.isSafeInteger(n))) continue
      points = []
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      const distinct = new Set<string>()
      for (let i = 0; i < raw.length; i += 2) {
        const px = Math.max(0, Math.min(width - 1, raw[i]))
        const py = Math.max(0, Math.min(height - 1, raw[i + 1]))
        points.push(px, py)
        distinct.add(px + ',' + py)
        minX = Math.min(minX, px); maxX = Math.max(maxX, px)
        minY = Math.min(minY, py); maxY = Math.max(maxY, py)
      }
      // Degenerate polygons (a single point or a two-point line) have no clickable area.
      if (distinct.size < 3) continue
      x = minX; y = minY; w = maxX - minX + 1; h = maxY - minY + 1
      if (w < 1 || h < 1) continue
    } else if (shape === 'circle') {
      // Keep circles square so the derived radius matches the drawn bounds.
      const side = Math.min(w, h)
      w = side; h = side
    }
    const right = Math.min(width, x + w), bottom = Math.min(height, y + h)
    x = Math.max(0, x); y = Math.max(0, y)
    w = right - x; h = bottom - y
    if (w < 1 || h < 1) continue
    // Per-slice raster export overrides, slices only. Invalid values are
    // dropped so export falls back to the dialog's global format/quality.
    const rawFormat = r.format
    const rawQuality = r.quality
    const format = kind === 'slice' && (rawFormat === 'png' || rawFormat === 'jpeg' || rawFormat === 'webp')
      ? rawFormat as WebRegionFormat : undefined
    const quality = kind === 'slice' && typeof rawQuality === 'number' && Number.isSafeInteger(rawQuality)
      && rawQuality >= 1 && rawQuality <= 100 ? rawQuality : undefined
    ids.add(r.id)
    out.push({
      id: r.id, kind, name: typeof r.name === 'string' ? r.name.slice(0, 120) : kind,
      x, y, width: w, height: h,
      ...(shape === 'circle' ? { shape: 'circle' as const }
        : shape === 'poly' && points ? { shape: 'poly' as const, points } : {}),
      ...(format ? { format } : {}),
      ...(quality !== undefined ? { quality } : {}),
      href: typeof r.href === 'string' ? r.href.slice(0, 2048) : '',
      alt: typeof r.alt === 'string' ? r.alt.slice(0, 280) : '',
      target: r.target === '_blank' ? '_blank' : '_self',
    })
  }
  return out
}
export function escapeWebHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
export function buildImageMapHtml(imageName: string, width: number, height: number, rawRegions: unknown): string {
  const regions = normalizeWebRegions(rawRegions, width, height)
  const areas = regions.filter(r => r.kind === 'hotspot').map(r => {
    const href = webSafeHref(r.href || '')
    if (!href) return ''
    let shapeAttr = 'rect', coords: string
    if (regionShape(r) === 'circle') {
      const c = circleMetrics(r)
      shapeAttr = 'circle'
      coords = [Math.round(c.cx), Math.round(c.cy), Math.max(1, Math.round(c.radius))].join(',')
    } else if (regionShape(r) === 'poly' && r.points && r.points.length >= 6) {
      shapeAttr = 'poly'
      coords = r.points.join(',')
    } else {
      coords = [r.x, r.y, r.x + r.width, r.y + r.height].join(',')
    }
    return '    <area shape="' + shapeAttr + '" coords="' + coords + '" href="' + escapeWebHtml(href)
      + '" alt="' + escapeWebHtml(r.alt || r.name) + '" target="' + r.target
      + '"' + (r.target === '_blank' ? ' rel="noopener noreferrer"' : '') + '>'
  }).filter(Boolean)
  const hasMap = areas.length > 0
  const image = '  <img src="' + escapeWebHtml(imageName) + '" alt="Exported artwork" width="'
    + width + '" height="' + height + '"'
    + (hasMap ? ' usemap="#studio-web-map"' : '') + '>'
  return [
    '<!doctype html>', '<html lang="en">', '<head>', '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width,initial-scale=1">',
    '  <title>Exported web artwork</title>', '</head>', '<body>',
    image, ...(hasMap ? ['  <map name="studio-web-map">', ...areas, '  </map>'] : []),
    '</body>', '</html>', '',
  ].join('\n')
}

/** Deterministic web export plan: the full-image and HTML file names plus each
 *  slice output file with its format and quality (per-slice overrides fall back
 *  to the globals). Pure so the export is reproducible and testable. */
export interface WebExportSlicePlan { filename: string; format: WebRegionFormat; quality: number; retinaFilename?: string }
export interface WebExportPlan { fullName: string; htmlName: string; layoutName: string; cssName: string; slices: WebExportSlicePlan[] }
export function buildWebExportPlan(docName: string, rawRegions: unknown, width: number, height: number,
  globalFormat: WebRegionFormat, globalQuality: number, retina = false): WebExportPlan {
  const stem = fileStem(docName)
  const ext = globalFormat === 'jpeg' ? 'jpg' : globalFormat
  const slices = normalizeWebRegions(rawRegions, width, height).filter(r => r.kind === 'slice').map((r, i) => {
    const format = r.format ?? globalFormat
    const quality = r.quality ?? globalQuality
    const sliceExt = format === 'jpeg' ? 'jpg' : format
    const base = stem + '-slice-' + String(i + 1).padStart(3, '0') + '-' + fileStem(r.name)
    return {
      filename: base + '.' + sliceExt,
      format, quality,
      // Opt-in @2x variant for high-DPI screens (parity web-asset row).
      ...(retina ? { retinaFilename: base + '@2x.' + sliceExt } : {}),
    }
  })
  return { fullName: stem + '-full.' + ext, htmlName: stem + '-web.html', layoutName: stem + '-layout.html', cssName: stem + '-web.css', slices }
}

/** Fireworks-style 2-Up/4-Up comparison page: one source rendered at several
 *  export settings side by side. Only two or four panes are valid (the
 *  competitor's two/four-pane layouts); captions carry size, format and quality. */
export interface WebComparisonPane { title: string; filename: string; width: number; height: number; format: WebRegionFormat; quality: number }
export function buildComparisonHtml(panes: WebComparisonPane[]): string {
  if (panes.length !== 2 && panes.length !== 4) throw new Error('Comparison needs exactly 2 or 4 panes')
  const cells = panes.map(p =>
    '    <figure style="margin:0">'
    + '<img src="' + escapeWebHtml(p.filename) + '" alt="' + escapeWebHtml(p.title) + '" width="' + p.width
    + '" height="' + p.height + '" style="max-width:100%;height:auto;display:block">'
    + '<figcaption style="font:12px sans-serif">' + escapeWebHtml(p.title) + ' · ' + p.width + '×' + p.height
    + ' · ' + p.format + ' · q' + p.quality + '</figcaption></figure>')
  return [
    '<!doctype html>', '<html lang="en">', '<head>', '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width,initial-scale=1">',
    '  <title>Export comparison</title>', '</head>', '<body>',
    '  <main style="display:grid;grid-template-columns:1fr 1fr;gap:12px;max-width:1200px;margin:0 auto">',
    ...cells,
    '  </main>', '</body>', '</html>', '',
  ].join('\n')
}

/** Named web export presets (Fireworks-style optimization presets). Each
 *  applies a global format/quality pair; the @2x retina flag stays orthogonal. */
export interface WebExportPreset { id: string; label: string; format: WebRegionFormat; quality: number }
export const WEB_EXPORT_PRESETS: WebExportPreset[] = [
  { id: 'png24', label: 'PNG 24', format: 'png', quality: 100 },
  { id: 'web-high', label: 'WebP High', format: 'webp', quality: 90 },
  { id: 'web-medium', label: 'WebP Medium', format: 'webp', quality: 75 },
  { id: 'jpeg-high', label: 'JPEG High', format: 'jpeg', quality: 90 },
  { id: 'jpeg-medium', label: 'JPEG Medium', format: 'jpeg', quality: 75 },
]

/** Link validation for the exported web package: every img src in the
 *  generated HTML must resolve to a file the export actually writes (HTML
 *  escaping included). Returns the unresolved references; empty means the
 *  package is clean. */
export function validateWebExportLinks(html: string, exportedFiles: string[]): string[] {
  const srcs = [...html.matchAll(/<img[^>]*\bsrc="([^"]*)"/g)].map(m => m[1])
  const allowed = exportedFiles.map(escapeWebHtml)
  const missing: string[] = []
  for (const s of srcs) {
    if (!allowed.includes(s)) missing.push(s)
  }
  return missing
}

/** Loss reporting for web export: hotspots without a safe link are omitted
 *  from the image map, so surface them instead of failing silently (parity
 *  loss reporting). Pure so it is headless-testable. */
export function webExportWarnings(rawRegions: unknown, width: number, height: number): string[] {
  const warnings: string[] = []
  for (const r of normalizeWebRegions(rawRegions, width, height)) {
    if (r.kind === 'hotspot' && !webSafeHref(r.href || '')) {
      warnings.push('Hotspot "' + (r.name || r.id) + '" has no valid link and will be omitted from the image map')
    }
  }
  return warnings
}

/** Responsive layout stylesheet (Fireworks "HTML and CSS" bundle): one rule
 *  per slice with percentage positioning, mirroring buildWebLayoutHtml's
 *  classes. Pure so the pair stays reproducible and testable. */
export function layoutSliceClass(index: number): string {
  return 'slice-' + String(index + 1).padStart(3, '0')
}
export function buildWebLayoutCss(rawRegions: unknown, width: number, height: number): string {
  const pct = (value: number, dim: number) => Math.round(value * 100000 / dim) / 1000 + '%'
  const slices = normalizeWebRegions(rawRegions, width, height).filter(r => r.kind === 'slice')
  const rules = slices.map((r, i) =>
    '.' + layoutSliceClass(i) + ' {position:absolute;left:' + pct(r.x, width) + ';top:' + pct(r.y, height)
      + ';width:' + pct(r.width, width) + ';height:' + pct(r.height, height) + '}')
  return [
    '.studio-layout {position:relative;width:100%;max-width:' + width + 'px}',
    '.studio-base {width:100%;height:auto;display:block}',
    ...rules,
    '',
  ].join('\n')
}

/** Full layout export (Fireworks "HTML and images"): the document as a
 *  responsive HTML layout — one class-placed img per slice over the full
 *  image, positioned by the companion stylesheet in percentages so the
 *  layout scales. Hotspots stay in the image map, never in the layout. */
export function buildWebLayoutHtml(plan: WebExportPlan, rawRegions: unknown, width: number, height: number): string {
  const slices = normalizeWebRegions(rawRegions, width, height).filter(r => r.kind === 'slice')
  const cells = slices.map((r, i) =>
    '  <img src="' + escapeWebHtml(plan.slices[i] ? plan.slices[i].filename : '') + '" alt="' + escapeWebHtml(r.alt || r.name)
      + '" width="' + r.width + '" height="' + r.height + '" class="' + layoutSliceClass(i) + '">')
  return [
    '<!doctype html>', '<html lang="en">', '<head>', '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width,initial-scale=1">',
    '  <link rel="stylesheet" href="' + escapeWebHtml(plan.cssName) + '">',
    '  <title>Exported web layout</title>', '</head>', '<body>',
    '  <div class="studio-layout">',
    '    <img src="' + escapeWebHtml(plan.fullName) + '" alt="Exported artwork" width="'
      + width + '" height="' + height + '" class="studio-base">',
    ...cells,
    '  </div>', '</body>', '</html>', '',
  ].join('\n')
}
