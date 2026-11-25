/**
 * Vector-preserving PDF export.
 *
 * Shape layers with native geometry are emitted as real PDF paths. Text,
 * Smart Objects, rasters and effect-baked shapes are embedded as transparent
 * PNG layers. A document whose appearance depends on adjustment layers,
 * clipping groups, Blend If, a channel target or a blend mode PDF cannot
 * express falls back to the flattened page writer.
 *
 * PDF has no notion of the editor's live layer objects, so this is a visual
 * export: the paths are editable in vector tools, but they are not linked back
 * to the document. Text remains raster because the editor uses system fonts
 * and does not bundle embeddable font files.
 */
import {
  BlendMode as PdfBlendMode,
  LineCapStyle,
  LineJoinStyle,
  PDFDocument,
  rgb,
  setLineJoin,
  type PDFPage,
} from 'pdf-lib'
import type { BlendMode, Layer, PsDocument, ShapeSpec } from '../types'
import { applyPdfMetadata, MAX_PDF_PAGE_POINTS, type PdfMetadata } from './pdf-pages'
import { canvasPageSourcesToPdf, defaultPdfMetadata } from './pdf-multipage-export'

const MAX_LAYER_PIXELS = 100_000_000
/** Standard cubic approximation of a quarter circle. */
const KAPPA = 0.5522847498307936

export interface VectorPdfOptions {
  metadata?: PdfMetadata
  /** Document resolution in pixels per inch; defaults to the document value. */
  ppi?: number
  /** Output scale relative to document pixels; default 1. */
  scale?: number
  /** JPEG quality for the flattened fallback, 0..1; default 0.92. */
  quality?: number
  /** Prepared document-space surface with masks, vector masks, FX and filters baked in. */
  prepareLayer: (layer: Layer) => HTMLCanvasElement | null
  /** Full flattened composite, used only when vectors cannot be preserved. */
  flatten: () => HTMLCanvasElement
}

export interface VectorPdfResult {
  blob: Blob
  /** Layers emitted as native PDF vector paths. */
  vectorLayers: number
  /** Layers embedded as transparent raster images. */
  rasterLayers: number
  /** True when the whole page had to be flattened. */
  flattened: boolean
  /** Human-readable reason for a flattened fallback. */
  reason?: string
}

interface PdfColor {
  color: ReturnType<typeof rgb>
  alpha: number
}

interface LayerSurface {
  canvas: HTMLCanvasElement
  x: number
  y: number
}

const PDF_BLEND_MODES: Record<BlendMode, PdfBlendMode | null> = {
  normal: PdfBlendMode.Normal,
  multiply: PdfBlendMode.Multiply,
  screen: PdfBlendMode.Screen,
  overlay: PdfBlendMode.Overlay,
  darken: PdfBlendMode.Darken,
  lighten: PdfBlendMode.Lighten,
  'color-dodge': PdfBlendMode.ColorDodge,
  'color-burn': PdfBlendMode.ColorBurn,
  'linear-dodge': null,
  'hard-light': PdfBlendMode.HardLight,
  'soft-light': PdfBlendMode.SoftLight,
  difference: PdfBlendMode.Difference,
  exclusion: PdfBlendMode.Exclusion,
  hue: null,
  saturation: null,
  color: null,
  luminosity: null,
}

/** Map an editor blend mode to a PDF blend mode, or null when PDF cannot express it. */
export function pdfBlendModeFor(mode: BlendMode): PdfBlendMode | null {
  return PDF_BLEND_MODES[mode] ?? null
}

/** True when a shape layer can be emitted as a native PDF path without losing effects. */
export function isVectorShapeLayer(layer: Layer): layer is Layer & { shape: ShapeSpec } {
  if (layer.kind !== 'shape' || !layer.shape) return false
  const spec = layer.shape
  if (spec.shape === 'line') {
    // Lines are painted with one stroke operation, so layer opacity and blend
    // apply exactly as they do on the canvas.
    if (!spec.stroke && !spec.fill) return false
    if ((spec.strokeOpacity ?? 100) <= 0) return false
    const color = parsePdfColor(spec.stroke || spec.fill || '#ffffff')
    if (!color || color.alpha <= 0) return false
    // Arrowheads are a second paint operation; like fill+stroke below, only
    // keep them vector when the layer composites once.
    if ((spec.arrowStart || spec.arrowEnd) &&
        ((layer.opacity ?? 100) < 100 || layer.blendMode !== 'normal')) return false
    return true
  }
  const fillRequested = !!spec.fill && !isNoColor(spec.fill) && (spec.fillOpacity ?? 100) > 0
  const strokeRequested = !!spec.stroke && !isNoColor(spec.stroke) &&
    (spec.strokeWidth ?? 0) > 0 && (spec.strokeOpacity ?? 100) > 0
  if (!fillRequested && !strokeRequested) return false
  const fill = fillRequested ? parsePdfColor(spec.fill!) : null
  const stroke = strokeRequested ? parsePdfColor(spec.stroke!) : null
  // PDF cannot represent CSS named/HSL colors here. Rasterize instead of
  // silently substituting black.
  if ((fillRequested && !fill) || (strokeRequested && !stroke)) return false
  const paintsFill = !!fill && fill.alpha > 0
  const paintsStroke = !!stroke && stroke.alpha > 0
  if (!paintsFill && !paintsStroke) return false
  // PDF only has centered strokes. Inside/outside alignment needs the editor's
  // clipping/punch-out pass, so that single layer is rasterized instead.
  if (paintsStroke && (spec.strokeAlign === 'inside' || spec.strokeAlign === 'outside')) return false
  if (layer.maskEnabled && layer.mask) return false
  if (layer.vectorMask && layer.vectorMask.enabled !== false) return false
  if (layer.fx) return false
  if (layer.smartFilters?.length) return false
  // A fill and a stroke are two paint operations. The canvas renderer applies
  // layer opacity/blend to their combined result, while PDF applies it to each
  // operation. Rasterize that one layer when the difference could show.
  if (paintsFill && paintsStroke && ((layer.opacity ?? 100) < 100 || layer.blendMode !== 'normal')) {
    return false
  }
  return true
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

function num(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const rounded = Math.round(value * 1000) / 1000
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

function point(x: number, y: number): string {
  return `${num(x)} ${num(y)}`
}

function rectPath(x: number, y: number, w: number, h: number): string {
  return `M ${point(x, y)} L ${point(x + w, y)} L ${point(x + w, y + h)} L ${point(x, y + h)} Z`
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  const kx = rx * KAPPA
  const ky = ry * KAPPA
  return [
    `M ${point(cx + rx, cy)}`,
    `C ${point(cx + rx, cy + ky)} ${point(cx + kx, cy + ry)} ${point(cx, cy + ry)}`,
    `C ${point(cx - kx, cy + ry)} ${point(cx - rx, cy + ky)} ${point(cx - rx, cy)}`,
    `C ${point(cx - rx, cy - ky)} ${point(cx - kx, cy - ry)} ${point(cx, cy - ry)}`,
    `C ${point(cx + kx, cy - ry)} ${point(cx + rx, cy - ky)} ${point(cx + rx, cy)}`,
    'Z',
  ].join(' ')
}

function roundedRectPath(x: number, y: number, w: number, h: number, radius: number): string {
  const r = Math.min(Math.max(0, radius), Math.abs(w) / 2, Math.abs(h) / 2)
  if (r <= 0) return rectPath(x, y, w, h)
  const k = r * KAPPA
  return [
    `M ${point(x + r, y)}`,
    `L ${point(x + w - r, y)}`,
    `C ${point(x + w - r + k, y)} ${point(x + w, y + r - k)} ${point(x + w, y + r)}`,
    `L ${point(x + w, y + h - r)}`,
    `C ${point(x + w, y + h - r + k)} ${point(x + w - r + k, y + h)} ${point(x + w - r, y + h)}`,
    `L ${point(x + r, y + h)}`,
    `C ${point(x + r - k, y + h)} ${point(x, y + h - r + k)} ${point(x, y + h - r)}`,
    `L ${point(x, y + r)}`,
    `C ${point(x, y + r - k)} ${point(x + r - k, y)} ${point(x + r, y)}`,
    'Z',
  ].join(' ')
}

/**
 * Convert a shape spec to an SVG path in document coordinates (Y grows down).
 * The path mirrors `traceShapePath` so fills, strokes and dashes land in the
 * same place as the canvas renderer.
 */
export function shapePathData(spec: ShapeSpec): string {
  const { x, y, w, h, shape } = spec
  if (shape === 'path' && spec.pathAnchors?.length) {
    const a = spec.pathAnchors
    let d = `M ${point(a[0].x, a[0].y)}`
    for (let i = 1; i < a.length; i++) {
      const p0 = a[i - 1], p1 = a[i]
      d += ` C ${point(p0.x + p0.outX, p0.y + p0.outY)} ${point(p1.x + p1.inX, p1.y + p1.inY)} ${point(p1.x, p1.y)}`
    }
    if (spec.pathClosed && a.length >= 2) {
      const p0 = a[a.length - 1], p1 = a[0]
      d += ` C ${point(p0.x + p0.outX, p0.y + p0.outY)} ${point(p1.x + p1.inX, p1.y + p1.inY)} ${point(p1.x, p1.y)} Z`
    }
    return d
  }
  if (shape === 'ellipse') {
    return ellipsePath(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2))
  }
  if (shape === 'line') {
    return `M ${point(x, y)} L ${point(x + w, y + h)}`
  }
  if (shape === 'rounded-rect') {
    return roundedRectPath(x, y, w, h, spec.radius)
  }
  if (shape === 'triangle' || shape === 'polygon' || shape === 'star') {
    const cx = x + w / 2
    const cy = y + h / 2
    const rx = Math.abs(w) / 2
    const ry = Math.abs(h) / 2
    const sides = shape === 'triangle' ? 3 : Math.max(3, Math.min(32, Math.round(spec.sides || 5)))
    const star = shape === 'star'
    const points = star ? sides * 2 : sides
    const inset = Math.max(0.05, Math.min(0.95, (spec.starInset || 45) / 100))
    const commands: string[] = []
    for (let i = 0; i < points; i++) {
      const outer = !star || i % 2 === 0
      const rr = outer ? 1 : inset
      const a = -Math.PI / 2 + (i * Math.PI * 2) / points
      const px = cx + Math.cos(a) * rx * rr
      const py = cy + Math.sin(a) * ry * rr
      commands.push(`${i === 0 ? 'M' : 'L'} ${point(px, py)}`)
    }
    commands.push('Z')
    return commands.join(' ')
  }
  return rectPath(x, y, w, h)
}

function isNoColor(value: string): boolean {
  const v = value.trim().toLowerCase()
  return v === 'transparent' || v === 'none'
}

function parsePdfColor(value: string): PdfColor | null {
  const v = value.trim().toLowerCase()
  if (!v || isNoColor(v)) return null
  if (v.startsWith('#')) {
    const hex = v.slice(1)
    const expand = (text: string) => parseInt(text.length === 1 ? text + text : text, 16)
    if (hex.length === 3 || hex.length === 4) {
      const r = expand(hex[0]), g = expand(hex[1]), b = expand(hex[2])
      const a = hex.length === 4 ? expand(hex[3]) / 255 : 1
      if (![r, g, b, a].every(Number.isFinite)) return null
      return { color: rgb(r / 255, g / 255, b / 255), alpha: clamp01(a) }
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = expand(hex.slice(0, 2)), g = expand(hex.slice(2, 4)), b = expand(hex.slice(4, 6))
      const a = hex.length === 8 ? expand(hex.slice(6, 8)) / 255 : 1
      if (![r, g, b, a].every(Number.isFinite)) return null
      return { color: rgb(r / 255, g / 255, b / 255), alpha: clamp01(a) }
    }
    return null
  }
  const match = /^rgba?\(([^)]+)\)$/.exec(v)
  if (!match) return null
  const parts = match[1].split(',').map(part => part.trim())
  if (parts.length < 3) return null
  const channel = (text: string) => {
    const parsed = Number.parseFloat(text)
    if (!Number.isFinite(parsed)) return NaN
    return clamp01(text.endsWith('%') ? parsed / 100 : parsed / 255)
  }
  const r = channel(parts[0]), g = channel(parts[1]), b = channel(parts[2])
  const a = parts[3] === undefined
    ? 1
    : clamp01(parts[3].endsWith('%')
      ? Number.parseFloat(parts[3]) / 100
      : Number.parseFloat(parts[3]))
  if (![r, g, b, a].every(Number.isFinite)) return null
  return { color: rgb(r, g, b), alpha: a }
}

function colorOrBlack(value: string): PdfColor {
  return parsePdfColor(value) ?? { color: rgb(0, 0, 0), alpha: 1 }
}

function shapeDashArray(spec: ShapeSpec, strokeWidth: number): number[] {
  const w = Math.max(1, strokeWidth)
  if (spec.dash === 'dashed') return [w * 3, w * 2]
  if (spec.dash === 'dotted') return [w * 0.25, w * 1.8]
  if (spec.dash === 'custom') {
    return [Math.max(1, spec.dashLength ?? 12), Math.max(1, spec.gapLength ?? 8)]
  }
  return []
}

function pdfLineCap(cap: CanvasLineCap | undefined): LineCapStyle {
  if (cap === 'round') return LineCapStyle.Round
  if (cap === 'square') return LineCapStyle.Projecting
  return LineCapStyle.Butt
}

function arrowPathData(spec: ShapeSpec): string | null {
  if (spec.shape !== 'line' || (!spec.arrowStart && !spec.arrowEnd)) return null
  const x0 = spec.x, y0 = spec.y, x1 = spec.x + spec.w, y1 = spec.y + spec.h
  const angle = Math.atan2(y1 - y0, x1 - x0)
  const len = Math.max(8, (spec.strokeWidth || 2) * 4)
  const spread = Math.PI / 7
  const commands: string[] = []
  const add = (x: number, y: number, a: number) => {
    commands.push(`M ${point(x, y)} L ${point(x - Math.cos(a - spread) * len, y - Math.sin(a - spread) * len)}`)
    commands.push(`M ${point(x, y)} L ${point(x - Math.cos(a + spread) * len, y - Math.sin(a + spread) * len)}`)
  }
  if (spec.arrowEnd) add(x1, y1, angle)
  if (spec.arrowStart) add(x0, y0, angle + Math.PI)
  return commands.join(' ')
}

function drawVectorShape(
  page: PDFPage,
  spec: ShapeSpec,
  layerOpacity: number,
  blendMode: PdfBlendMode | undefined,
  pageHeight: number,
  pointsPerPixel: number,
): void {
  const common = {
    x: 0,
    y: pageHeight,
    scale: pointsPerPixel,
    blendMode,
  }

  if (spec.shape === 'line') {
    const stroke = colorOrBlack(spec.stroke || spec.fill || '#ffffff')
    const strokeOpacity = clamp01((spec.strokeOpacity ?? 100) / 100) * stroke.alpha * layerOpacity
    if (strokeOpacity <= 0) return
    const width = Math.max(0.01, spec.strokeWidth || 2)
    const dash = shapeDashArray(spec, width)
    const lineCap = pdfLineCap(spec.lineCap ?? 'round')
    page.drawSvgPath(shapePathData(spec), {
      ...common,
      borderColor: stroke.color,
      borderWidth: width,
      borderOpacity: strokeOpacity,
      borderDashArray: dash.length ? dash : undefined,
      borderLineCap: lineCap,
    })
    const arrows = arrowPathData(spec)
    if (arrows) {
      // The canvas renderer clears the dash pattern before drawing arrowheads.
      page.drawSvgPath(arrows, {
        ...common,
        borderColor: stroke.color,
        borderWidth: width,
        borderOpacity: strokeOpacity,
        borderLineCap: lineCap,
      })
    }
    return
  }

  const fill = spec.fill && !isNoColor(spec.fill) ? colorOrBlack(spec.fill) : null
  const stroke = spec.stroke && !isNoColor(spec.stroke) ? colorOrBlack(spec.stroke) : null
  const fillOpacity = fill
    ? clamp01((spec.fillOpacity ?? 100) / 100) * fill.alpha * layerOpacity
    : 0
  const strokeWidth = Math.max(0, spec.strokeWidth ?? 0)
  const strokeOpacity = stroke && strokeWidth > 0
    ? clamp01((spec.strokeOpacity ?? 100) / 100) * stroke.alpha * layerOpacity
    : 0
  const paintFill = !!fill && fillOpacity > 0
  const paintStroke = !!stroke && strokeOpacity > 0
  if (!paintFill && !paintStroke) return

  const dash = paintStroke ? shapeDashArray(spec, strokeWidth) : []
  page.drawSvgPath(shapePathData(spec), {
    ...common,
    color: paintFill ? fill!.color : undefined,
    opacity: paintFill && fillOpacity < 1 ? fillOpacity : undefined,
    borderColor: paintStroke ? stroke!.color : undefined,
    borderWidth: paintStroke ? strokeWidth : undefined,
    borderOpacity: paintStroke && strokeOpacity < 1 ? strokeOpacity : undefined,
    borderDashArray: paintStroke && dash.length ? dash : undefined,
  })
}

function surfaceFor(
  layer: Layer,
  prepareLayer: (layer: Layer) => HTMLCanvasElement | null,
): LayerSurface | null {
  if (layer.kind === 'raster' && layer.canvas) {
    const needsPrepared = (layer.maskEnabled && layer.mask) ||
      (layer.vectorMask && layer.vectorMask.enabled !== false) ||
      !!layer.fx
    if (!needsPrepared) {
      return { canvas: layer.canvas, x: layer.offsetX ?? 0, y: layer.offsetY ?? 0 }
    }
  }
  const prepared = prepareLayer(layer)
  return prepared ? { canvas: prepared, x: 0, y: 0 } : null
}

function fallbackReason(doc: PsDocument, layers: readonly Layer[]): string | null {
  if (doc.channelTarget && doc.channelTarget !== 'composite') return 'a channel target is active'
  if (doc.channelView && doc.channelView !== 'rgb') return 'the channel view is not RGB'
  if (doc.previewAdjustment) return 'a live adjustment preview is active'
  if (doc.previewFilter) return 'a live filter preview is active'
  if (doc._stroke) return 'a brush stroke is in progress'
  if (doc._liveDrag) return 'a layer drag is in progress'
  const visible = layers.filter(layer => layer.visible && (layer.opacity ?? 100) > 0)
  if (visible.some(layer => layer.clipped)) return 'clipped layers require group compositing'
  if (visible.some(layer => layer.kind === 'adjustment')) return 'adjustment layers affect the composite below them'
  if (visible.some(layer => layer.blendIf)) return 'Blend If ranges depend on the backdrop'
  for (const layer of visible) {
    if (pdfBlendModeFor(layer.blendMode) === null) {
      return `the "${layer.blendMode}" blend mode is not available in PDF`
    }
  }
  return null
}

function assertPageSize(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid PDF page dimensions')
  }
  if (width > MAX_PDF_PAGE_POINTS || height > MAX_PDF_PAGE_POINTS) {
    throw new Error('PDF page dimensions exceed supported limits')
  }
}

async function encodePng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG encoding failed')), 'image/png')
  })
  if (blob.type !== 'image/png') throw new Error('PDF layer export requires PNG data')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
    throw new Error('Invalid PNG for PDF layer')
  }
  return bytes
}

async function flattenedPdf(
  doc: PsDocument,
  reason: string,
  width: number,
  height: number,
  ppi: number,
  quality: number,
  options: VectorPdfOptions,
): Promise<VectorPdfResult> {
  const canvas = options.flatten()
  if (!canvas || !canvas.width || !canvas.height) throw new Error('PDF flatten failed')
  const blob = await canvasPageSourcesToPdf([{ canvas, width, height }], ppi, quality, {
    metadata: options.metadata,
  })
  return { blob, vectorLayers: 0, rasterLayers: 0, flattened: true, reason }
}

/**
 * Write one PDF page from the active document. Shape layers stay vectors when
 * possible; every other layer is rasterized on its own transparent surface so
 * it keeps its layer order, opacity and PDF-supported blend mode.
 */
export async function documentToVectorPdf(
  doc: PsDocument,
  options: VectorPdfOptions,
): Promise<VectorPdfResult> {
  const ppi = Number.isFinite(options.ppi) && (options.ppi ?? 0) > 0
    ? options.ppi!
    : (doc.resolutionPpi ?? 72)
  const scale = options.scale ?? 1
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid PDF scale')
  const quality = options.quality ?? 0.92
  if (!Number.isFinite(quality) || quality <= 0 || quality > 1) throw new Error('Invalid PDF quality')
  if (!Number.isFinite(doc.width) || !Number.isFinite(doc.height) ||
      doc.width <= 0 || doc.height <= 0 || doc.width * doc.height > 100_000_000) {
    throw new Error('Invalid PDF page dimensions')
  }

  const pointsPerPixel = 72 / ppi * scale
  const width = doc.width * pointsPerPixel
  const height = doc.height * pointsPerPixel
  assertPageSize(width, height)

  const layers = doc.activeArtboardId
    ? doc.layers.filter(layer => layer.artboardId === undefined || layer.artboardId === doc.activeArtboardId)
    : doc.layers
  const reason = fallbackReason(doc, layers)
  if (reason) return flattenedPdf(doc, reason, width, height, ppi, quality, options)
  if (!layers.some(layer => layer.visible && (layer.opacity ?? 100) > 0 && isVectorShapeLayer(layer))) {
    return flattenedPdf(doc, 'no visible shape layer has native vector geometry', width, height, ppi, quality, options)
  }

  const pdf = await PDFDocument.create()
  const page = pdf.addPage([width, height])
  // Closed shapes are stroked with round joins in the canvas renderer.
  page.pushOperators(setLineJoin(LineJoinStyle.Round))
  page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1) })

  let vectorLayers = 0
  let rasterLayers = 0
  for (const layer of layers) {
    if (!layer.visible) continue
    const opacity = clamp01((layer.opacity ?? 100) / 100)
    if (opacity <= 0) continue
    const blend = pdfBlendModeFor(layer.blendMode)
    if (blend === null) {
      // Defensive: fallbackReason() already rejects unsupported modes.
      return flattenedPdf(doc, `the "${layer.blendMode}" blend mode is not available in PDF`,
        width, height, ppi, quality, options)
    }
    const drawBlend = blend === PdfBlendMode.Normal ? undefined : blend

    if (isVectorShapeLayer(layer)) {
      drawVectorShape(page, layer.shape, opacity, drawBlend, height, pointsPerPixel)
      vectorLayers++
      continue
    }

    const surface = surfaceFor(layer, options.prepareLayer)
    if (!surface) continue
    const canvas = surface.canvas
    if (!canvas.width || !canvas.height || canvas.width * canvas.height > MAX_LAYER_PIXELS) {
      throw new Error('A layer is too large for PDF export')
    }
    const png = await encodePng(canvas)
    const image = await pdf.embedPng(png)
    const drawWidth = canvas.width * pointsPerPixel
    const drawHeight = canvas.height * pointsPerPixel
    page.drawImage(image, {
      x: surface.x * pointsPerPixel,
      y: height - (surface.y + canvas.height) * pointsPerPixel,
      width: drawWidth,
      height: drawHeight,
      opacity: opacity < 1 ? opacity : undefined,
      blendMode: drawBlend,
    })
    rasterLayers++
  }

  applyPdfMetadata(pdf, defaultPdfMetadata(options.metadata))
  const bytes = await pdf.save({ useObjectStreams: true, addDefaultPage: false })
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return {
    blob: new Blob([buffer], { type: 'application/pdf' }),
    vectorLayers,
    rasterLayers,
    flattened: false,
  }
}
