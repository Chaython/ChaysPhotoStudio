// Native PDF text and vector recovery. This is deliberately conservative:
// only axis-aligned text runs and simple solid-color paths become editable.
// The PDF.js-rendered raster reference stays authoritative for effects, images,
// glyph substitutions, patterns, clipping, forms, and anything not representable
// by the editor's native TextSpec / ShapeSpec structures.
import type { ParsedDocumentLayer } from './document-parser-types'
import { pdfAnnotationIdentity } from './pdf-annotation-identity'
import type {
  PathAnchor, PdfSourceNamedDestination, PdfSourceOutline, PdfSourceOutlineDest,
} from '../types'

/**
 * Evidence that a recovery was not complete.
 *
 * A skipped or partly recovered object cannot be written back into an export
 * that no longer has the bytes of the source, so the import records the page
 * (or the whole document) and the PDF export fails closed for it.
 */
export interface PdfRecoveryStatus {
  /** True when something was skipped, truncated or could not be mapped. */
  incomplete: boolean
}

/** Create the status record of one recovery. */
export function pdfRecoveryStatus(): PdfRecoveryStatus {
  return { incomplete: false }
}

/** Annotation types the editor keeps inside the imported page image because
 * they cannot be recovered as editable objects.
 *
 * They stay annotations of the exported page: the editor cannot edit them, but
 * a PDF export writes them back with their own appearance and their own
 * action.
 */
export const pdfUnsupportedAnnotationTypes = new Map<string, string>([
  ['Caret', 'caret marks'],
  ['Watermark', 'watermarks'],
  ['Popup', 'pop-up notes'],
  ['Screen', 'screen annotations'],
  ['Movie', 'movie annotations'],
  ['Sound', 'sound annotations'],
  ['3D', '3D annotations'],
  ['PrinterMark', 'printer marks'],
  ['TrapNet', 'trap nets'],
  ['Redact', 'redactions'],
  ['RichMedia', 'rich media'],
  ['Projection', 'projections'],
])

/**
 * Build the import warning for annotation types that stay in the page image.
 * Returns null when every annotation was recovered.
 */
export function pdfUnsupportedAnnotationWarning(
  counts: ReadonlyMap<string, number>,
): string | null {
  const parts = [...counts.entries()]
    .filter(([subtype]) => pdfUnsupportedAnnotationTypes.has(subtype))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([subtype, count]) => `${pdfUnsupportedAnnotationTypes.get(subtype)} (${count})`)
  if (!parts.length) return null
  return `Annotations the editor cannot edit stay inside the imported page image and are written back as annotations of the export: ${parts.join(', ')}.`
}

// PDF.js 6.4.299 OPS (public pdfjsLib.OPS) and DrawOPS from its evaluator.
export interface PdfOps {
  save: number; restore: number; transform: number
  setLineWidth: number; setFillRGBColor: number; setStrokeRGBColor: number
  setLineCap?: number; setLineJoin?: number; setMiterLimit?: number
  setFillGray: number; setStrokeGray: number
  setFillCMYKColor: number; setStrokeCMYKColor: number
  constructPath: number; clip: number; eoClip: number; setGState: number
  beginGroup: number; endGroup: number
  /** Image operators are optional so existing text/vector harnesses keep working. */
  paintImageXObject?: number; paintInlineImageXObject?: number
  paintImageXObjectRepeat?: number; paintInlineImageXObjectGroup?: number
  paintFormXObjectBegin?: number; paintFormXObjectEnd?: number
  beginAnnotation?: number; endAnnotation?: number
  /** Text operators are optional so existing harnesses keep working. */
  setTextRenderingMode?: number; showText?: number
}
export interface PdfOperatorList {
  fnArray: ArrayLike<number>
  argsArray: ArrayLike<any>
}
export interface PdfTextItem {
  str?: string
  transform?: number[]
  width?: number
  height?: number
  fontName?: string
  dir?: string
}
export interface PdfTextContent {
  items: PdfTextItem[]
  styles?: Record<string, { fontFamily?: string; ascent?: number; descent?: number }>
}

export type PdfMatrix = readonly [number, number, number, number, number, number]
const ID: PdfMatrix = [1, 0, 0, 1, 0, 0]
const MAX_TEXT = 120
const MAX_VECTOR = 120
const MAX_IMAGE = 80
const MAX_ITEMS = 12000
const MAX_OPS = 140000
const MAX_PATH_NUMBERS = 3200

function multiply(a: PdfMatrix, b: PdfMatrix): PdfMatrix {
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ]
}
function finiteMatrix(a: unknown): a is PdfMatrix {
  if (!(Array.isArray(a) || ArrayBuffer.isView(a))) return false
  const matrix = a as ArrayLike<number>
  return matrix.length >= 6 && Array.from({ length: 6 }, (_, i) => matrix[i]).every(Number.isFinite)
}
function pt(m: PdfMatrix, x: number, y: number) {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }
}
function bounded(x: number, y: number, width: number, height: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= width * 8 + 8192 &&
    Math.abs(y) <= height * 8 + 8192
}
function colorFrom(args: unknown, mode: 'rgb' | 'gray' | 'cmyk'): string | null {
  const raw = Array.isArray(args) ? args : []
  // PDF.js may already resolve color operators to CSS hex strings.
  if (raw.length === 1 && typeof raw[0] === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw[0])) {
    return raw[0].toLowerCase()
  }
  // PDF.js has historically emitted separate channels and packed Uint8 arrays.
  const values = raw.length === 1 && (Array.isArray(raw[0]) || ArrayBuffer.isView(raw[0]))
    ? Array.from(raw[0] as ArrayLike<number>) : raw
  // Reject malformed components instead of coercing null/strings into colors.
  if (!values.every(v => typeof v === 'number' && Number.isFinite(v))) return null
  const number = values as number[]
  const n = mode === 'gray' ? 1 : mode === 'rgb' ? 3 : 4
  if (number.length < n) return null
  // Packed Uint8 colors are byte values, including channel value 1. Treating
  // 1 as normalized white turned near-black PDF fills into full intensity.
  // PDF.js float channel arguments are instead normalized to [0, 1].
  const packedBytes = raw.length === 1 && (raw[0] instanceof Uint8Array || raw[0] instanceof Uint8ClampedArray)
  const normalized = number.slice(0, n).map(v =>
    Math.max(0, Math.min(1, packedBytes ? v / 255 : v > 1 ? v / 255 : v)))
  const channels = mode === 'gray' ? [normalized[0], normalized[0], normalized[0]]
    : mode === 'rgb' ? normalized.slice(0, 3)
      : [
        (1 - normalized[0]) * (1 - normalized[3]),
        (1 - normalized[1]) * (1 - normalized[3]),
        (1 - normalized[2]) * (1 - normalized[3]),
      ]
  return '#' + channels.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
}

interface PdfPaintState {
  matrix: PdfMatrix
  fill: string | null
  stroke: string | null
  width: number
  lineJoin: 'miter' | 'round' | 'bevel'
  miterLimit: number
  lineCap: 'butt' | 'round' | 'square'
  complex: boolean
}
function baseState(): PdfPaintState {
  return {
    matrix: ID,
    fill: '#000000',
    stroke: '#000000',
    width: 1,
    lineJoin: 'miter',
    miterLimit: 10,
    lineCap: 'butt',
    complex: false,
  }
}

/** The largest singular value of a 2D affine matrix. */
function maxAffineScale(matrix: PdfMatrix): number {
  const a = matrix[0] * matrix[0] + matrix[1] * matrix[1]
  const c = matrix[2] * matrix[2] + matrix[3] * matrix[3]
  const ac = matrix[0] * matrix[2] + matrix[1] * matrix[3]
  const discriminant = Math.sqrt(Math.max(0, (a - c) * (a - c) + 4 * ac * ac))
  const eigenvalue = Math.max(0, (a + c + discriminant) / 2)
  return Math.sqrt(eigenvalue)
}

function readPath(input: unknown, matrix: PdfMatrix, width: number, height: number):
  { anchors: PathAnchor[]; closed: boolean } | null {
  if (!input || typeof input !== 'object' || !('length' in input)) return null
  const raw = input as ArrayLike<number>
  if (raw.length < 5 || raw.length > MAX_PATH_NUMBERS) return null
  const anchors: PathAnchor[] = []
  let i = 0, closed = false, subpaths = 0
  let last = { x: 0, y: 0 }
  const push = (x: number, y: number, incoming?: { x: number; y: number }): boolean => {
    const p = pt(matrix, x, y)
    const q = incoming ? pt(matrix, incoming.x, incoming.y) : p
    if (!bounded(p.x, p.y, width, height) || !bounded(q.x, q.y, width, height)) return false
    anchors.push({ x: p.x, y: p.y, inX: q.x - p.x, inY: q.y - p.y,
      outX: 0, outY: 0, pair: false })
    return true
  }
  const out = (x: number, y: number) => {
    const a = anchors[anchors.length - 1]
    if (!a) return false
    const p = pt(matrix, x, y)
    if (!bounded(p.x, p.y, width, height)) return false
    a.outX = p.x - a.x; a.outY = p.y - a.y
    return true
  }
  while (i < raw.length) {
    const op = raw[i++]
    if (op === 0) { // DrawOPS.moveTo
      if (++subpaths > 1 || i + 1 >= raw.length) return null
      const x = raw[i++], y = raw[i++]
      if (!push(x, y)) return null
      last = { x, y }
    } else if (op === 1) { // lineTo
      if (!subpaths || i + 1 >= raw.length) return null
      const x = raw[i++], y = raw[i++]
      if (!push(x, y)) return null
      last = { x, y }
    } else if (op === 2) { // cubic
      if (!subpaths || i + 5 >= raw.length) return null
      const x1 = raw[i++], y1 = raw[i++], x2 = raw[i++], y2 = raw[i++]
      const x = raw[i++], y = raw[i++]
      if (!out(x1, y1) || !push(x, y, { x: x2, y: y2 })) return null
      last = { x, y }
    } else if (op === 3) { // quadratic
      if (!subpaths || i + 3 >= raw.length) return null
      const qx = raw[i++], qy = raw[i++], x = raw[i++], y = raw[i++]
      const c1 = { x: last.x + 2 / 3 * (qx - last.x), y: last.y + 2 / 3 * (qy - last.y) }
      const c2 = { x: x + 2 / 3 * (qx - x), y: y + 2 / 3 * (qy - y) }
      if (!out(c1.x, c1.y) || !push(x, y, c2)) return null
      last = { x, y }
    } else if (op === 5 || op === 19) { // Rectangle encodings from PDF.js evaluator paths
      if (subpaths || i + 3 >= raw.length) return null
      const x = raw[i++], y = raw[i++], w = raw[i++], h = raw[i++]
      if (!Number.isFinite(w) || !Number.isFinite(h) || w === 0 || h === 0) return null
      subpaths = 1
      if (!push(x, y) || !push(x + w, y) ||
          !push(x + w, y + h) || !push(x, y + h)) return null
      closed = true
      if (i !== raw.length) return null
    } else if (op === 4) {
      closed = true
      if (i !== raw.length) return null // do not invent compound paths
    } else return null
  }
  if (anchors.length < 2 || (closed && anchors.length < 3)) return null
  if (closed && anchors.length >= 2) {
    const a = anchors[0], b = anchors[anchors.length - 1]
    if (Math.hypot(a.x - b.x, a.y - b.y) < 0.001) anchors.pop()
  }
  return anchors.length >= 2 ? { anchors, closed } : null
}

function fontFamily(name: unknown): string {
  if (typeof name !== 'string' || !name.trim()) return 'Arial'
  // Strip subset font prefixes and prevent invalid CSS font shorthands.
  const cleaned = name.replace(/^[A-Z]{6}\+/, '').replace(/[;"'\\]/g, '').trim()
  return cleaned.slice(0, 90) || 'Arial'
}

/**
 * The text runs of a page with the way they were painted.
 *
 * A scanned page often carries a text layer that is never painted: the text
 * rendering mode 3 keeps the words searchable without showing them. The
 * operator list of the page says which runs were painted that way, so the
 * import can keep such a run invisible instead of printing it over the scan.
 */
interface PdfTextRun {
  text: string
  invisible: boolean
}

function pdfTextRuns(list: PdfOperatorList, ops: PdfOps): PdfTextRun[] {
  const runs: PdfTextRun[] = []
  const showText = ops.showText
  if (showText === undefined) return runs
  const length = Math.min(list.fnArray.length, list.argsArray.length, MAX_OPS)
  let mode = 0
  for (let index = 0; index < length; index++) {
    const fn = list.fnArray[index]
    if (fn === ops.setTextRenderingMode) {
      const value = Number(list.argsArray[index]?.[0])
      mode = Number.isFinite(value) ? value : 0
      continue
    }
    if (fn !== showText) continue
    const glyphs = list.argsArray[index]?.[0]
    if (!Array.isArray(glyphs)) continue
    let text = ''
    for (const glyph of glyphs) {
      const unicode = (glyph as { unicode?: unknown } | null | undefined)?.unicode
      if (typeof unicode === 'string') text += unicode
      else if (typeof unicode === 'number') text += String.fromCharCode(unicode)
    }
    runs.push({ text, invisible: mode === 3 })
  }
  return runs
}

/** The words of a text run, without the spaces a layout may add. */
function pdfTextKey(text: string): string {
  return text.replace(/\s+/g, '')
}

/**
 * The text of a page that the source did not paint.
 *
 * The text of a page and the text runs of its operator list describe the same
 * words in the same order, so the runs are matched to the text items to learn
 * which items were painted invisibly. A text item that cannot be matched keeps
 * its painted look, because a wrong guess would hide words the reader expects
 * to see.
 */
export function pdfInvisibleTextIndexes(
  list: PdfOperatorList, ops: PdfOps, items: readonly PdfTextItem[],
): Set<number> {
  const invisible = new Set<number>()
  const runs = pdfTextRuns(list, ops)
  if (!runs.length || !items.length) return invisible
  let runIndex = 0
  for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
    const item = items[itemIndex]
    const text = pdfTextKey(typeof item?.str === 'string' ? item.str : '')
    // A text item without words carries no run of its own.
    if (!text) continue
    let matched = 0
    let key = ''
    while (runIndex < runs.length) {
      const run = runs[runIndex]
      key += pdfTextKey(run.text)
      matched++
      runIndex++
      if (key === text) break
      if (!text.startsWith(key)) {
        // The run belongs to another item, so this one stays as it was.
        runIndex -= matched
        matched = 0
        break
      }
    }
    if (!matched) continue
    let hidden = true
    for (let offset = 1; offset <= matched; offset++) {
      if (!runs[runIndex - offset].invisible) {
        hidden = false
        break
      }
    }
    if (hidden) invisible.add(itemIndex)
  }
  return invisible
}

export function pdfEditableText(
  content: PdfTextContent, viewport: PdfMatrix, width: number, height: number, pageNumber: number,
  invisible?: ReadonlySet<number>,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  const items = Array.isArray(content.items) ? content.items : []
  for (const [itemIndex, item] of items.slice(0, MAX_ITEMS).entries()) {
    if (layers.length >= MAX_TEXT) break
    if (!item?.str || item.str.trim().length === 0 ||
        item.str.length > 2000 || !finiteMatrix(item.transform)) continue
    const tr = multiply(viewport, item.transform as PdfMatrix)
    // The native text renderer has no glyph-level rotation/skew or bidi support.
    // Keep these on the PDF-rendered reference, rather than distort them.
    const size = Math.hypot(tr[2], tr[3])
    if (!Number.isFinite(size) || size < 1 || size > 1024 ||
        Math.abs(tr[1]) > size * 0.015 || Math.abs(tr[2]) > size * 0.015 ||
        tr[0] <= 0 || tr[3] >= 0 || item.dir === 'ttb' || item.dir === 'rtl') continue
    const x = tr[4], y = tr[5] - size * 0.85
    if (!bounded(x, y, width, height)) continue
    const horizontalScale = Math.hypot(tr[0], tr[1])
    const sourceTextWidth = typeof item.width === 'number' && Number.isFinite(item.width) && item.width > 0
      ? item.width * horizontalScale
      : item.str.length * size * 0.6
    const sourceCanvasRect = [
      x,
      y,
      Math.max(1, sourceTextWidth),
      Math.max(1, size * 1.2),
    ]
    const name = item.str.replace(/\s+/g, ' ').trim().slice(0, 36)
    const family = fontFamily(content.styles?.[item.fontName ?? '']?.fontFamily)
    layers.push({
      kind: 'text',
      name: `PDF P${pageNumber} · Text: ${name}`,
      visible: false,
      text: {
        content: item.str, x, y, fontSize: size, fontFamily: family,
        color: '#000000', bold: /bold/i.test(family), italic: /italic|oblique/i.test(family),
        align: 'left', lineHeight: 1.2, tracking: 0,
      },
      metadata: { sourceFormat: 'pdf', pageNumber, editableObject: 'text',
        sourceObjectClass: 'content', sourceObjectKind: 'text',
        originalFontName: item.fontName ?? '', sourceTextIndex: itemIndex,
        sourceObjectKey: `pdf:p${pageNumber}:text:${itemIndex}`,
        sourceTextTransform: [...item.transform!], sourceText: item.str, approximateAppearance: true,
        sourceTextWidth, sourceCanvasRect,
        ...(invisible?.has(itemIndex) ? { sourceInvisibleText: true } : {}) },
    })
  }
  return layers
}

/** PDF.js also emits unpainted constructPath instructions followed by fill/stroke.
 * Recover only standalone rectangles whose semantics can be represented safely. */
function pdfRectanglePath(args: unknown): Float32Array | null {
  if (!Array.isArray(args) || !Array.isArray(args[0]) ||
      args[0].length !== 1 || args[0][0] !== 19) return null
  const coords = args[1]
  if (!coords || typeof coords !== 'object' || !('length' in coords)) return null
  const values = Array.from(coords as ArrayLike<number>)
  if (values.length !== 4 || !values.every(Number.isFinite)) return null
  const [x, y, w, h] = values
  if (w === 0 || h === 0) return null
  return new Float32Array([0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 4])
}

export function pdfEditableVectors(
  list: PdfOperatorList, ops: PdfOps, viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
): ParsedDocumentLayer[] {
  const result: ParsedDocumentLayer[] = []
  const stack: PdfPaintState[] = []
  let state = baseState()
  let pendingRect: Float32Array | null = null
  const length = Math.min(list.fnArray.length, list.argsArray.length, MAX_OPS)
  for (let i = 0; i < length && result.length < MAX_VECTOR; i++) {
    const op = list.fnArray[i]
    const args = list.argsArray[i]
    if (op === ops.save) { if (stack.length >= 128) { state.complex = true; continue }; stack.push({ ...state }); continue }
    if (op === ops.restore) {
      // An unmatched restore is malformed; never assume following paths are safe.
      if (!stack.length) { state.complex = true; continue }
      state = stack.pop()!
      continue
    }
    if (op === ops.transform) {
      if (finiteMatrix(args)) {
        const composed = multiply(state.matrix, args as PdfMatrix)
        if (composed.every(Number.isFinite)) state.matrix = composed
        else state.complex = true
      }
      else state.complex = true
      continue
    }
    if (op === ops.setLineWidth) {
      const value = args?.[0]
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) state.complex = true
      else state.width = value
      continue
    }
    if (op === ops.setLineJoin) {
      const value = args?.[0]
      if (value === 0) state.lineJoin = 'miter'
      else if (value === 1) state.lineJoin = 'round'
      else if (value === 2) state.lineJoin = 'bevel'
      else state.complex = true
      continue
    }
    if (op === ops.setMiterLimit) {
      const value = args?.[0]
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) state.complex = true
      else state.miterLimit = value
      continue
    }
    if (op === ops.setLineCap) {
      const value = args?.[0]
      if (value === 0) state.lineCap = 'butt'
      else if (value === 1) state.lineCap = 'round'
      else if (value === 2) state.lineCap = 'square'
      else state.complex = true
      continue
    }
    if (op === ops.setFillRGBColor || op === ops.setFillGray || op === ops.setFillCMYKColor) {
      state.fill = colorFrom(args, op === ops.setFillGray ? 'gray' : op === ops.setFillCMYKColor ? 'cmyk' : 'rgb')
      continue
    }
    if (op === ops.setStrokeRGBColor || op === ops.setStrokeGray || op === ops.setStrokeCMYKColor) {
      state.stroke = colorFrom(args, op === ops.setStrokeGray ? 'gray' : op === ops.setStrokeCMYKColor ? 'cmyk' : 'rgb')
      continue
    }
    if (op === ops.clip || op === ops.eoClip || op === ops.setGState ||
        op === ops.beginGroup || op === ops.endGroup) { state.complex = true; continue }
    // Real PDF.js path operations may be emitted separately from paint ops.
    // Do not recover unsupported/compound paths, which remain in the raster.
    if (op === ops.constructPath && Array.isArray(args) && Array.isArray(args[0])) {
      pendingRect = state.complex ? null : pdfRectanglePath(args)
      if (pendingRect) continue
      // Keep the compact, already-painted constructPath format below.
    }
    const separatePaint = [20, 21, 22, 23, 24, 25, 26, 27].includes(op)
    if (separatePaint && !pendingRect) continue
    if (op !== ops.constructPath && !separatePaint) continue
    if (state.complex) { pendingRect = null; continue }
    const paintOp = separatePaint ? op : args?.[0]
    const pathData = separatePaint ? [pendingRect] : args?.[1]
    if (separatePaint) pendingRect = null
    const fill = [22, 23, 24, 25, 26, 27].includes(paintOp)
    const stroke = [20, 21, 24, 25, 26, 27].includes(paintOp)
    if (!fill && !stroke) continue
    // Unknown/invalid paint cannot be represented faithfully. Do not create
    // transparent or incorrectly colored editable shapes in its place.
    if ((fill && state.fill === null) || (stroke && state.stroke === null)) continue
    // PDF's paint operators can request filling an open path (implicitly closed).
    // Recovered paths must preserve that behavior rather than turning a filled
    // open contour into a different native shape.
    const path = readPath(pathData?.[0], multiply(viewport, state.matrix), width, height)
    if (!path || (fill && !path.closed)) continue
    // Bezier handles can extend beyond endpoints: preserve their full extent.
    const allX = path.anchors.flatMap(a => [a.x, a.x + (a.inX ?? 0), a.x + (a.outX ?? 0)])
    const allY = path.anchors.flatMap(a => [a.y, a.y + (a.inY ?? 0), a.y + (a.outY ?? 0)])
    const minX = Math.min(...allX), minY = Math.min(...allY)
    const maxX = Math.max(...allX), maxY = Math.max(...allY)
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) continue
    const combinedMatrix = multiply(viewport, state.matrix)
    const maxScale = maxAffineScale(combinedMatrix)
    const sw = state.width * maxScale
    if (!Number.isFinite(sw) || sw > 2000) continue
    // PDF strokes are centered on the path. A miter join may extend much
    // farther than half the stroke width, and an anisotropic transform widens
    // the stroke by its largest singular scale. Use the conservative PDF
    // miter limit (or one half-width for round/bevel joins and caps) so a
    // hidden or deleted stroked vector cannot leave visible fragments in the
    // visual-reference raster.
    const joinAllowance = state.lineJoin === 'miter' ? state.miterLimit : 1
    const strokePadding = stroke && sw > 0 ? sw * joinAllowance / 2 : 0
    if (!Number.isFinite(strokePadding) || strokePadding > 10_000) continue
    const paintedMinX = minX - strokePadding
    const paintedMinY = minY - strokePadding
    const paintedMaxX = maxX + strokePadding
    const paintedMaxY = maxY + strokePadding
    result.push({
      kind: 'shape',
      name: `PDF P${pageNumber} · Vector ${result.length + 1}`,
      visible: false,
      shape: {
        shape: 'path', x: minX, y: minY,
        w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY),
        radius: 0, sides: 5, starInset: 50,
        fill: fill ? state.fill : null, fillOpacity: 100,
        stroke: stroke && sw > 0 ? state.stroke : null, strokeWidth: stroke ? sw : 0,
        strokeOpacity: 100, pathAnchors: path.anchors, pathClosed: path.closed,
      },
      metadata: { sourceFormat: 'pdf', pageNumber, editableObject: 'vector',
        sourceObjectClass: 'content', sourceObjectKind: 'vector',
        sourceOperatorIndex: i, sourcePaintOperator: paintOp,
        sourceObjectKey: `pdf:p${pageNumber}:vector:${i}`,
        sourceTransform: [...state.matrix], approximateAppearance: true,
        sourceCanvasRect: [
          paintedMinX,
          paintedMinY,
          Math.max(1, paintedMaxX - paintedMinX),
          Math.max(1, paintedMaxY - paintedMinY),
        ] },
    })
  }
  return result
}


export interface PdfImagePoint {
  x: number
  y: number
}

/** Pixel rectangle inside a decoded PDF.js image atlas. */
export interface PdfImageSourceRect {
  x: number
  y: number
  width: number
  height: number
}

/** One placement of a PDF image XObject or inline image. */
export interface PdfImagePlacement {
  /** PDF.js image object name for XObject images. */
  objId?: string
  /** Inline image payload (the PDF.js `paintInlineImageXObject` argument). */
  inlineImage?: unknown
  /** Sub-rectangle when PDF.js packs several inline images into one atlas. */
  sourceRect?: PdfImageSourceRect
  /** Matrix mapping the image's unit square to rendered page pixels. */
  matrix: PdfMatrix
  /** Corners in rendered page pixels: top-left, top-right, bottom-right, bottom-left. */
  quad: [PdfImagePoint, PdfImagePoint, PdfImagePoint, PdfImagePoint]
  /** Fill alpha active when the image was painted, in [0, 1]. */
  fillAlpha: number
  /** True when clipping, a graphics state or a transparency group was active. */
  approximate: boolean
  sourceOperatorIndex: number
  /** Placement index for repeated/tiled images. */
  repeatIndex?: number
}

interface PdfImageState {
  matrix: PdfMatrix
  complex: boolean
  fillAlpha: number
  annotationDepth: number
}

/**
 * Recover PDF image placements from a PDF.js operator list. The image pixels
 * themselves stay in PDF.js (`page.objs`) so this helper remains pure and can
 * be validated without a DOM. The returned quad uses the editor's smart-object
 * order (TL, TR, BR, BL) and preserves rotation, flips and skew.
 *
 * Stencil image masks and annotation appearance images are intentionally not
 * recovered here: masks are paint colors rather than standalone pictures, and
 * annotation appearances already have dedicated native recovery paths.
 */
export function pdfEditableImages(
  list: PdfOperatorList, ops: PdfOps, viewport: PdfMatrix,
  width: number, height: number,
): PdfImagePlacement[] {
  const result: PdfImagePlacement[] = []
  const stack: PdfImageState[] = []
  let state: PdfImageState = { matrix: ID, complex: false, fillAlpha: 1, annotationDepth: 0 }
  const push = () => {
    if (stack.length >= 128) { state.complex = true; return }
    stack.push({ ...state })
  }
  const restore = () => {
    const previous = stack.pop()
    if (!previous) { state.complex = true; return }
    state = previous
  }
  const readGState = (args: unknown) => {
    if (!Array.isArray(args)) { state.complex = true; return }
    // PDF.js passes the state list as the single operator argument, but some
    // operator-list producers wrap it one level deeper.
    let states: unknown[] = args
    if (states.length === 1 && Array.isArray(states[0]) &&
        Array.isArray((states[0] as unknown[])[0])) {
      states = states[0] as unknown[]
    }
    for (const entry of states) {
      if (!Array.isArray(entry) || entry.length < 2) continue
      const key = entry[0], value = entry[1]
      if (key === 'ca') {
        if (typeof value === 'number' && Number.isFinite(value)) {
          state.fillAlpha = Math.max(0, Math.min(1, value))
        } else state.complex = true
      } else if (key === 'SMask' || key === 'BM' || key === 'TR') {
        // Soft masks, blend modes and transfer functions cannot be carried by
        // the editor's smart-object placement.
        state.complex = true
      }
    }
  }
  const add = (
    relative: PdfMatrix,
    image: { objId?: string; inlineImage?: unknown; sourceRect?: PdfImageSourceRect },
    index: number, repeatIndex?: number,
  ) => {
    if (result.length >= MAX_IMAGE || state.annotationDepth > 0) return
    const combined = multiply(viewport, multiply(state.matrix, relative))
    if (!combined.every(Number.isFinite)) return
    const corners = [
      pt(combined, 0, 1), pt(combined, 1, 1),
      pt(combined, 1, 0), pt(combined, 0, 0),
    ]
    if (!corners.every(corner => bounded(corner.x, corner.y, width, height))) return
    // A collapsed image is not useful as an editable layer.
    const area = Math.abs(
      (corners[1].x - corners[0].x) * (corners[3].y - corners[0].y) -
      (corners[3].x - corners[0].x) * (corners[1].y - corners[0].y))
    if (!(area > 1)) return
    result.push({
      ...image, matrix: combined,
      quad: corners as [PdfImagePoint, PdfImagePoint, PdfImagePoint, PdfImagePoint],
      fillAlpha: state.fillAlpha, approximate: state.complex,
      sourceOperatorIndex: index, repeatIndex,
    })
  }
  const length = Math.min(list.fnArray.length, list.argsArray.length, MAX_OPS)
  for (let i = 0; i < length && result.length < MAX_IMAGE; i++) {
    const op = list.fnArray[i]
    const args = list.argsArray[i]
    if (op === ops.save) { push(); continue }
    if (op === ops.restore) { restore(); continue }
    if (op === ops.transform) {
      if (finiteMatrix(args)) {
        const composed = multiply(state.matrix, args)
        if (composed.every(Number.isFinite)) state.matrix = composed
        else state.complex = true
      } else state.complex = true
      continue
    }
    if (ops.paintFormXObjectBegin !== undefined && op === ops.paintFormXObjectBegin) {
      push()
      const formMatrix = Array.isArray(args) ? args[0] : null
      if (formMatrix) {
        if (finiteMatrix(formMatrix)) {
          const composed = multiply(state.matrix, formMatrix)
          if (composed.every(Number.isFinite)) state.matrix = composed
          else state.complex = true
        } else state.complex = true
      }
      // A form bounding box clips its contents.
      if (Array.isArray(args) && args[1]) state.complex = true
      continue
    }
    if (ops.paintFormXObjectEnd !== undefined && op === ops.paintFormXObjectEnd) {
      restore(); continue
    }
    if (op === ops.setGState) {
      readGState(args)
      continue
    }
    if (op === ops.clip || op === ops.eoClip ||
        op === ops.beginGroup || op === ops.endGroup) {
      state.complex = true
      continue
    }
    if (ops.beginAnnotation !== undefined && op === ops.beginAnnotation) {
      push()
      state.annotationDepth++
      continue
    }
    if (ops.endAnnotation !== undefined && op === ops.endAnnotation) {
      restore()
      continue
    }
    if (ops.paintImageXObject !== undefined && op === ops.paintImageXObject &&
        Array.isArray(args) && typeof args[0] === 'string') {
      add(ID, { objId: args[0] }, i)
      continue
    }
    if (ops.paintInlineImageXObject !== undefined && op === ops.paintInlineImageXObject &&
        Array.isArray(args) && args[0] && typeof args[0] === 'object') {
      add(ID, { inlineImage: args[0] }, i)
      continue
    }
    if (ops.paintImageXObjectRepeat !== undefined && op === ops.paintImageXObjectRepeat &&
        Array.isArray(args) && typeof args[0] === 'string' &&
        typeof args[1] === 'number' && Number.isFinite(args[1]) &&
        typeof args[2] === 'number' && Number.isFinite(args[2]) &&
        Array.isArray(args[3])) {
      const positions = args[3]
      for (let p = 0; p + 1 < positions.length; p += 2) {
        const x = positions[p], y = positions[p + 1]
        if (typeof x !== 'number' || typeof y !== 'number' ||
            !Number.isFinite(x) || !Number.isFinite(y)) continue
        add([args[1], 0, 0, args[2], x, y], { objId: args[0] }, i, p / 2)
        if (result.length >= MAX_IMAGE) break
      }
      continue
    }
    if (ops.paintInlineImageXObjectGroup !== undefined && op === ops.paintInlineImageXObjectGroup &&
        Array.isArray(args) && args[0] && typeof args[0] === 'object' && Array.isArray(args[1])) {
      const image = args[0] as { width?: unknown; height?: unknown }
      const fullWidth = typeof image.width === 'number' && Number.isInteger(image.width) ? image.width : null
      const fullHeight = typeof image.height === 'number' && Number.isInteger(image.height) ? image.height : null
      const map = args[1]
      for (let m = 0; m < map.length; m++) {
        const entry = map[m]
        if (!entry || typeof entry !== 'object') continue
        const record = entry as { transform?: unknown; x?: unknown; y?: unknown; w?: unknown; h?: unknown }
        if (!finiteMatrix(record.transform)) continue
        const { x, y, w, h } = record
        if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 ||
            typeof y !== 'number' || !Number.isInteger(y) || y < 0 ||
            typeof w !== 'number' || !Number.isInteger(w) || w < 1 ||
            typeof h !== 'number' || !Number.isInteger(h) || h < 1) continue
        if ((fullWidth !== null && x + w > fullWidth) ||
            (fullHeight !== null && y + h > fullHeight)) continue
        // PDF.js packs repeated inline images into one atlas; each map entry
        // references its own tile, so carry the crop rectangle with the layer.
        const cropped = x !== 0 || y !== 0 ||
          (fullWidth !== null && w !== fullWidth) ||
          (fullHeight !== null && h !== fullHeight)
        add(record.transform, {
          inlineImage: args[0],
          ...(cropped ? { sourceRect: { x, y, width: w, height: h } } : {}),
        }, i, m)
        if (result.length >= MAX_IMAGE) break
      }
      continue
    }
  }
  return result
}


/** Conservative PDF text-widget recovery. Original rendered widget stays visible;
 * editable values are hidden until explicitly enabled in the Layers panel. */
export interface PdfTextWidget {
  subtype?: string
  fieldType?: string
  fieldName?: string
  fieldValue?: unknown
  /** PDF.js exposes the field's `/DV` default for reset-form behavior. */
  defaultFieldValue?: unknown
  doNotScroll?: boolean
  rect?: number[]
  id?: string
  hidden?: boolean
  noView?: boolean
  readOnly?: boolean
  password?: boolean
  multiLine?: boolean
  required?: boolean
  maxLen?: number
  textAlignment?: number
  comb?: boolean
  checkBox?: boolean
  radioButton?: boolean
  pushButton?: boolean
  alternativeText?: string
  buttonValue?: string
  /** Choice widgets expose their option list and current export values. */
  options?: Array<{ exportValue?: string; displayValue?: string }>
  combo?: boolean
  multiSelect?: boolean
  fieldFlags?: number
  backgroundColor?: ArrayLike<number> | null
  borderColor?: ArrayLike<number> | null
  /** Widget border style (`/BS`): width, style name and dash array. */
  borderStyle?: { width?: number; style?: number | string; dashArray?: number[] } | null
  /** Widget rotation from the appearance characteristics (`/MK /R`). */
  rotation?: number
  /** Text-markup annotations expose their quads, color and comment. */
  quadPoints?: number[]
  color?: ArrayLike<number> | null
  interiorColor?: ArrayLike<number> | null
  opacity?: number
  contents?: string
  title?: string
  /** PDF.js annotation data uses localized text objects for these values. */
  contentsObj?: { str?: string }
  titleObj?: { str?: string }
  defaultAppearanceData?: {
    fontSize?: number
    fontColor?: ArrayLike<number> | null
  }
  /** Sticky-note icon name; 'NoIcon' means a custom appearance is present. */
  name?: string
  /** PDF.js annotation dates, retained for stamp and note provenance. */
  modificationDate?: string
  creationDate?: string
  /** Ink, line and polygon geometry from PDF.js annotation data. */
  inkLists?: ArrayLike<ArrayLike<number>> | null
  lineCoordinates?: ArrayLike<number> | null
  vertices?: ArrayLike<number> | null
  /** PDF.js resolves URI actions to `url`; `unsafeUrl` retains the source. */
  url?: string
  unsafeUrl?: string
  /** Internal link destination (array or named destination). */
  dest?: unknown
  /** PDF.js exposes `/AA` field actions as event name to JavaScript sources. */
  actions?: unknown
  /** The file of a paperclip annotation. */
  file?: { filename?: string; rawFilename?: string; description?: string } | null
}

/** The key of a recovered annotation for its geometry fallback. */
function pdfAnnotationGeometryKey(annotation: PdfTextWidget): string {
  const subtype = typeof annotation.subtype === 'string' ? annotation.subtype : ''
  const rect = Array.isArray(annotation.rect) && annotation.rect.length === 4 &&
    annotation.rect.every(value => typeof value === 'number' && Number.isFinite(value))
    ? annotation.rect.map(value => Math.round(value * 1000) / 1000).join(',')
    : ''
  return `${subtype}|${rect}`
}

/**
 * The ordinal of an annotation among annotations with the same geometry.
 *
 * The ordinal is a fallback for a direct annotation that has no indirect
 * object identity. It is deliberately local to one subtype/rectangle tuple so
 * PDF.js' display order and the retained PDF's `/Annots` order cannot drift
 * apart because an unrelated popup or widget was placed elsewhere.
 */
function pdfAnnotationOccurrence(
  annotations: readonly PdfTextWidget[],
  index: number,
): number {
  const current = annotations[index]
  if (!current) return 0
  const key = pdfAnnotationGeometryKey(current)
  let occurrence = 0
  for (let entry = 0; entry < index; entry++) {
    if (pdfAnnotationGeometryKey(annotations[entry]) === key) occurrence++
  }
  return occurrence
}

/** The stable identity and geometry fallback ordinal of an annotation. */
function pdfAnnotationIdentityAt(
  annotations: readonly PdfTextWidget[],
  index: number,
): { sourceAnnotationId?: string; sourceAnnotationOrdinal: number } {
  const annotation = annotations[index]
  return annotation
    ? pdfAnnotationIdentity(annotation, pdfAnnotationOccurrence(annotations, index))
    : { sourceAnnotationOrdinal: 0 }
}

/** One AcroForm additional action (`/AA` entry) recovered from a widget. */
export interface PdfFieldAction {
  /** PDF `/AA` key: K, F, V, C, E, X, D, U, Fo or Bl. */
  event: string
  scripts: string[]
}

/** PDF.js action event names mapped to their AcroForm `/AA` dictionary keys. */
const PDF_FIELD_ACTION_EVENTS: Record<string, string> = {
  Keystroke: 'K',
  Format: 'F',
  Validate: 'V',
  Calculate: 'C',
  'Mouse Enter': 'E',
  'Mouse Exit': 'X',
  'Mouse Down': 'D',
  'Mouse Up': 'U',
  Focus: 'Fo',
  Blur: 'Bl',
}

const MAX_FIELD_ACTION_EVENTS = 10
const MAX_FIELD_ACTION_SCRIPTS = 8
const MAX_FIELD_ACTION_SCRIPT_LENGTH = 10000
const MAX_FIELD_ACTION_TOTAL_LENGTH = 40000

/**
 * Read the JavaScript additional actions of a widget. PDF.js collects `/AA`
 * entries into a Map of event name to script list; only field-level events are
 * kept because page and document actions are re-created by the exporter.
 */
export function pdfFieldActions(annotation: PdfTextWidget): PdfFieldAction[] {
  const actions = annotation.actions
  if (!actions || typeof actions !== 'object') return []
  const entries: Array<[unknown, unknown]> = actions instanceof Map
    ? [...actions.entries()]
    : Object.entries(actions as Record<string, unknown>)
  const result: PdfFieldAction[] = []
  let total = 0
  for (const [rawEvent, rawScripts] of entries.slice(0, 24)) {
    const event = typeof rawEvent === 'string'
      ? PDF_FIELD_ACTION_EVENTS[rawEvent]
      : undefined
    if (!event) continue
    const scripts = (Array.isArray(rawScripts) ? rawScripts : [rawScripts])
      .filter((script): script is string =>
        typeof script === 'string' && script.trim().length > 0)
      .map(script => script.slice(0, MAX_FIELD_ACTION_SCRIPT_LENGTH))
      .slice(0, MAX_FIELD_ACTION_SCRIPTS)
    if (!scripts.length) continue
    total += scripts.reduce((sum, script) => sum + script.length, 0)
    if (total > MAX_FIELD_ACTION_TOTAL_LENGTH) break
    result.push({ event, scripts })
    if (result.length >= MAX_FIELD_ACTION_EVENTS) break
  }
  return result
}

function pdfAnnotationString(
  annotation: PdfTextWidget, direct: 'contents' | 'title',
): string {
  const value = annotation[direct]
  if (typeof value === 'string') return value
  const object = annotation[direct === 'contents' ? 'contentsObj' : 'titleObj']
  return typeof object?.str === 'string' ? object.str : ''
}

/** Document-space widget/link rectangle retained for structured PDF export. */
function widgetRect(
  annotation: PdfTextWidget, viewport: PdfMatrix,
): { x: number; y: number; w: number; h: number } | null {
  const rect = annotation.rect
  if (!Array.isArray(rect) || rect.length !== 4 ||
      !rect.every(v => typeof v === 'number' && Number.isFinite(v))) return null
  if (Math.abs(viewport[1]) > 0.0001 || Math.abs(viewport[2]) > 0.0001) return null
  const [x0, y0, x1, y1] = rect as [number, number, number, number]
  if (x1 <= x0 || y1 <= y0) return null
  const a = pt(viewport, x0, y0), b = pt(viewport, x1, y1)
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
  if (!Number.isFinite(x) || !Number.isFinite(y) || w < 1 || h < 1) return null
  return { x, y, w, h }
}

/**
 * The rectangle of an annotation in the user space of the source PDF.
 *
 * The rectangle identifies the annotation in the retained source document, so
 * its original appearance stream can be copied into the export.
 */
function pdfAnnotationPdfRect(annotation: PdfTextWidget): number[] | null {
  const rect = annotation.rect
  if (!Array.isArray(rect) || rect.length !== 4 ||
      !rect.every(value => typeof value === 'number' && Number.isFinite(value))) return null
  return (rect as number[]).slice()
}
/** PDF.js decodes `/DV` to strings or arrays of strings; ignore anything else. */
function pdfDefaultStrings(value: unknown, limit = 100): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? [value] : []
  return raw
    .filter((entry): entry is string => typeof entry === 'string' && entry.length <= 2000)
    .slice(0, limit)
}

export function pdfEditableTextWidgets(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (annotation.subtype !== 'Widget' || annotation.fieldType !== 'Tx' ||
        (annotation.fieldValue !== undefined && annotation.fieldValue !== null &&
          typeof annotation.fieldValue !== 'string') ||
        !Array.isArray(annotation.rect) || annotation.rect.length !== 4 ||
        !annotation.rect.every(v => typeof v === 'number' && Number.isFinite(v))) continue
    const value = typeof annotation.fieldValue === 'string' ? annotation.fieldValue : ''
    if (value.length > 2000) continue
    const rect = widgetRect(annotation, viewport)
    if (!rect || !bounded(rect.x, rect.y, width, height) || rect.h < 3) continue
    const fontSize = Math.max(4, Math.min(96, rect.h * (annotation.multiLine ? 0.55 : 0.7)))
    const maxLength = Number.isInteger(annotation.maxLen) && annotation.maxLen! > 0
      ? Math.min(10000, annotation.maxLen!)
      : undefined
    const alignment = Number.isInteger(annotation.textAlignment) &&
      annotation.textAlignment! >= 0 && annotation.textAlignment! <= 2
      ? annotation.textAlignment
      : undefined
    const tooltip = typeof annotation.alternativeText === 'string'
      ? annotation.alternativeText.slice(0, 2000)
      : undefined
    const defaultValue = pdfDefaultStrings(annotation.defaultFieldValue, 1)[0]
    const actions = pdfFieldActions(annotation)
    const border = pdfWidgetBorderInfo(annotation)
    layers.push({
      kind: 'text',
      name: `PDF P${pageNumber} · Field: ${(annotation.fieldName || 'Text').slice(0, 50)}`,
      visible: false,
      text: {
        content: value, x: rect.x + 2, y: rect.y + 2, fontSize, fontFamily: 'Arial',
        color: '#000000', bold: false, italic: false, align: 'left',
        lineHeight: 1.2, tracking: 0,
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'formText', sourceObjectClass: 'form',
        sourceObjectKey: `pdf:p${pageNumber}:widget:${index}`,
        sourceWidgetIndex: index, sourceWidgetId: annotation.id ?? '',
        sourceFieldName: annotation.fieldName ?? '', sourceText: value,
        sourceWidgetRect: [rect.x, rect.y, rect.w, rect.h],
        // The rectangle in the points of the source document finds the widget
        // in the retained bytes, so its original appearance can be copied.
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        sourceMultiline: annotation.multiLine === true,
        sourceRequired: annotation.required === true,
        sourceMaxLength: maxLength,
        sourceTextAlignment: alignment,
        sourceComb: annotation.comb === true,
        sourceDoNotScroll: annotation.doNotScroll === true,
        // A widget the source keeps out of sight is still part of the form, so
        // it is recovered as a hidden layer and written as an invisible field.
        sourceHidden: annotation.hidden === true || annotation.noView === true,
        // A password field stays a password field in the export, so a reader
        // masks its value the way it masks the value of the source.
        sourcePassword: annotation.password === true,
        sourceTooltip: tooltip,
        sourceDefaultValue: defaultValue,
        sourceFieldActions: actions,
        sourceFieldFlags: Number.isInteger(annotation.fieldFlags) ? annotation.fieldFlags : 0,
        sourceBorderWidth: border?.width,
        sourceBorderStyle: border?.style,
        sourceBorderDash: border?.dashArray,
        sourceBorderColor: border?.borderColor,
        sourceBackgroundColor: border?.backgroundColor,
        sourceWidgetRotation: border?.rotation,
        readOnlyField: annotation.readOnly === true, approximateAppearance: true,
      },
    })
  }
  return layers
}

/** PDF.js reports a signature's own `/T`, while widget annotations carry the
 * fully qualified dotted field name. Match both flat and nested fields. */
function pdfSignatureIsSigned(
  annotation: PdfTextWidget, signedFields?: ReadonlySet<string>,
): boolean {
  if (!signedFields?.size || typeof annotation.fieldName !== 'string' ||
      !annotation.fieldName) return false
  if (signedFields.has(annotation.fieldName)) return true
  for (const name of signedFields) {
    if (name && annotation.fieldName.endsWith('.' + name)) return true
  }
  return false
}

/** Recover PDF signature widgets as hidden native placeholders.
 *
 * A signed field's value is a byte-range signature over the original document,
 * so it cannot be re-registered in a newly written PDF without invalidating it.
 * The widget itself is still recovered: the export writes it as an empty
 * signature field that can be signed again, and it keeps the appearance of the
 * source, so the mark of the signature stays where the author put it.
 *
 * Signed field names are supplied by PDF.js (`getSignatures()`). Unsigned
 * widgets can be re-created at their source rectangle when the layer is
 * revealed for structured export. */
export function pdfEditableSignatureWidgets(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
  signedFields?: ReadonlySet<string>,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (annotation.subtype !== 'Widget' || annotation.fieldType !== 'Sig') continue
    const signed = pdfSignatureIsSigned(annotation, signedFields)
    const rect = widgetRect(annotation, viewport)
    if (!rect || !bounded(rect.x, rect.y, width, height) ||
        !bounded(rect.x + rect.w, rect.y + rect.h, width, height) ||
        rect.w < 3 || rect.h < 3 || rect.w > 2048 || rect.h > 2048) continue
    const tooltip = typeof annotation.alternativeText === 'string'
      ? annotation.alternativeText.slice(0, 2000)
      : undefined
    layers.push({
      kind: 'shape',
      // A signed field says so in its name, because the mark of the signature
      // survives the export but the signature itself does not.
      name: `PDF P${pageNumber} · Signature${signed ? ' (signed)' : ''}: ${(annotation.fieldName || 'Signature').slice(0, 50)}`,
      visible: false,
      shape: {
        shape: 'rect', x: rect.x, y: rect.y, w: rect.w, h: rect.h,
        radius: 0, sides: 5, starInset: 50,
        fill: '#ffffff', fillOpacity: 100,
        stroke: '#8a8a8a', strokeWidth: 1, strokeOpacity: 100,
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'formSignature', sourceObjectClass: 'form',
        sourceObjectKey: `pdf:p${pageNumber}:widget:${index}`,
        sourceWidgetIndex: index, sourceWidgetId: annotation.id ?? '',
        sourceFieldName: annotation.fieldName ?? '',
        sourceWidgetRect: [rect.x, rect.y, rect.w, rect.h],
        // The rectangle in the points of the source document finds the widget
        // in the retained bytes, so its original appearance can be copied.
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        sourceRequired: annotation.required === true,
        sourceTooltip: tooltip,
        sourceFieldFlags: Number.isInteger(annotation.fieldFlags) ? annotation.fieldFlags : 0,
        // A signed field keeps the mark of its signature, but the signature
        // itself cannot travel into a newly written document.
        sourceSignedSignature: signed,
        readOnlyField: annotation.readOnly === true, approximateAppearance: true,
        // A widget the source keeps out of sight is still part of the form, so
        // it is recovered as a hidden layer and written as an invisible field.
        sourceHidden: annotation.hidden === true || annotation.noView === true,
      },
    })
  }
  return layers
}

/** Recover basic PDF checkbox/radio controls as native geometric placeholders.
 * Their source widget value is retained; appearance is intentionally approximate.
 * PDF.js raster stays authoritative until an explicit editing/export workflow exists. */
export function pdfEditableButtonWidgets(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (annotation.subtype !== 'Widget' || annotation.fieldType !== 'Btn' ||
        (!annotation.checkBox && !annotation.radioButton) ||
        !Array.isArray(annotation.rect) || annotation.rect.length !== 4 ||
        !annotation.rect.every(v => typeof v === 'number' && Number.isFinite(v))) continue
    const [x0, y0, x1, y1] = annotation.rect
    if (x1 <= x0 || y1 <= y0 ||
        Math.abs(viewport[1]) > 0.0001 || Math.abs(viewport[2]) > 0.0001) continue
    const a = pt(viewport, x0, y0), b = pt(viewport, x1, y1)
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
    const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
    if (!bounded(x, y, width, height) || !bounded(x + w, y + h, width, height) ||
        w < 3 || h < 3 || w > 2048 || h > 2048) continue
    const value = annotation.fieldValue
    // Radio fieldValue describes the group selection; each widget needs its own
    // export/button value to determine whether that individual radio is active.
    const checked = annotation.radioButton && annotation.buttonValue
      ? value === annotation.buttonValue
      : value !== null && value !== undefined &&
        value !== 'Off' && value !== false && value !== ''
    const defaultValue = pdfDefaultStrings(annotation.defaultFieldValue, 1)[0]
    const defaultChecked = annotation.radioButton
      ? Boolean(annotation.buttonValue) && defaultValue === annotation.buttonValue
      : defaultValue !== undefined && defaultValue !== 'Off' && defaultValue !== ''
    const actions = pdfFieldActions(annotation)
    const border = pdfWidgetBorderInfo(annotation)
    layers.push({
      kind: 'shape',
      name: `PDF P${pageNumber} · ${annotation.radioButton ? 'Radio' : 'Checkbox'}: ${(annotation.fieldName || 'Button').slice(0, 50)}`,
      visible: false,
      shape: {
        shape: annotation.radioButton ? 'ellipse' : 'rect', x, y, w, h,
        radius: 0, sides: 5, starInset: 50,
        fill: checked ? '#333333' : '#ffffff', fillOpacity: 100,
        stroke: '#333333', strokeWidth: 1, strokeOpacity: 100,
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: annotation.radioButton ? 'formRadio' : 'formCheckbox',
        sourceObjectClass: 'form',
        sourceObjectKey: `pdf:p${pageNumber}:widget:${index}`,
        sourceWidgetIndex: index, sourceWidgetId: annotation.id ?? '',
        sourceFieldName: annotation.fieldName ?? '',
        sourceFieldValue: typeof value === 'string' ? value.slice(0, 2000) : value === true,
        buttonValue: annotation.buttonValue ?? '', checked,
        // The rectangle in the points of the source document finds the widget
        // in the retained bytes, so its original appearance can be copied.
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        sourceDefaultValue: defaultValue, defaultChecked,
        sourceFieldActions: actions,
        sourceRequired: annotation.required === true,
        sourceTooltip: typeof annotation.alternativeText === 'string'
          ? annotation.alternativeText.slice(0, 2000)
          : undefined,
        sourceFieldFlags: Number.isInteger(annotation.fieldFlags) ? annotation.fieldFlags : 0,
        sourceBorderWidth: border?.width,
        sourceBorderStyle: border?.style,
        sourceBorderDash: border?.dashArray,
        sourceBorderColor: border?.borderColor,
        sourceBackgroundColor: border?.backgroundColor,
        sourceWidgetRotation: border?.rotation,
        readOnlyField: annotation.readOnly === true, approximateAppearance: true,
        // A widget the source keeps out of sight is still part of the form, so
        // it is recovered as a hidden layer and written as an invisible field.
        sourceHidden: annotation.hidden === true || annotation.noView === true,
      },
    })
  }
  return layers
}

/** PDF.js exposes choice widgets with their full option list and current values. */
function pdfChoiceOptions(
  annotation: PdfTextWidget,
): Array<{ value: string; display: string }> {
  const options: Array<{ value: string; display: string }> = []
  if (!Array.isArray(annotation.options)) return options
  for (const raw of annotation.options.slice(0, 500)) {
    if (!raw || typeof raw !== 'object') continue
    const option = raw as { exportValue?: unknown; displayValue?: unknown }
    const exportValue = typeof option.exportValue === 'string' ? option.exportValue : ''
    const displayValue = typeof option.displayValue === 'string' ? option.displayValue : ''
    const value = (exportValue || displayValue).slice(0, 2000)
    const display = (displayValue || exportValue).slice(0, 2000)
    if (value) options.push({ value, display })
  }
  return options
}

/** URI actions are safe to re-emit only for ordinary web/contact schemes. */
export function safePdfLinkUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const url = value.trim()
  if (!url || url.length > 4096 || /[\u0000-\u001f\u007f]/.test(url)) return null
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase()
  if (scheme && !['http', 'https', 'mailto', 'tel'].includes(scheme)) return null
  return url
}

/**
 * One page of the imported document, as an internal destination can target it.
 *
 * A destination stores its coordinates in the default user space of the page
 * it points at, so the scale and the view-box origin of that page are needed
 * to place the target correctly in the exported PDF.
 */
export interface PdfLinkPage {
  /** Page reference key (`num:gen`), when the source document has one. */
  refKey?: string
  /** Source page number (1-based). */
  pageNumber: number
  /** Pixels per default user-space unit on the page. */
  scale: number
  /** Lower-left corner of the view box in default user space. */
  originX: number
  originY: number
  /** Clockwise rotation of the page. */
  rotation?: number
}

export interface PdfLinkRecoveryOptions {
  /** PDF.js page reference, used to recognize same-page destinations. */
  pageRef?: { num: number; gen: number } | null
  /** Zero-based page index, used when a destination stores a page number. */
  pageIndex?: number
  /** Raster scale used to import the source page, in pixels per default
   * user-space unit. This includes the page's `/UserUnit`. */
  pageScale?: number
  /** Lower-left corner of the imported view box in default user space. */
  pageOriginX?: number
  pageOriginY?: number
  /** Rotated pages cannot be mapped to the exported raster orientation safely. */
  pageRotation?: number
  /** Named destinations resolved through the document catalog. */
  namedDestinations?: ReadonlyMap<string, readonly unknown[] | null>
  /**
   * The imported pages, indexed by their source page index. A destination may
   * point at any of them, so a cross-page link can be recovered as well.
   */
  pages?: readonly (PdfLinkPage | undefined)[]
}

const PDF_LINK_DEST_ARGS: Record<string, readonly [number, number]> = {
  XYZ: [2, 3], Fit: [0, 0], FitH: [1, 1], FitV: [1, 1],
  FitR: [4, 4], FitB: [0, 0], FitBH: [1, 1], FitBV: [1, 1],
}

function pdfDestType(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object' || !('name' in value)) return null
  const name = (value as { name?: unknown }).name
  return typeof name === 'string' ? name : null
}

function pdfDestArgs(
  dest: readonly unknown[], type: string,
): Array<number | null> | null {
  const range = PDF_LINK_DEST_ARGS[type]
  if (!range) return null
  const raw = dest.slice(2)
  if (raw.length < range[0] || raw.length > range[1]) return null
  const args: Array<number | null> = []
  for (const value of raw) {
    if (value === null) { args.push(null); continue }
    if (typeof value !== 'number' || !Number.isFinite(value)) return null
    args.push(value)
  }
  return args
}

function pdfDestPageMatches(
  dest: readonly unknown[],
  pageRef: PdfLinkRecoveryOptions['pageRef'],
  pageIndex: number | undefined,
): boolean {
  const page = dest[0]
  if (typeof page === 'number') return pageIndex !== undefined && page === pageIndex
  if (!page || typeof page !== 'object' || !pageRef) return false
  const ref = page as { num?: unknown; gen?: unknown }
  return ref.num === pageRef.num && ref.gen === pageRef.gen
}

/** A destination is safe to re-emit only when it targets this exported page.
 * Cross-page destinations stay with the original PDF through Page Manager. */
/**
 * The page an internal destination points at.
 *
 * A destination stores either a page reference or a page index. When the
 * imported pages are known, any of them can be the target, so a link may
 * cross pages. Without that list only a destination on the page that carries
 * the link is safe to re-emit.
 */
function pdfDestTargetPage(
  dest: readonly unknown[], options: PdfLinkRecoveryOptions,
): PdfLinkPage | null {
  const pages = options.pages
  const page = dest[0]
  if (pages?.length) {
    if (typeof page === 'number') return pages[page] ?? null
    if (!page || typeof page !== 'object') return null
    const ref = page as { num?: unknown; gen?: unknown }
    const key = `${ref.num}:${ref.gen}`
    return pages.find(entry => entry?.refKey === key) ?? null
  }
  if (!pdfDestPageMatches(dest, options.pageRef, options.pageIndex)) return null
  return {
    pageNumber: (options.pageIndex ?? 0) + 1,
    scale: Number(options.pageScale),
    originX: Number(options.pageOriginX ?? 0),
    originY: Number(options.pageOriginY ?? 0),
    rotation: options.pageRotation ?? 0,
  }
}

/**
 * Resolve a destination into its style, its arguments and the page it points
 * at. A named destination is resolved through the document catalog; an
 * explicit destination array is used as it is.
 */
function pdfResolvedDest(
  value: unknown, options: PdfLinkRecoveryOptions | undefined,
): {
  type: string
  args: Array<number | null>
  target: PdfLinkPage
} | null {
  if (!options) return null
  const resolved = typeof value === 'string'
    ? options.namedDestinations?.get(value)
    : value
  if (!Array.isArray(resolved) || resolved.length < 2) return null
  const target = pdfDestTargetPage(resolved, options)
  if (!target) return null
  const type = pdfDestType(resolved[1])
  if (!type) return null
  const args = pdfDestArgs(resolved, type)
  if (!args) return null
  return { type, args, target }
}

/**
 * A destination is safe to re-emit when it points at a page of the import.
 * The destination is expressed in the default user space of that page, so the
 * scale and the view-box origin of the target page are kept.
 */
function pdfInternalLinkDest(
  value: unknown, options: PdfLinkRecoveryOptions | undefined,
): {
  type: string
  args: Array<number | null>
  scale: number
  originX: number
  originY: number
  /** Source page number (1-based) the destination points at. */
  targetPage: number
} | null {
  if (!options || (options.pageRotation ?? 0) !== 0) return null
  const resolved = pdfResolvedDest(value, options)
  if (!resolved) return null
  const { type, args, target } = resolved
  // A rotated page cannot be mapped to the exported raster orientation safely.
  if ((target.rotation ?? 0) !== 0) return null
  const scale = Number(target.scale)
  const originX = Number(target.originX ?? 0)
  const originY = Number(target.originY ?? 0)
  if (!(scale > 0 && Number.isFinite(scale)) ||
      !Number.isFinite(originX) || !Number.isFinite(originY)) return null
  return { type, args, scale, originX, originY, targetPage: target.pageNumber }
}

/**
 * The clickable quadrilaterals of a link, in the pixels of the rendered page.
 *
 * A link whose text wraps over two lines may have one quadrilateral per line.
 * PDF.js reports the quads in the user space of the source, so they are moved
 * with the same viewport as the rectangle of the link.
 */
function pdfLinkQuadPoints(
  annotation: PdfTextWidget, viewport: PdfMatrix,
  status?: PdfRecoveryStatus,
): number[] | null {
  const quads = annotation.quadPoints as ArrayLike<number> | undefined
  if (!quads || quads.length < 8) return null
  // A link that wraps over many lines keeps only a bounded number of quads.
  // The rest of the clickable area would be lost, so the page is marked.
  if (Math.floor(quads.length / 8) > 64 && status) status.incomplete = true
  const count = Math.min(Math.floor(quads.length / 8), 64)
  const points: number[] = []
  for (let index = 0; index < count * 8; index += 2) {
    const x = Number(quads[index])
    const y = Number(quads[index + 1])
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      if (status) status.incomplete = true
      return null
    }
    const point = pt(viewport, x, y)
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      if (status) status.incomplete = true
      return null
    }
    points.push(point.x, point.y)
  }
  return points.length ? points : null
}

/** Recover external link annotations and same-page internal links as
 * transparent layers. The rectangle is retained so structured export can write
 * the same clickable annotation.
 *
 * A push button is a form control, not a link. It is recovered by the
 * push-button path, which keeps the field of the source and its action, so it
 * is not recovered twice here. */
export function pdfEditableLinkAnnotations(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
  options?: PdfLinkRecoveryOptions,
  status?: PdfRecoveryStatus,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    // A push button carries its action on the widget of the form. The
    // push-button path recovers it with the field of the source, so the link
    // path leaves it alone and the button is written exactly once.
    if (annotation.subtype === 'Widget') continue
    if (annotation.subtype !== 'Link') continue
    // A hidden link has no appearance, but it is still an annotation of the
    // source. It is not represented by a layer, so the page is marked.
    if (annotation.hidden || annotation.noView) {
      if (status) status.incomplete = true
      continue
    }
    const url = safePdfLinkUrl(annotation.url ?? annotation.unsafeUrl)
    const dest = url ? null : pdfInternalLinkDest(annotation.dest, options)
    if (!url && !dest) {
      // The target of the link cannot be written back safely.
      if (status) status.incomplete = true
      continue
    }
    const rect = widgetRect(annotation, viewport)
    if (!rect || !bounded(rect.x, rect.y, width, height) ||
        !bounded(rect.x + rect.w, rect.y + rect.h, width, height) ||
        rect.w > 2048 || rect.h > 2048) {
      if (status) status.incomplete = true
      continue
    }
    const label = url
      ? url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
      : `${dest!.type} destination`
    layers.push({
      kind: 'shape',
      name: `PDF P${pageNumber} · Link: ${label.slice(0, 60)}`,
      visible: true,
      shape: {
        shape: 'rect', x: rect.x, y: rect.y, w: rect.w, h: rect.h,
        radius: 0, sides: 5, starInset: 50,
        fill: '#000000', fillOpacity: 0,
        stroke: '#000000', strokeWidth: 0, strokeOpacity: 0,
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'link', sourceObjectClass: 'annotation',
        sourceObjectKey: `pdf:p${pageNumber}:link:${index}`,
        sourceWidgetIndex: index, sourceWidgetId: annotation.id ?? '',
        sourceWidgetRect: [rect.x, rect.y, rect.w, rect.h],
        // The clickable quads keep the exact area of a link that wraps over
        // several lines, rather than its bounding rectangle alone.
        sourceQuadPoints: pdfLinkQuadPoints(annotation, viewport, status),
        // The rectangle in the points of the source document finds the
        // annotation in the retained bytes.
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        // The subtype of the source annotation tells the export which
        // annotation of the retained bytes the layer stands for.
        sourceAnnotationSubtype: annotation.subtype ?? 'Link',
        // The comment and the title are the text a reader shows for the link.
        sourceContents: pdfAnnotationString(annotation, 'contents'),
        sourceTitle: pdfAnnotationString(annotation, 'title'),
        ...(url ? { sourceUrl: url } : {
          sourceDest: {
            type: dest!.type, args: dest!.args, targetPage: dest!.targetPage,
          },
          sourcePageScale: dest!.scale,
          sourcePageOriginX: dest!.originX,
          sourcePageOriginY: dest!.originY,
        }),
        approximateAppearance: true,
      },
    })
  }
  return layers
}

/** One bookmark of the PDF.js outline tree. */
export interface PdfOutlineItem {
  title?: unknown
  url?: unknown
  unsafeUrl?: unknown
  dest?: unknown
  count?: unknown
  /** Colour of the title, as three values between 0 and 1. */
  color?: unknown
  /** The title is written in bold. */
  bold?: unknown
  /** The title is written in italic. */
  italic?: unknown
  items?: readonly PdfOutlineItem[]
}

/**
 * The colour of a bookmark title.
 *
 * PDF.js reports the colour as three values between 0 and 1. A colour that is
 * not usable is left out, so the bookmark keeps the colour of the viewer.
 */
function pdfOutlineColor(value: unknown): [number, number, number] | undefined {
  // PDF.js reports the colour of a bookmark as a Uint8ClampedArray of three
  // 8-bit channels. A plain array is already in the 0..1 range of the PDF.
  const typed = ArrayBuffer.isView(value) && !(value instanceof DataView)
  if (!typed && !Array.isArray(value)) return undefined
  const entries = value as ArrayLike<number>
  if (entries.length < 3) return undefined
  const scale = typed ? 255 : 1
  const parts: number[] = []
  for (let index = 0; index < 3; index++) {
    const entry = entries[index]
    if (typeof entry !== 'number' || !Number.isFinite(entry)) return undefined
    parts.push(Math.max(0, Math.min(1, entry / scale)))
  }
  return parts as [number, number, number]
}

/**
 * The destination of a bookmark, in the user space of its target page.
 */
function pdfOutlineDest(
  value: unknown, options: PdfLinkRecoveryOptions,
): PdfSourceOutlineDest | null {
  const resolved = pdfResolvedDest(value, options)
  if (!resolved) return null
  const { type, args, target } = resolved
  // A rotated page cannot be mapped to the exported raster orientation safely.
  if ((target.rotation ?? 0) !== 0) return null
  const scale = Number(target.scale)
  const originX = Number(target.originX ?? 0)
  const originY = Number(target.originY ?? 0)
  if (!(scale > 0 && Number.isFinite(scale)) ||
      !Number.isFinite(originX) || !Number.isFinite(originY)) return null
  return { type, args, scale, originX, originY, targetPage: target.pageNumber }
}

/**
 * Recover the bookmarks of an imported PDF.
 *
 * A bookmark keeps its title, its children and its target. Only a destination
 * that points at an imported page and a safe web address can be written back;
 * every other bookmark keeps its title so the navigation survives even when
 * the target cannot be mapped.
 */
export function pdfEditableOutline(
  outline: readonly PdfOutlineItem[] | null | undefined,
  options: PdfLinkRecoveryOptions,
  status?: PdfRecoveryStatus,
): PdfSourceOutline[] {
  const walk = (
    items: readonly PdfOutlineItem[] | null | undefined, depth: number,
  ): PdfSourceOutline[] => {
    if (!items?.length) return []
    // A bookmark tree keeps a bounded depth and a bounded number of entries.
    // A deeper or wider tree loses bookmarks, so the document is marked.
    if (depth > 32) {
      if (status) status.incomplete = true
      return []
    }
    if (items.length > 2000 && status) status.incomplete = true
    const entries: PdfSourceOutline[] = []
    for (const item of items.slice(0, 2000)) {
      if (!item || typeof item !== 'object') {
        if (status) status.incomplete = true
        continue
      }
      const title = typeof item.title === 'string'
        ? item.title.replace(/\s+/g, ' ').trim().slice(0, 512)
        : ''
      const children = walk(item.items, depth + 1)
      if (!title && !children.length) {
        if (status) status.incomplete = true
        continue
      }
      const rawUrl = item.url ?? item.unsafeUrl
      const url = safePdfLinkUrl(rawUrl)
      const dest = pdfOutlineDest(item.dest, options)
      // A bookmark that names a target the export cannot reach keeps its title
      // only. The target of the source is lost, so the document is marked.
      if ((rawUrl !== undefined && rawUrl !== null && !url) ||
          (item.dest !== undefined && item.dest !== null && !dest)) {
        if (status) status.incomplete = true
      }
      const color = pdfOutlineColor(item.color)
      entries.push({
        title: title || 'Untitled',
        ...(dest ? { dest } : {}),
        ...(url ? { url } : {}),
        ...(Number(item.count) < 0 ? { closed: true } : {}),
        ...(color ? { color } : {}),
        ...(item.bold === true ? { bold: true } : {}),
        ...(item.italic === true ? { italic: true } : {}),
        items: children,
      })
    }
    return entries
  }
  return walk(outline, 0)
}

/**
 * Recover the named destinations of an imported PDF.
 *
 * A named destination is a label for a place in the document. Other documents
 * and tools reach it by its name, so the name and its target are kept. Only a
 * destination that points at an imported page can be written back.
 */
export function pdfEditableNamedDestinations(
  destinations: ReadonlyMap<string, readonly unknown[]> | null | undefined,
  options: PdfLinkRecoveryOptions,
  status?: PdfRecoveryStatus,
): PdfSourceNamedDestination[] {
  if (!destinations?.size) return []
  const result: PdfSourceNamedDestination[] = []
  const names = [...destinations.keys()].sort((a, b) => a.localeCompare(b))
  // A document keeps a bounded number of named destinations. The rest would be
  // lost, so the document is marked.
  if (names.length > 512 && status) status.incomplete = true
  for (const name of names.slice(0, 512)) {
    if (!name || name.length > 512 || /[\u0000-\u001f\u007f]/.test(name)) {
      if (status) status.incomplete = true
      continue
    }
    const dest = pdfOutlineDest(destinations.get(name), options)
    if (!dest) {
      // The target of the destination is not part of the export.
      if (status) status.incomplete = true
      continue
    }
    result.push({ name, dest })
  }
  return result
}

/** Annotation colors are byte components; turn them into a CSS hex color. */
function pdfAnnotationColor(value: unknown): string | null {
  if (!value || typeof value !== 'object' || !('length' in value)) return null
  const raw = Array.from(value as ArrayLike<number>).slice(0, 3)
  if (raw.length < 3 || !raw.every(component =>
    typeof component === 'number' && Number.isFinite(component))) return null
  return '#' + raw
    .map(component => Math.max(0, Math.min(255, Math.round(component))))
    .map(component => component.toString(16).padStart(2, '0'))
    .join('')
}

const PDF_MARKUP_SUBTYPES = new Set(['Highlight', 'Underline', 'StrikeOut', 'Squiggly'])

/** Recover text-markup annotations as hidden native shapes. The page raster
 * already includes annotation appearances, so these layers stay hidden until
 * the reference is hidden or the markup is exported structurally. */
export function pdfEditableMarkupAnnotations(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
  status?: PdfRecoveryStatus,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (!annotation.subtype || !PDF_MARKUP_SUBTYPES.has(annotation.subtype) ||
        annotation.hidden || annotation.noView) continue
    const quads = annotation.quadPoints as ArrayLike<number> | undefined
    if (!quads || typeof quads.length !== 'number' ||
        quads.length < 8 || quads.length % 8 !== 0) {
      // The marked text cannot be placed, so the mark is only partly known.
      if (status) status.incomplete = true
      continue
    }
    const color = pdfAnnotationColor(annotation.color) ??
      (annotation.subtype === 'Highlight' ? '#ffff00' : '#000000')
    const opacity = Math.max(0, Math.min(1, Number(annotation.opacity ?? 1)))
    if (opacity <= 0) continue
    const contents = pdfAnnotationString(annotation, 'contents')
    const title = pdfAnnotationString(annotation, 'title')
    const modificationDate = typeof annotation.modificationDate === 'string' &&
      annotation.modificationDate.length <= 64 ? annotation.modificationDate : undefined
    const creationDate = typeof annotation.creationDate === 'string' &&
      annotation.creationDate.length <= 64 ? annotation.creationDate : undefined
    // A mark that spans many lines keeps only a bounded number of quads. The
    // rest of the mark would be lost, so the page is marked.
    if (quads.length / 8 > 64 && status) status.incomplete = true
    const quadCount = Math.min(quads.length / 8, 64)
    for (let quad = 0; quad < quadCount; quad++) {
      const base = quad * 8
      const points: Array<{ x: number; y: number }> = []
      for (let corner = 0; corner < 4; corner++) {
        const x = quads[base + corner * 2]
        const y = quads[base + corner * 2 + 1]
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          points.length = 0
          break
        }
        points.push(pt(viewport, x, y))
      }
      if (points.length !== 4) {
        if (status) status.incomplete = true
        continue
      }
      const xs = points.map(point => point.x)
      const ys = points.map(point => point.y)
      const left = Math.min(...xs), top = Math.min(...ys)
      const boxWidth = Math.max(...xs) - left
      const boxHeight = Math.max(...ys) - top
      if (!bounded(left, top, width, height) ||
          !bounded(left + boxWidth, top + boxHeight, width, height) ||
          boxWidth < 0.5 || boxHeight < 0.5 ||
          boxWidth > 4096 || boxHeight > 4096) {
        if (status) status.incomplete = true
        continue
      }
      let x = left, y = top, w = boxWidth, h = boxHeight
      if (annotation.subtype !== 'Highlight') {
        // Underline, strikeout and squiggly are thin marks rather than a filled
        // text box. Approximate them with a crisp strip on the correct edge.
        const thickness = Math.max(1, Math.min(4, boxHeight * 0.12))
        w = boxWidth
        h = thickness
        y = annotation.subtype === 'Underline' || annotation.subtype === 'Squiggly'
          ? top + boxHeight - thickness
          : top + (boxHeight - thickness) / 2
      }
      layers.push({
        kind: 'shape',
        name: `PDF P${pageNumber} · ${annotation.subtype}: ${(contents || 'Markup').slice(0, 50)}`,
        visible: false,
        blendMode: annotation.subtype === 'Highlight' ? 'multiply' : 'normal',
        shape: {
          shape: 'rect', x, y, w, h, radius: 0, sides: 5, starInset: 50,
          fill: color, fillOpacity: Math.round(opacity * 100),
          stroke: null, strokeWidth: 0, strokeOpacity: 0,
        },
        metadata: {
          sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'annotationMarkup', sourceObjectClass: 'annotation',
          sourceObjectKey: `pdf:p${pageNumber}:annot:${index}:${quad}`,
          sourceAnnotationSubtype: annotation.subtype,
          sourceWidgetRect: [x, y, w, h],
          sourceAnnotationRect: [left, top, boxWidth, boxHeight],
          sourcePdfRect: pdfAnnotationPdfRect(annotation),
          sourceColor: color, sourceOpacity: opacity,
          sourceContents: contents, sourceTitle: title,
          sourceModificationDate: modificationDate,
          sourceCreationDate: creationDate,
          approximateAppearance: true,
        },
      })
      }
  }
  return layers
}

function pdfAnnotationOpacity(annotation: PdfTextWidget): number {
  const value = Number(annotation.opacity ?? 1)
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1
}

function pdfAnnotationBorderWidth(annotation: PdfTextWidget): number {
  const value = Number(annotation.borderStyle?.width ?? 1)
  return Number.isFinite(value) ? Math.max(0.25, Math.min(64, value)) : 1
}

/** Recover sticky notes as hidden native icon layers. The page raster already
 * includes annotation appearances, so these layers are for editing/export. */
export function pdfEditableNoteAnnotations(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (annotation.subtype !== 'Text' || annotation.hidden || annotation.noView) continue
    const rect = widgetRect(annotation, viewport)
    if (!rect || !bounded(rect.x, rect.y, width, height) ||
        !bounded(rect.x + rect.w, rect.y + rect.h, width, height) ||
        rect.w < 3 || rect.h < 3 || rect.w > 2048 || rect.h > 2048) continue
    const contents = pdfAnnotationString(annotation, 'contents')
    const title = pdfAnnotationString(annotation, 'title')
    const color = pdfAnnotationColor(annotation.color) ?? '#ffff00'
    const opacity = pdfAnnotationOpacity(annotation)
    if (opacity <= 0) continue
    const icon = annotation.name && annotation.name !== 'NoIcon'
      ? annotation.name : 'Note'
    const modificationDate = typeof annotation.modificationDate === 'string' &&
      annotation.modificationDate.length <= 64 ? annotation.modificationDate : undefined
    const creationDate = typeof annotation.creationDate === 'string' &&
      annotation.creationDate.length <= 64 ? annotation.creationDate : undefined
    // PDF.js normalizes icon annotations to 22x22. Keep custom appearances
    // compact too, so a note never becomes a page-sized color block.
    const size = Math.max(8, Math.min(32, rect.w, rect.h))
    layers.push({
      kind: 'shape',
      name: `PDF P${pageNumber} · Note: ${(contents || title || icon).slice(0, 50)}`,
      visible: false,
      opacity: Math.round(opacity * 100),
      shape: {
        shape: 'rect', x: rect.x, y: rect.y, w: size, h: size,
        radius: 1, sides: 5, starInset: 50,
        fill: color, fillOpacity: 100,
        stroke: '#000000', strokeWidth: 1, strokeOpacity: 100,
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'annotationNote', sourceObjectClass: 'annotation',
        sourceObjectKey: `pdf:p${pageNumber}:note:${index}`,
        sourceAnnotationSubtype: 'Text',
        sourceWidgetRect: [rect.x, rect.y, size, size],
        sourceAnnotationRect: [rect.x, rect.y, rect.w, rect.h],
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        sourceColor: color, sourceContents: contents, sourceTitle: title,
        sourceIcon: icon, sourceOpacity: opacity, approximateAppearance: true,
        sourceModificationDate: modificationDate,
        sourceCreationDate: creationDate,
      },
    })
  }
  return layers
}

const PDF_STANDARD_STAMP_NAMES = [
  'Approved', 'Experimental', 'NotApproved', 'AsIs', 'Expired',
  'NotForPublicRelease', 'Confidential', 'Final', 'Sold', 'Departmental',
  'ForComment', 'TopSecret', 'Draft', 'ForPublicRelease',
] as const

/** Match a stamp label to a standard PDF stamp name when possible. */
export function pdfStandardStampName(value: string): string | undefined {
  const normalized = value.replace(/[^a-z0-9]/gi, '').toLowerCase()
  if (!normalized) return undefined
  return PDF_STANDARD_STAMP_NAMES.find(name => name.toLowerCase() === normalized)
}

/** Recover stamp annotations as hidden native shape placeholders. PDF.js has
 * already painted the stamp appearance into the page raster; structured export
 * recreates a Stamp annotation with a generated badge from the retained label. */
export function pdfEditableStampAnnotations(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (annotation.subtype !== 'Stamp' || annotation.hidden || annotation.noView) continue
    const rect = widgetRect(annotation, viewport)
    if (!rect || !bounded(rect.x, rect.y, width, height) ||
        !bounded(rect.x + rect.w, rect.y + rect.h, width, height) ||
        rect.w < 3 || rect.h < 3 || rect.w > 4096 || rect.h > 4096) continue
    const contents = pdfAnnotationString(annotation, 'contents')
    const title = pdfAnnotationString(annotation, 'title')
    const label = (contents || title || 'Stamp').replace(/\s+/g, ' ').trim().slice(0, 200)
    const color = pdfAnnotationColor(annotation.color) ?? '#c00000'
    const opacity = pdfAnnotationOpacity(annotation)
    if (opacity <= 0) continue
    const modificationDate = typeof annotation.modificationDate === 'string' &&
      annotation.modificationDate.length <= 64 ? annotation.modificationDate : undefined
    const creationDate = typeof annotation.creationDate === 'string' &&
      annotation.creationDate.length <= 64 ? annotation.creationDate : undefined
    layers.push({
      kind: 'shape',
      name: `PDF P${pageNumber} · Stamp: ${label.slice(0, 50)}`,
      visible: false,
      opacity: Math.round(opacity * 100),
      shape: {
        shape: 'rect', x: rect.x, y: rect.y, w: rect.w, h: rect.h,
        radius: 2, sides: 5, starInset: 50,
        fill: color, fillOpacity: 12,
        stroke: color, strokeWidth: 2, strokeOpacity: 100,
        dash: 'dashed',
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'annotationStamp', sourceObjectClass: 'annotation',
        sourceObjectKey: `pdf:p${pageNumber}:stamp:${index}`,
        sourceAnnotationSubtype: 'Stamp',
        sourceWidgetRect: [rect.x, rect.y, rect.w, rect.h],
        sourceAnnotationRect: [rect.x, rect.y, rect.w, rect.h],
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        sourceColor: color, sourceOpacity: opacity,
        sourceContents: contents, sourceTitle: title,
        sourceStampName: pdfStandardStampName(contents) ?? pdfStandardStampName(title),
        sourceModificationDate: modificationDate,
        sourceCreationDate: creationDate,
        approximateAppearance: true,
      },
    })
  }
  return layers
}

/**
 * Recover paperclip annotations as hidden native layers.
 *
 * The paperclip of an attachment is part of the imported page image, so the
 * layer stays hidden until the reference is hidden. The rectangle in the user
 * space of the source PDF identifies the annotation in the retained bytes, so
 * the embedded file can be copied into the export.
 */
export function pdfEditableFileAttachmentAnnotations(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (annotation.subtype !== 'FileAttachment' || annotation.hidden || annotation.noView) continue
    const rect = widgetRect(annotation, viewport)
    if (!rect || !bounded(rect.x, rect.y, width, height) ||
        !bounded(rect.x + rect.w, rect.y + rect.h, width, height) ||
        rect.w < 3 || rect.h < 3 || rect.w > 4096 || rect.h > 4096) continue
    const fileName = (annotation.file?.filename ?? '').replace(/[\\/]/g, '/').slice(0, 200)
    const description = (annotation.file?.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
    const color = pdfAnnotationColor(annotation.color)
    layers.push({
      kind: 'shape',
      name: `PDF P${pageNumber} · Attachment: ${fileName || 'File'}`,
      visible: false,
      shape: {
        shape: 'rect', x: rect.x, y: rect.y, w: rect.w, h: rect.h,
        radius: 2, sides: 5, starInset: 50,
        fill: color ?? '#b45309', fillOpacity: 12,
        stroke: color ?? '#b45309', strokeWidth: 1, strokeOpacity: 100,
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'annotationFileAttachment', sourceObjectClass: 'annotation',
        sourceObjectKey: `pdf:p${pageNumber}:attachment:${index}`,
        sourceAnnotationSubtype: 'FileAttachment',
        sourceWidgetRect: [rect.x, rect.y, rect.w, rect.h],
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        sourceFileName: fileName,
        sourceFileDescription: description,
        sourceColor: color ?? undefined,
        sourceIcon: typeof annotation.name === 'string' ? annotation.name.slice(0, 64) : 'PushPin',
        approximateAppearance: true,
      },
    })
  }
  return layers
}

/** Recover free-text annotations as hidden real editable text layers. */
export function pdfEditableFreeTextAnnotations(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (annotation.subtype !== 'FreeText' || annotation.hidden || annotation.noView) continue
    const contents = pdfAnnotationString(annotation, 'contents').replace(/\r\n?/g, '\n')
    if (!contents.trim()) continue
    const rect = widgetRect(annotation, viewport)
    if (!rect || !bounded(rect.x, rect.y, width, height) ||
        !bounded(rect.x + rect.w, rect.y + rect.h, width, height) ||
        rect.w < 3 || rect.h < 3 || rect.w > 4096 || rect.h > 4096) continue
    const rawSize = Number(annotation.defaultAppearanceData?.fontSize ?? 10)
    const fontSize = Number.isFinite(rawSize)
      ? Math.max(4, Math.min(96, rawSize)) : 10
    const color = pdfAnnotationColor(annotation.defaultAppearanceData?.fontColor) ?? '#000000'
    const title = pdfAnnotationString(annotation, 'title')
    layers.push({
      kind: 'text',
      name: `PDF P${pageNumber} · Free text: ${contents.slice(0, 50)}`,
      visible: false,
      text: {
        content: contents.slice(0, 5000), x: rect.x + 2, y: rect.y + 2,
        fontSize, fontFamily: 'Arial', color, bold: false, italic: false,
        align: 'left', lineHeight: 1.2, tracking: 0,
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'annotationFreeText', sourceObjectClass: 'annotation',
        sourceObjectKey: `pdf:p${pageNumber}:freetext:${index}`,
        sourceAnnotationSubtype: 'FreeText',
        sourceWidgetRect: [rect.x, rect.y, rect.w, rect.h],
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        sourceColor: color, sourceFontSize: fontSize,
        sourceContents: contents, sourceTitle: title,
        // The place of the text in its box, so the export can tell whether the
        // user moved the note.
        sourceTextX: rect.x + 2, sourceTextY: rect.y + 2,
        approximateAppearance: true,
      },
    })
  }
  return layers
}

const PDF_DRAWING_SUBTYPES = new Set([
  'Ink', 'Line', 'Square', 'Circle', 'PolyLine', 'Polygon',
])

function mappedVector(viewport: PdfMatrix, dx: number, dy: number) {
  const origin = pt(viewport, 0, 0)
  const end = pt(viewport, dx, dy)
  return { x: end.x - origin.x, y: end.y - origin.y }
}

function drawingBounds(anchors: readonly PathAnchor[]): {
  x: number; y: number; w: number; h: number
} | null {
  const xs = anchors.flatMap(anchor =>
    [anchor.x, anchor.x + anchor.inX, anchor.x + anchor.outX])
  const ys = anchors.flatMap(anchor =>
    [anchor.y, anchor.y + anchor.inY, anchor.y + anchor.outY])
  if (!xs.length || !ys.length ||
      !xs.every(Number.isFinite) || !ys.every(Number.isFinite)) return null
  const x = Math.min(...xs), y = Math.min(...ys)
  return {
    x, y, w: Math.max(1, Math.max(...xs) - x),
    h: Math.max(1, Math.max(...ys) - y),
  }
}

function annotationPathLayer(
  pageNumber: number, index: number, key: string, label: string,
  subtype: string, anchors: PathAnchor[], closed: boolean,
  fill: string | null, stroke: string | null, strokeWidth: number,
  opacity: number, contents: string, title: string,
  pdfRect: number[] | null,
  identity: { sourceAnnotationId?: string; sourceAnnotationOrdinal: number },
): ParsedDocumentLayer | null {
  const bounds = drawingBounds(anchors)
  if (!bounds) return null
  const fillOpacity = Math.round(opacity * 100)
  return {
    kind: 'shape',
    name: `PDF P${pageNumber} · ${label}`,
    visible: false,
    shape: {
      shape: 'path', x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h,
      radius: 0, sides: 5, starInset: 50,
      fill: closed ? fill : null, fillOpacity: closed && fill ? fillOpacity : 0,
      stroke: stroke && strokeWidth > 0 ? stroke : null,
      strokeWidth: stroke && strokeWidth > 0 ? strokeWidth : 0,
      strokeOpacity: stroke && strokeWidth > 0 ? fillOpacity : 0,
      pathAnchors: anchors, pathClosed: closed,
    },
    metadata: {
      sourceFormat: 'pdf', pageNumber,
      ...identity,
      editableObject: subtype === 'Ink' ? 'annotationInk' : 'annotationShape',
      sourceObjectClass: 'annotation',
      sourceObjectKey: `pdf:p${pageNumber}:${key}:${index}`,
      sourceAnnotationSubtype: subtype,
      sourceWidgetRect: [bounds.x, bounds.y, bounds.w, bounds.h],
      sourcePdfRect: pdfRect,
      sourceColor: stroke ?? '', sourceInteriorColor: fill ?? '',
      sourceOpacity: opacity, sourceStrokeWidth: strokeWidth,
      sourceContents: contents, sourceTitle: title,
      approximateAppearance: true,
    },
  }
}

/** Recover ink strokes and geometric annotations as hidden native vector paths. */
export function pdfEditableDrawingAnnotations(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
  status?: PdfRecoveryStatus,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  const push = (layer: ParsedDocumentLayer | null) => {
    if (!layer) return
    if (layers.length < 100) {
      layers.push(layer)
      return
    }
    // The page keeps a bounded number of drawings. The rest would be lost.
    if (status) status.incomplete = true
  }
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    const subtype = annotation.subtype
    if (!subtype || !PDF_DRAWING_SUBTYPES.has(subtype) ||
        annotation.hidden || annotation.noView) continue
    const opacity = pdfAnnotationOpacity(annotation)
    if (opacity <= 0) continue
    const stroke = pdfAnnotationColor(annotation.color)
    const fill = pdfAnnotationColor(annotation.interiorColor)
    const strokeWidth = pdfAnnotationBorderWidth(annotation)
    const contents = pdfAnnotationString(annotation, 'contents')
    const title = pdfAnnotationString(annotation, 'title')
    const pdfRect = pdfAnnotationPdfRect(annotation)

    if (subtype === 'Ink') {
      const inkLists = annotation.inkLists
      if (!inkLists || typeof inkLists.length !== 'number') continue
      // A stroke list keeps a bounded number of strokes, and every stroke a
      // bounded number of points. The rest of the ink would be lost.
      if (inkLists.length > 16 && status) status.incomplete = true
      for (let strokeIndex = 0;
        strokeIndex < Math.min(inkLists.length, 16);
        strokeIndex++) {
        const points = inkLists[strokeIndex]
        if (!points || typeof points.length !== 'number' || points.length < 4) continue
        if (points.length > 8000 && status) status.incomplete = true
        const anchors: PathAnchor[] = []
        for (let point = 0;
          point + 1 < points.length && point < 4000;
          point += 2) {
          const x = Number(points[point]), y = Number(points[point + 1])
          const mapped = pt(viewport, x, y)
          if (!Number.isFinite(mapped.x) || !Number.isFinite(mapped.y) ||
              !bounded(mapped.x, mapped.y, width, height)) {
            anchors.length = 0
            break
          }
          anchors.push({
            x: mapped.x, y: mapped.y, inX: 0, inY: 0, outX: 0, outY: 0, pair: false,
          })
        }
        if (anchors.length < 2) continue
        push(annotationPathLayer(
          pageNumber, index, `ink${strokeIndex}`,
          `Ink ${strokeIndex + 1}: ${(contents || 'Stroke').slice(0, 40)}`,
          subtype, anchors, false, null, stroke ?? '#000000', strokeWidth,
          opacity, contents, title, pdfRect, pdfAnnotationIdentityAt(annotations, index)))
      }
      continue
    }

    if (subtype === 'Line') {
      const line = annotation.lineCoordinates
      if (!line || typeof line.length !== 'number' || line.length < 4) continue
      const start = pt(viewport, Number(line[0]), Number(line[1]))
      const end = pt(viewport, Number(line[2]), Number(line[3]))
      if (![start.x, start.y, end.x, end.y].every(Number.isFinite) ||
          !bounded(start.x, start.y, width, height) ||
          !bounded(end.x, end.y, width, height)) continue
      const anchors: PathAnchor[] = [start, end].map(point => ({
        x: point.x, y: point.y, inX: 0, inY: 0, outX: 0, outY: 0, pair: false,
      }))
      push(annotationPathLayer(
        pageNumber, index, 'line', `Line: ${(contents || 'Annotation').slice(0, 40)}`,
        subtype, anchors, false, null, stroke ?? '#000000', strokeWidth,
        opacity, contents, title, pdfRect, pdfAnnotationIdentityAt(annotations, index)))
      continue
    }

    if (subtype === 'PolyLine' || subtype === 'Polygon') {
      const vertices = annotation.vertices
      if (!vertices || typeof vertices.length !== 'number' || vertices.length < 4) continue
      // A path keeps a bounded number of vertices. The rest would be lost.
      if (vertices.length > 8000 && status) status.incomplete = true
      const anchors: PathAnchor[] = []
      for (let point = 0;
        point + 1 < vertices.length && point < 4000;
        point += 2) {
        const mapped = pt(viewport, Number(vertices[point]), Number(vertices[point + 1]))
        if (!Number.isFinite(mapped.x) || !Number.isFinite(mapped.y) ||
            !bounded(mapped.x, mapped.y, width, height)) {
          anchors.length = 0
          break
        }
        anchors.push({
          x: mapped.x, y: mapped.y, inX: 0, inY: 0, outX: 0, outY: 0, pair: false,
        })
      }
      if (anchors.length < 2) continue
      const closed = subtype === 'Polygon'
      push(annotationPathLayer(
        pageNumber, index, 'poly',
        `${subtype}: ${(contents || 'Annotation').slice(0, 40)}`,
        subtype, anchors, closed, fill, stroke ?? '#000000', strokeWidth,
        opacity, contents, title, pdfRect, pdfAnnotationIdentityAt(annotations, index)))
      continue
    }

    // Square and Circle use the annotation rectangle; map all four corners so
    // a rotated page still produces the correct native path.
    const rect = widgetRect(annotation, viewport)
    if (!rect) continue
    const corners = [
      { x: rect.x, y: rect.y }, { x: rect.x + rect.w, y: rect.y },
      { x: rect.x + rect.w, y: rect.y + rect.h }, { x: rect.x, y: rect.y + rect.h },
    ]
    let anchors: PathAnchor[]
    if (subtype === 'Circle') {
      const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2
      const rx = rect.w / 2, ry = rect.h / 2
      const k = 0.5522847498307936
      const top = pt(viewport, cx, cy - ry)
      const right = pt(viewport, cx + rx, cy)
      const bottom = pt(viewport, cx, cy + ry)
      const left = pt(viewport, cx - rx, cy)
      const topIn = mappedVector(viewport, -rx * k, 0)
      const topOut = mappedVector(viewport, rx * k, 0)
      const rightIn = mappedVector(viewport, 0, -ry * k)
      const rightOut = mappedVector(viewport, 0, ry * k)
      const bottomIn = mappedVector(viewport, rx * k, 0)
      const bottomOut = mappedVector(viewport, -rx * k, 0)
      const leftIn = mappedVector(viewport, 0, ry * k)
      const leftOut = mappedVector(viewport, 0, -ry * k)
      anchors = [
        { x: top.x, y: top.y, inX: topIn.x, inY: topIn.y, outX: topOut.x, outY: topOut.y, pair: true },
        { x: right.x, y: right.y, inX: rightIn.x, inY: rightIn.y, outX: rightOut.x, outY: rightOut.y, pair: true },
        { x: bottom.x, y: bottom.y, inX: bottomIn.x, inY: bottomIn.y, outX: bottomOut.x, outY: bottomOut.y, pair: true },
        { x: left.x, y: left.y, inX: leftIn.x, inY: leftIn.y, outX: leftOut.x, outY: leftOut.y, pair: true },
      ]
    } else {
      anchors = corners.map(point => ({
        x: point.x, y: point.y, inX: 0, inY: 0, outX: 0, outY: 0, pair: false,
      }))
    }
    if (!anchors.every(anchor =>
      bounded(anchor.x, anchor.y, width, height))) continue
    if (!fill && (!stroke || strokeWidth <= 0)) continue
    push(annotationPathLayer(
      pageNumber, index, 'shape',
      `${subtype}: ${(contents || 'Annotation').slice(0, 40)}`,
      subtype, anchors, true, fill, stroke, strokeWidth, opacity, contents, title, pdfRect,
      pdfAnnotationIdentityAt(annotations, index)))
  }
  return layers
}

/** Widget border/background colors are byte components, not normalized floats. */
function pdfWidgetColor(value: unknown): number[] | undefined {
  if (!value || typeof value !== 'object' || !('length' in value)) return undefined
  const raw = Array.from(value as ArrayLike<number>)
  if (raw.length < 3) return undefined
  const color = raw.slice(0, 3)
  if (!color.every(component => typeof component === 'number' && Number.isFinite(component))) {
    return undefined
  }
  return color.map(component => Math.max(0, Math.min(255, Math.round(component))))
}

/** Border style names PDF defines for the `/BS /S` entry. */
const PDF_BORDER_STYLE_NAMES = new Set(['S', 'D', 'B', 'I', 'U'])

/**
 * PDF.js reports the border style as its own enum: 1 solid, 2 dashed,
 * 3 beveled, 4 inset and 5 underline. The names are the PDF `/BS /S` values.
 */
const PDF_BORDER_STYLE_BY_ENUM: Record<number, string> = {
  1: 'S', 2: 'D', 3: 'B', 4: 'I', 5: 'U',
}

/** Translate a reported border style into the PDF `/BS /S` name. */
function pdfBorderStyleName(value: unknown): string | undefined {
  if (typeof value === 'number') return PDF_BORDER_STYLE_BY_ENUM[value]
  if (typeof value === 'string' && PDF_BORDER_STYLE_NAMES.has(value)) return value
  return undefined
}

/**
 * Widget border and appearance characteristics.
 *
 * PDF.js reports the border style of every annotation (`/BS`) and the widget
 * appearance characteristics (`/MK`): border color, background color and the
 * widget rotation. The values are kept so a re-registered widget keeps the
 * border and colors of the imported control.
 */
export interface PdfWidgetBorder {
  /** Border width in PDF points; 0 means the widget has no border. */
  width?: number
  /** Border style: S solid, D dashed, B beveled, I inset, U underline. */
  style?: string
  /** Dash array of a dashed border. */
  dashArray?: number[]
  /** Border color (`/MK /BC`). */
  borderColor?: number[]
  /** Background color (`/MK /BG`). */
  backgroundColor?: number[]
  /** Widget rotation in degrees (`/MK /R`). */
  rotation?: number
}

/** Read the border style and appearance characteristics of a widget. */
export function pdfWidgetBorderInfo(annotation: PdfTextWidget): PdfWidgetBorder | undefined {
  const style = annotation.borderStyle
  const width = style && typeof style.width === 'number' && Number.isFinite(style.width)
    ? Math.max(0, Math.min(8, style.width))
    : undefined
  const name = style ? pdfBorderStyleName(style.style) : undefined
  const dash = style && Array.isArray(style.dashArray)
    ? style.dashArray
      .filter((value): value is number =>
        typeof value === 'number' && Number.isFinite(value) && value >= 0)
      .slice(0, 16)
    : undefined
  const borderColor = pdfWidgetColor(annotation.borderColor)
  const backgroundColor = pdfWidgetColor(annotation.backgroundColor)
  const rotation = Number.isInteger(annotation.rotation) &&
    annotation.rotation! % 90 === 0 && annotation.rotation !== 0
    ? annotation.rotation!
    : undefined
  if (width === undefined && !name && !dash?.length && !borderColor && !backgroundColor &&
      rotation === undefined) return undefined
  return {
    width,
    style: name,
    dashArray: dash?.length ? dash : undefined,
    borderColor,
    backgroundColor,
    rotation,
  }
}

/** Push buttons cannot be re-created by pdf-lib. Recover their box, colors and
 * label as a hidden native placeholder so the control is not silently lost.
 * The name, the flags and the actions of the field are kept as well, so the
 * export can register the button as a real form control. */
export function pdfEditablePushButtonWidgets(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (annotation.subtype !== 'Widget' || annotation.fieldType !== 'Btn' ||
        annotation.pushButton !== true) continue
    const rect = widgetRect(annotation, viewport)
    if (!rect || !bounded(rect.x, rect.y, width, height) ||
        !bounded(rect.x + rect.w, rect.y + rect.h, width, height) ||
        rect.w < 3 || rect.h < 3 || rect.w > 2048 || rect.h > 2048) continue
    const label = (annotation.alternativeText || annotation.fieldName || '').slice(0, 200)
    const actions = pdfFieldActions(annotation)
    const border = pdfWidgetBorderInfo(annotation)
    // A push button runs its action when the reader clicks it. The web address
    // of the action is kept, so a button that cannot be written as a field
    // still opens the same place.
    const url = safePdfLinkUrl(annotation.url ?? annotation.unsafeUrl)
    layers.push({
      kind: 'shape',
      name: `PDF P${pageNumber} · Push button: ${(label || 'Button').slice(0, 50)}`,
      visible: false,
      shape: {
        shape: 'rect', x: rect.x, y: rect.y, w: rect.w, h: rect.h,
        radius: 3, sides: 5, starInset: 50,
        fill: pdfAnnotationColor(annotation.backgroundColor) ?? '#e6e6e6',
        fillOpacity: 100,
        stroke: pdfAnnotationColor(annotation.borderColor) ?? '#333333',
        strokeWidth: 1, strokeOpacity: 100,
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'formPushButton', sourceObjectClass: 'form',
        sourceObjectKey: `pdf:p${pageNumber}:widget:${index}`,
        sourceWidgetIndex: index, sourceWidgetId: annotation.id ?? '',
        sourceFieldName: annotation.fieldName ?? '',
        sourceButtonLabel: label,
        sourceWidgetRect: [rect.x, rect.y, rect.w, rect.h],
        // The rectangle in the points of the source document finds the widget
        // in the retained bytes, so its original appearance can be copied.
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        ...(url ? { sourceUrl: url } : {}),
        sourceFieldActions: actions,
        sourceRequired: annotation.required === true,
        sourceTooltip: typeof annotation.alternativeText === 'string'
          ? annotation.alternativeText.slice(0, 2000)
          : undefined,
        sourceFieldFlags: Number.isInteger(annotation.fieldFlags) ? annotation.fieldFlags : 0,
        sourceBorderWidth: border?.width,
        sourceBorderStyle: border?.style,
        sourceBorderDash: border?.dashArray,
        sourceBorderColor: border?.borderColor,
        sourceBackgroundColor: border?.backgroundColor,
        sourceWidgetRotation: border?.rotation,
        readOnlyField: annotation.readOnly === true,
        approximateAppearance: true,
        // A widget the source keeps out of sight is still part of the form, so
        // it is recovered as a hidden layer and written as an invisible field.
        sourceHidden: annotation.hidden === true || annotation.noView === true,
      },
    })
  }
  return layers
}

/** Recover PDF dropdown/list-box widgets as hidden native text layers. The
 * selected display values become editable text; the original option list,
 * export values and choice flags are retained for structured re-export. */
export function pdfEditableChoiceWidgets(
  annotations: readonly PdfTextWidget[], viewport: PdfMatrix,
  width: number, height: number, pageNumber: number,
): ParsedDocumentLayer[] {
  const layers: ParsedDocumentLayer[] = []
  for (const [index, annotation] of annotations.slice(0, 2000).entries()) {
    if (annotation.subtype !== 'Widget' || annotation.fieldType !== 'Ch' ||
        !Array.isArray(annotation.rect) || annotation.rect.length !== 4 ||
        !annotation.rect.every(v => typeof v === 'number' && Number.isFinite(v))) continue
    const rect = widgetRect(annotation, viewport)
    if (!rect || !bounded(rect.x, rect.y, width, height) ||
        !bounded(rect.x + rect.w, rect.y + rect.h, width, height) ||
        rect.h < 3 || rect.w > 2048 || rect.h > 2048) continue
    const combo = annotation.combo === true
    const options = pdfChoiceOptions(annotation)
    const rawValues = Array.isArray(annotation.fieldValue)
      ? annotation.fieldValue
      : typeof annotation.fieldValue === 'string' ? [annotation.fieldValue] : []
    const selected = rawValues.filter((value): value is string =>
      typeof value === 'string' && value.length > 0 && value.length <= 2000).slice(0, 100)
    const defaults = pdfDefaultStrings(annotation.defaultFieldValue)
    const display = selected.map(value =>
      options.find(option => option.value === value)?.display ?? value)
    // Readers show only one value in a dropdown, while a list box can show a
    // selection per line. The text layer is an editable approximation of the
    // value, not the whole option list.
    const shown = combo ? display.slice(0, 1) : display
    const lineCount = Math.max(1, shown.length)
    const fontSize = Math.max(4, Math.min(96,
      (rect.h - 4) / (lineCount * 1.2) * 0.8))
    const content = shown.join('\n') || ' '
    const border = pdfWidgetBorderInfo(annotation)
    const borderWidth = border?.width ?? annotation.borderStyle?.width
    layers.push({
      kind: 'text',
      name: `PDF P${pageNumber} · ${combo ? 'Dropdown' : 'List'}: ${(annotation.fieldName || 'Choice').slice(0, 50)}`,
      visible: false,
      text: {
        content, x: rect.x + 2, y: rect.y + 2, fontSize, fontFamily: 'Arial',
        color: '#000000', bold: false, italic: false, align: 'left',
        lineHeight: 1.2, tracking: 0,
        ...(combo ? {} : {
          boxWidth: Math.max(1, rect.w - 4),
          boxHeight: Math.max(1, rect.h - 4),
        }),
      },
      metadata: {
        sourceFormat: 'pdf', pageNumber,
        ...pdfAnnotationIdentityAt(annotations, index), editableObject: 'formChoice', sourceObjectClass: 'form',
        sourceObjectKey: `pdf:p${pageNumber}:widget:${index}`,
        sourceWidgetIndex: index, sourceWidgetId: annotation.id ?? '',
        sourceFieldName: annotation.fieldName ?? '',
        sourceFieldValue: selected,
        sourceDefaultValue: defaults,
        sourceFieldActions: pdfFieldActions(annotation),
        sourceWidgetRect: [rect.x, rect.y, rect.w, rect.h],
        // The rectangle in the points of the source document finds the widget
        // in the retained bytes, so its original appearance can be copied.
        sourcePdfRect: pdfAnnotationPdfRect(annotation),
        sourceMultiline: !combo,
        sourceRequired: annotation.required === true,
        sourceTooltip: typeof annotation.alternativeText === 'string'
          ? annotation.alternativeText.slice(0, 2000)
          : undefined,
        sourceFieldFlags: Number.isInteger(annotation.fieldFlags) ? annotation.fieldFlags : 0,
        readOnlyField: annotation.readOnly === true,
        // A widget the source keeps out of sight is still part of the form, so
        // it is recovered as a hidden layer and written as an invisible field.
        sourceHidden: annotation.hidden === true || annotation.noView === true,
        sourceChoiceOptions: options,
        sourceChoiceDisplayText: content,
        sourceChoiceCombo: combo,
        sourceChoiceMultiSelect: annotation.multiSelect === true,
        sourceChoiceEditable: ((annotation.fieldFlags ?? 0) & 0x40000) !== 0,
        sourceBackgroundColor: border?.backgroundColor ?? pdfWidgetColor(annotation.backgroundColor),
        sourceBorderColor: border?.borderColor ?? pdfWidgetColor(annotation.borderColor),
        sourceBorderWidth: typeof borderWidth === 'number' && Number.isFinite(borderWidth)
          ? Math.max(0, Math.min(8, borderWidth))
          : undefined,
        sourceBorderStyle: border?.style,
        sourceBorderDash: border?.dashArray,
        sourceWidgetRotation: border?.rotation,
        approximateAppearance: true,
      },
    })
  }
  return layers
}
