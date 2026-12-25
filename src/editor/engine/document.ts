// ---------- Document model: layer factories, layer preparation (content/mask/filters), full composite ----------
import type { Layer, LayerKind, PathAnchor, PsDocument, Rect, SavedPath, ShapeSpec, TextSpec, BlendIfSettings, AdjustmentType, FilterType, LiveLayerDrag } from '../types'
import { BLEND_GCO } from '../constants/tools'
import { createCanvas, ctx2d, cloneCanvas, uid, getImageData, getProcessingPixelData, putProcessingPixelData, hexToRgb, clamp, canvasProfile, currentCanvasWorkingProfile } from '../utils/canvas'
import * as imageOps from '../image-ops'
import { validateWarpMesh, warpCanvasToMesh, warpCanvasToQuad, warpMeshDestinationPoints } from '../image-ops/transform'
import { applyLayerFX, hasEnabledFX } from './layer-fx'
import { glCompositeDocument } from './gl/gl-composite'
import { traceShapePath } from './shape-path'
import { vectorMaskComponents } from './vector-mask'
import {
  GRADIENT_MESH_TILE_SIZE,
  gradientMeshBounds,
  prepareGradientMeshSamples,
  renderGradientMeshTile,
} from './gradient-mesh'
import { layersForActiveArtboard } from '../artboards'

// ---------- factories ----------
export function newLayer(kind: LayerKind, name: string, w: number, h: number): Layer {
  return {
    id: uid(), name, kind, visible: true, opacity: 100, blendMode: 'normal',
    locked: false, clipped: false,
    canvas: kind === 'raster' ? createCanvas(w, h) : null,
    hdrPixels: null, hdrColorSpace: undefined, _hdrPreviewBefore: null,
    source: null, transform: null, smartFilters: [],
    mask: null, maskEnabled: true,
    adjustment: null, text: null, shape: null, blendIf: null, fx: null,
    _v: 1, _mv: 1,
    children: kind === 'group' ? [] : undefined,
  }
}

function measuredTextWidth(ctx: CanvasRenderingContext2D, text: string, tracking: number, wordSpacing = 0): number {
  let spaces = 0
  for (const ch of text) if (/\s/.test(ch)) spaces++
  return ctx.measureText(text).width
    + Math.max(0, text.length - 1) * tracking
    + spaces * wordSpacing
}

function wrapTextRows(ctx: CanvasRenderingContext2D, spec: TextSpec): string[] {
  const raw = (spec.content || '').split('\n')
  const width = spec.boxWidth
  if (!width || width <= 1) return raw

  const tracking = Number(spec.tracking) || 0
  const wordSpacing = Number(spec.wordSpacing) || 0
  const out: string[] = []
  const pushLongWord = (word: string) => {
    let part = ''
    for (const ch of word) {
      const next = part + ch
      if (part && measuredTextWidth(ctx, next, tracking, wordSpacing) > width) {
        out.push(part)
        part = ch
      } else part = next
    }
    if (part) out.push(part)
  }

  for (const paragraph of raw) {
    if (!paragraph) { out.push(''); continue }
    const words = paragraph.trim().split(/\s+/)
    let line = ''
    for (const word of words) {
      const candidate = line ? line + ' ' + word : word
      if (measuredTextWidth(ctx, candidate, tracking, wordSpacing) <= width) {
        line = candidate
        continue
      }
      if (line) out.push(line)
      if (measuredTextWidth(ctx, word, tracking, wordSpacing) > width) {
        pushLongWord(word)
        line = ''
      } else line = word
    }
    if (line) out.push(line)
  }
  return out.length ? out : ['']
}

function wrapVerticalColumns(spec: TextSpec): string[] {
  const raw = (spec.content || '').split('\n')
  const advance = Math.max(1, spec.fontSize * (spec.lineHeight || 1.2) + (Number(spec.tracking) || 0))
  const maxChars = spec.boxHeight && spec.boxHeight > 1
    ? Math.max(1, Math.floor((spec.boxHeight + Math.max(0, Number(spec.tracking) || 0)) / advance))
    : Number.POSITIVE_INFINITY
  const cols: string[] = []
  for (const paragraph of raw) {
    if (!paragraph) { cols.push(''); continue }
    if (!Number.isFinite(maxChars)) cols.push(paragraph)
    else for (let i = 0; i < paragraph.length; i += maxChars) cols.push(paragraph.slice(i, i + maxChars))
  }
  return cols.length ? cols : ['']
}


function textAlphaBounds(canvas: HTMLCanvasElement): Rect | null {
  const img = getImageData(canvas)
  const d = img.data
  let minX = canvas.width, minY = canvas.height, maxX = -1, maxY = -1
  for (let y = 0; y < canvas.height; y++) {
    const row = y * canvas.width
    for (let x = 0; x < canvas.width; x++) {
      if (d[(row + x) * 4 + 3] <= 2) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  return maxX >= minX && maxY >= minY
    ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
    : null
}

function warpTextCanvas(doc: PsDocument, base: HTMLCanvasElement, spec: TextSpec): HTMLCanvasElement {
  const style = spec.warpStyle ?? 'none'
  const bend = clamp(Number(spec.warpBend) || 0, -100, 100) / 100
  const hDist = clamp(Number(spec.warpHorizontal) || 0, -100, 100) / 100
  const vDist = clamp(Number(spec.warpVertical) || 0, -100, 100) / 100
  if (style === 'none' && Math.abs(hDist) < .001 && Math.abs(vDist) < .001) return base

  const b = textAlphaBounds(base)
  if (!b) return base
  const warped = createCanvas(doc.width, doc.height)
  const wc = ctx2d(warped)
  wc.imageSmoothingEnabled = true
  wc.imageSmoothingQuality = 'high'
  const amp = bend * Math.max(spec.fontSize * 1.35, Math.min(b.w * .30, b.h * 1.8))
  const cy = b.y + b.h / 2
  const width = Math.max(1, Math.ceil(b.w))

  for (let ix = 0; ix < width; ix++) {
    const sx = b.x + ix
    const t = width <= 1 ? .5 : ix / (width - 1)
    const u = t * 2 - 1
    let yShift = 0
    let scaleY = 1
    if (style === 'arc') yShift = -amp * (1 - u * u)
    else if (style === 'arch') yShift = -amp * (1 - Math.abs(u))
    else if (style === 'bulge') scaleY = Math.max(.12, 1 + bend * (1 - u * u) * .85)
    else if (style === 'flag') yShift = amp * Math.sin(t * Math.PI * 2)
    else if (style === 'wave') yShift = amp * Math.sin(t * Math.PI * 4)
    const dh = Math.max(1, b.h * scaleY)
    const dy = cy - dh / 2 + yShift
    wc.drawImage(base, sx, b.y, 1, b.h, sx, dy, 1.25, dh)
  }

  if (Math.abs(hDist) < .001 && Math.abs(vDist) < .001) return warped
  const out = createCanvas(doc.width, doc.height)
  const oc = ctx2d(out)
  const cx = b.x + b.w / 2
  const by = b.y + b.h / 2
  oc.translate(cx, by)
  oc.transform(1, vDist * .45, hDist * .45, 1, 0, 0)
  oc.translate(-cx, -by)
  oc.drawImage(warped, 0, 0)
  return out
}


type PathSample = { x: number; y: number; len: number; angle: number }

/** Evaluate a cubic Bezier at t (0..1). */
function cubicPoint(p0: PathAnchor, c1: { x: number; y: number }, c2: { x: number; y: number }, p3: PathAnchor, t: number): { x: number; y: number } {
  const omt = 1 - t
  const omt2 = omt * omt
  const t2 = t * t
  return {
    x: omt2 * omt * p0.x + 3 * omt2 * t * c1.x + 3 * omt * t2 * c2.x + t2 * t * p3.x,
    y: omt2 * omt * p0.y + 3 * omt2 * t * c1.y + 3 * omt * t2 * c2.y + t2 * t * p3.y,
  }
}

/** Derivative of the cubic at t; used as the contour tangent. */
function cubicTangent(p0: PathAnchor, c1: { x: number; y: number }, c2: { x: number; y: number }, p3: PathAnchor, t: number): { x: number; y: number } {
  const omt = 1 - t
  return {
    x: 3 * omt * omt * (c1.x - p0.x) + 6 * omt * t * (c2.x - c1.x) + 3 * t * t * (p3.x - c2.x),
    y: 3 * omt * omt * (c1.y - p0.y) + 6 * omt * t * (c2.y - c1.y) + 3 * t * t * (p3.y - c2.y),
  }
}

/** Sample a saved-path contour into arc-length ordered points with tangents. */
function sampleContour(anchors: PathAnchor[], closed: boolean): { samples: PathSample[]; totalLength: number } {
  const samples: PathSample[] = []
  let len = 0
  const n = anchors.length
  if (n < 2) return { samples, totalLength: 0 }
  const segCount = closed ? n : n - 1
  let prev: { x: number; y: number } | null = null
  for (let si = 0; si < segCount; si++) {
    const p0 = anchors[si]
    const p1 = anchors[(si + 1) % n]
    const c1 = { x: p0.x + p0.outX, y: p0.y + p0.outY }
    const c2 = { x: p1.x + p1.inX, y: p1.y + p1.inY }
    const est = Math.hypot(c1.x - p0.x, c1.y - p0.y)
      + Math.hypot(c2.x - c1.x, c2.y - c1.y)
      + Math.hypot(p1.x - c2.x, p1.y - c2.y)
    const steps = Math.max(8, Math.ceil(est / 2))
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const pt = cubicPoint(p0, c1, c2, p1, t)
      if (k === 0 && prev !== null) continue
      const tan = cubicTangent(p0, c1, c2, p1, t)
      const angle = Math.atan2(tan.y, tan.x)
      if (prev) len += Math.hypot(pt.x - prev.x, pt.y - prev.y)
      samples.push({ x: pt.x, y: pt.y, len, angle })
      prev = pt
    }
  }
  for (let i = 0; i < samples.length; i++) {
    const next = samples[(i + 1) % samples.length]
    const curr = samples[i]
    const dx = next.x - curr.x, dy = next.y - curr.y
    if (dx !== 0 || dy !== 0) curr.angle = Math.atan2(dy, dx)
  }
  return { samples, totalLength: len }
}

/** Position + tangent at arc-length distance s along the sampled contour. */
function pointAtLength(samples: PathSample[], totalLength: number, s: number): PathSample {
  if (samples.length === 0) return { x: 0, y: 0, len: 0, angle: 0 }
  s = clamp(s, 0, totalLength)
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i], b = samples[i + 1]
    if (s >= a.len && s <= b.len) {
      const t = b.len === a.len ? 0 : (s - a.len) / (b.len - a.len)
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, len: s, angle: a.angle }
    }
  }
  const last = samples[samples.length - 1]
  return { x: last.x, y: last.y, len: last.len, angle: last.angle }
}

/** Position + tangent at arc-length fraction `f` (0 = path start, 1 = path end)
 * along a saved-path contour.
 *
 * Headless-testable marker geometry for text-on-path editing: given a path's
 * anchors and an arc-length fraction, returns the doc-space point on the
 * contour and the contour tangent angle there. Pure geometry — no canvas and
 * no TextSpec. Returns null when the path has no measurable length.
 */
export function pathPointAtFraction(anchors: PathAnchor[], closed: boolean, f: number): { x: number; y: number; angle: number } | null {
  const { samples, totalLength } = sampleContour(anchors, !!closed)
  if (totalLength <= 0 || samples.length < 2) return null
  const ff = Number.isFinite(f) ? f : 0
  const s = clamp(ff, 0, 1) * totalLength
  const p = pointAtLength(samples, totalLength, s)
  return { x: p.x, y: p.y, angle: p.angle }
}

/** Nearest arc-length fraction (0..1) on the contour to doc point (x, y).
 * Maps a marker drag position onto the trim window; returns null for empty
 * paths. The returned fraction is always clamped to [0, 1].
 */
export function pathFractionAtPoint(anchors: PathAnchor[], closed: boolean, x: number, y: number): number | null {
  const { samples, totalLength } = sampleContour(anchors, !!closed)
  if (totalLength <= 0 || samples.length === 0) return null
  let best = 0
  let bestD = Infinity
  for (const s of samples) {
    const d = Math.hypot(s.x - x, s.y - y)
    if (d < bestD) { bestD = d; best = s.len / totalLength }
  }
  return clamp(best, 0, 1)
}

/** Render glyphs along a saved-path contour. Each glyph is centered on its */
function renderTextOnPath(ctx: CanvasRenderingContext2D, spec: TextSpec, path: SavedPath): void {
  const content = spec.content || ''
  const fontSize = Math.max(1, spec.fontSize)
  const tracking = Number(spec.tracking) || 0
  const baselineShift = Number(spec.baselineShift) || 0
  const side = spec.side === 'below' ? -1 : 1
  const flip = !!spec.flip
  const startTrim = clamp(Number(spec.startTrim) || 0, 0, 1)
  const endTrim = clamp(Number(spec.endTrim) || 1, 0, 1)
  const nOff = side * fontSize * 0.35 + baselineShift
  const { samples, totalLength } = sampleContour(path.anchors, !!path.closed)
  if (totalLength <= 0 || samples.length < 2) return
  const s0 = startTrim * totalLength
  const s1 = endTrim * totalLength
  let s = s0
  for (const ch of content) {
    if (s > s1) break
    const p = pointAtLength(samples, totalLength, s)
    const nx = Math.sin(p.angle)
    const ny = -Math.cos(p.angle)
    const px = p.x + nx * nOff
    const py = p.y + ny * nOff
    const width = ctx.measureText(ch).width
    ctx.save()
    ctx.translate(px, py)
    ctx.rotate(p.angle)
    if (flip) ctx.scale(1, -1)
    ctx.fillText(ch, -width / 2, 0)
    ctx.restore()
    s += width + tracking
  }
}

export function renderTextCanvas(doc: PsDocument, spec: TextSpec): HTMLCanvasElement {
  const c = createCanvas(doc.width, doc.height)
  const ctx = ctx2d(c)
  const weight = clamp(Math.round(Number(spec.fontWeight) || (spec.bold ? 700 : 400)), 100, 900)
  const style = spec.italic ? 'italic ' : ''
  ctx.font = `${style}${weight} ${spec.fontSize}px ${spec.fontFamily}`
  const fontCtx = ctx as any
  fontCtx.fontKerning = spec.kerning === false ? 'none' : 'normal'
  fontCtx.fontVariantLigatures = spec.ligatures === false ? 'none' : 'normal'
  fontCtx.fontVariantCaps = spec.smallCaps === true ? 'small-caps' : 'normal'
  fontCtx.fontStretch = spec.fontStretch ?? 'normal'
  ctx.fillStyle = spec.color
  ctx.textBaseline = 'alphabetic'

  ctx.save()
  if (spec.boxWidth && spec.boxHeight) {
    ctx.beginPath()
    ctx.rect(spec.x, spec.y, Math.max(1, spec.boxWidth), Math.max(1, spec.boxHeight))
    ctx.clip()
  }

  const tracking = Number(spec.tracking) || 0
  const wordSpacing = Number(spec.wordSpacing) || 0
  const baselineShift = Number(spec.baselineShift) || 0
  const lh = spec.fontSize * (spec.lineHeight || 1.2)

  if (spec.pathId) {
    const path = doc.savedPaths?.find(p => p.id === spec.pathId)
    if (path && path.anchors && path.anchors.length >= 2) {
      renderTextOnPath(ctx, spec, path)
    }
    ctx.restore()
    return warpTextCanvas(doc, c, spec)
  }

  if (spec.direction === 'vertical') {
    const columns = wrapVerticalColumns(spec)
    const charAdvance = Math.max(1, lh + tracking)
    const longest = Math.max(1, ...columns.map(v => v.length))
    const areaW = Math.max(spec.fontSize, spec.boxWidth ?? columns.length * lh)
    const areaH = Math.max(spec.fontSize, spec.boxHeight ?? longest * charAdvance)
    ctx.textAlign = 'center'

    columns.forEach((column, ci) => {
      const x = spec.x + areaW - spec.fontSize * .55 - ci * lh
      const contentH = Math.max(0, column.length * charAdvance - tracking)
      let y = spec.y
      if (spec.align === 'center') y += (areaH - contentH) / 2
      else if (spec.align === 'right') y += areaH - contentH

      for (let i = 0; i < column.length; i++) {
        const ch = column[i]
        const baseline = y + spec.fontSize * .85 + i * charAdvance - baselineShift
        ctx.fillText(ch, x, baseline)
      }

      if ((spec.underline || spec.strikethrough) && column.length) {
        ctx.strokeStyle = spec.color
        ctx.lineWidth = Math.max(1, spec.fontSize / 18)
        const y0 = y
        const y1 = y + contentH
        if (spec.underline) {
          const ux = x + spec.fontSize * .56
          ctx.beginPath(); ctx.moveTo(ux, y0); ctx.lineTo(ux, y1); ctx.stroke()
        }
        if (spec.strikethrough) {
          ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke()
        }
      }
    })
  } else {
    const lines = wrapTextRows(ctx, spec)
    const widths = lines.map(l => measuredTextWidth(ctx, l, tracking, wordSpacing))
    const maxW = Math.max(...widths, 1)
    const areaW = Math.max(1, spec.boxWidth ?? maxW)
    const applyAlign = (x: number, lineW: number) => {
      if (spec.align === 'center') return x + (areaW - lineW) / 2
      if (spec.align === 'right') return x + (areaW - lineW)
      return x
    }

    if (tracking || wordSpacing) {
      lines.forEach((line, li) => {
        let x = applyAlign(spec.x, widths[li])
        const y = spec.y + spec.fontSize * 0.85 + li * lh - baselineShift
        for (let ci = 0; ci < line.length; ci++) {
          const ch = line[ci]
          ctx.fillText(ch, x, y)
          x += ctx.measureText(ch).width
            + (ci < line.length - 1 ? tracking : 0)
            + (/\s/.test(ch) ? wordSpacing : 0)
        }
      })
    } else {
      lines.forEach((line, li) => {
        ctx.fillText(line, applyAlign(spec.x, widths[li]), spec.y + spec.fontSize * 0.85 + li * lh - baselineShift)
      })
    }

    if (spec.underline || spec.strikethrough) {
      ctx.strokeStyle = spec.color
      ctx.lineWidth = Math.max(1, spec.fontSize / 18)
      for (let li = 0; li < lines.length; li++) {
        if (!lines[li]) continue
        const x = applyAlign(spec.x, widths[li])
        const y = spec.y + spec.fontSize * 0.85 + li * lh - baselineShift
        if (spec.underline) {
          const uy = y + Math.max(1, spec.fontSize * 0.08)
          ctx.beginPath(); ctx.moveTo(x, uy); ctx.lineTo(x + widths[li], uy); ctx.stroke()
        }
        if (spec.strikethrough) {
          const sy = y - spec.fontSize * 0.30
          ctx.beginPath(); ctx.moveTo(x, sy); ctx.lineTo(x + widths[li], sy); ctx.stroke()
        }
      }
    }
  }

  ctx.restore()
  return warpTextCanvas(doc, c, spec)
}

function applyShapeDash(ctx: CanvasRenderingContext2D, spec: ShapeSpec) {
  if (spec.dash === 'dashed') ctx.setLineDash([Math.max(1, spec.strokeWidth) * 3, Math.max(1, spec.strokeWidth) * 2])
  else if (spec.dash === 'dotted') ctx.setLineDash([Math.max(1, spec.strokeWidth) * .25, Math.max(1, spec.strokeWidth) * 1.8])
  else if (spec.dash === 'custom') ctx.setLineDash([Math.max(1, spec.dashLength ?? 12), Math.max(1, spec.gapLength ?? 8)])
  else ctx.setLineDash([])
}

function strokeLineArrows(ctx: CanvasRenderingContext2D, spec: ShapeSpec) {
  if (spec.shape !== 'line' || (!spec.arrowStart && !spec.arrowEnd)) return
  const x0 = spec.x, y0 = spec.y, x1 = spec.x + spec.w, y1 = spec.y + spec.h
  const angle = Math.atan2(y1 - y0, x1 - x0)
  const len = Math.max(8, (spec.strokeWidth || 2) * 4)
  const spread = Math.PI / 7
  const draw = (x: number, y: number, a: number) => {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x - Math.cos(a - spread) * len, y - Math.sin(a - spread) * len)
    ctx.moveTo(x, y)
    ctx.lineTo(x - Math.cos(a + spread) * len, y - Math.sin(a + spread) * len)
    ctx.stroke()
  }
  if (spec.arrowEnd) draw(x1, y1, angle)
  if (spec.arrowStart) draw(x0, y0, angle + Math.PI)
}

function renderGradientMeshShape(
  ctx: CanvasRenderingContext2D,
  doc: PsDocument,
  spec: ShapeSpec,
): boolean {
  const mesh = spec.gradientMesh
  if (!mesh) return false
  const frame = { x: spec.x, y: spec.y, width: spec.w, height: spec.h }
  const bounds = gradientMeshBounds(mesh, frame)
  if (!bounds) return false
  const left = Math.max(0, Math.floor(bounds.left))
  const top = Math.max(0, Math.floor(bounds.top))
  const right = Math.min(doc.width, Math.ceil(bounds.right))
  const bottom = Math.min(doc.height, Math.ceil(bounds.bottom))
  if (right <= left || bottom <= top) return false

  const tileCanvas = createCanvas(GRADIENT_MESH_TILE_SIZE, GRADIENT_MESH_TILE_SIZE)
  const tileContext = ctx2d(tileCanvas)
  const preparedSamples = prepareGradientMeshSamples(mesh)
  ctx.save()
  traceShapePath(ctx, spec)
  ctx.clip()
  let rendered = true
  renderTiles: for (let tileY = Math.floor(top / GRADIENT_MESH_TILE_SIZE) * GRADIENT_MESH_TILE_SIZE;
    tileY < bottom; tileY += GRADIENT_MESH_TILE_SIZE) {
    const tileHeight = Math.min(GRADIENT_MESH_TILE_SIZE, bottom - tileY)
    for (let tileX = Math.floor(left / GRADIENT_MESH_TILE_SIZE) * GRADIENT_MESH_TILE_SIZE;
      tileX < right; tileX += GRADIENT_MESH_TILE_SIZE) {
      const tileWidth = Math.min(GRADIENT_MESH_TILE_SIZE, right - tileX)
      const image = tileContext.createImageData(tileWidth, tileHeight)
      if (!renderGradientMeshTile(
        mesh,
        frame,
        { x: tileX, y: tileY, width: tileWidth, height: tileHeight },
        image.data,
        preparedSamples,
      )) {
        rendered = false
        break renderTiles
      }
      tileContext.putImageData(image, 0, 0)
      ctx.drawImage(
        tileCanvas,
        0, 0, tileWidth, tileHeight,
        tileX, tileY, tileWidth, tileHeight,
      )
    }
  }
  ctx.restore()
  return rendered
}

export function renderShapeCanvas(doc: PsDocument, spec: ShapeSpec): HTMLCanvasElement {
  const c = createCanvas(doc.width, doc.height)
  const ctx = ctx2d(c)
  if (spec.gradientMesh) {
    renderGradientMeshShape(ctx, doc, spec)
    if (spec.stroke && spec.strokeWidth > 0) {
      ctx.save()
      ctx.strokeStyle = spec.stroke
      ctx.globalAlpha = clamp((spec.strokeOpacity ?? 100) / 100, 0, 1)
      ctx.lineWidth = spec.strokeWidth
      traceShapePath(ctx, spec)
      ctx.stroke()
      ctx.restore()
    }
    return c
  }
  if (spec.vectorPaint) {
    const tracePaintPath = (anchors: import('../types').PathAnchor[], closed: boolean) => {
      if (anchors.length < 2) return
      ctx.moveTo(anchors[0].x, anchors[0].y)
      for (let i = 1; i < anchors.length; i++) {
        const p0 = anchors[i - 1], p1 = anchors[i]
        ctx.bezierCurveTo(p0.x + p0.outX, p0.y + p0.outY, p1.x + p1.inX, p1.y + p1.inY, p1.x, p1.y)
      }
      if (closed) {
        const p0 = anchors[anchors.length - 1], p1 = anchors[0]
        ctx.bezierCurveTo(p0.x + p0.outX, p0.y + p0.outY, p1.x + p1.inX, p1.y + p1.inY, p1.x, p1.y)
        ctx.closePath()
      }
    }
    for (const region of spec.vectorPaint.regions) {
      ctx.save()
      ctx.beginPath()
      ctx.globalAlpha = Math.max(0, Math.min(1, region.opacity / 100))
      tracePaintPath(region.anchors, true)
      for (const hole of region.holes ?? []) tracePaintPath(hole, true)
      ctx.fillStyle = region.fill
      ctx.fill('evenodd')
      ctx.restore()
    }
    for (const boundary of spec.vectorPaint.boundaries) {
      if (!boundary.stroke || boundary.strokeWidth <= 0) continue
      ctx.save()
      ctx.beginPath()
      ctx.globalAlpha = Math.max(0, Math.min(1, boundary.strokeOpacity / 100))
      ctx.strokeStyle = boundary.stroke
      ctx.lineWidth = boundary.strokeWidth
      ctx.lineJoin = 'round'
      ctx.lineCap = boundary.lineCap ?? 'round'
      const dash = boundary.dash === 'dashed'
        ? [boundary.dashLength ?? boundary.strokeWidth * 3, boundary.gapLength ?? boundary.strokeWidth * 2]
        : boundary.dash === 'dotted'
          ? [Math.max(1, boundary.strokeWidth * 0.25), boundary.gapLength ?? boundary.strokeWidth * 1.5]
          : boundary.dash === 'custom'
            ? [boundary.dashLength ?? boundary.strokeWidth * 3, boundary.gapLength ?? boundary.strokeWidth * 2]
            : []
      ctx.setLineDash(dash)
      tracePaintPath(boundary.anchors, boundary.closed)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.restore()
    }
    return c
  }
  const { shape } = spec
  traceShapePath(ctx, spec)
  if (shape === 'line' || shape === 'curve') {
    ctx.save()
    ctx.globalAlpha = Math.max(0, Math.min(1, (spec.strokeOpacity ?? 100) / 100))
    ctx.strokeStyle = spec.stroke || spec.fill || '#ffffff'
    ctx.lineWidth = spec.strokeWidth || 2
    ctx.lineCap = spec.lineCap ?? 'round'
    applyShapeDash(ctx, spec)
    ctx.stroke()
    ctx.setLineDash([])
    strokeLineArrows(ctx, spec)
    ctx.restore()
  } else {
    if (spec.fill) {
      ctx.save()
      ctx.globalAlpha = Math.max(0, Math.min(1, (spec.fillOpacity ?? 100) / 100))
      ctx.fillStyle = spec.fill
      ctx.fill()
      ctx.restore()
    }
    if (spec.stroke && spec.strokeWidth > 0) {
      const align = spec.strokeAlign ?? 'center'
      const alpha = Math.max(0, Math.min(1, (spec.strokeOpacity ?? 100) / 100))
      if (align === 'center') {
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.strokeStyle = spec.stroke
        ctx.lineWidth = spec.strokeWidth
        ctx.lineJoin = 'round'
        applyShapeDash(ctx, spec)
        traceShapePath(ctx, spec)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.restore()
      } else if (align === 'inside') {
        // Canvas strokes are center-aligned. Double the width and clip to the
        // vector interior so the visible half has the requested stroke width.
        ctx.save()
        traceShapePath(ctx, spec)
        ctx.clip()
        ctx.globalAlpha = alpha
        ctx.strokeStyle = spec.stroke
        ctx.lineWidth = spec.strokeWidth * 2
        ctx.lineJoin = 'round'
        applyShapeDash(ctx, spec)
        traceShapePath(ctx, spec)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.restore()
      } else {
        // Outside alignment is rendered on a temporary surface: draw a 2×
        // center stroke, punch out the shape interior, then composite at the
        // requested opacity. This preserves the fill beneath it.
        const strokeCanvas = createCanvas(doc.width, doc.height)
        const sc = ctx2d(strokeCanvas)
        sc.strokeStyle = spec.stroke
        sc.lineWidth = spec.strokeWidth * 2
        sc.lineJoin = 'round'
        applyShapeDash(sc, spec)
        traceShapePath(sc, spec)
        sc.stroke()
        sc.setLineDash([])
        sc.globalCompositeOperation = 'destination-out'
        traceShapePath(sc, spec)
        sc.fillStyle = '#000'
        sc.fill()
        sc.globalCompositeOperation = 'source-over'
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.drawImage(strokeCanvas, 0, 0)
        ctx.restore()
      }
    }
  }
  return c
}

// ---------- blend-if ----------
/** Gray Rec.601 luma feeding the Blend-If range test. Float32 buffers keep
 * the fractional luma so the range test sees sub-8-bit detail; Uint8 8-bit
 * buffers keep the historical rounded integer luma. */
export function blendIfLuma(r: number, g: number, b: number, float: boolean): number {
  const v = 0.299 * r + 0.587 * g + 0.114 * b
  return float ? v : Math.round(v)
}

/** Blend-If alpha for one source pixel. Float32 (32-bit / scene-linear)
 * buffers keep the fractional product so soft transparency survives a factor
 * < 1; Uint8 8-bit buffers keep the historical rounded integer alpha. */
export function blendIfAlpha(a: number, f: number, float: boolean): number {
  const out = a * f
  return float ? out : Math.round(out)
}

export function blendIfFactor(settings: BlendIfSettings, layerVal: number, underVal: number): number {
  // Scene-linear policy: the Blend-If sliders speak the 0-255 display range.
  // Scene-linear (HDR) samples can exceed 255 (src/editor/image-ops/pixel-data.ts:13-15),
  // so clamp the value used for the lo/hi range test into [0, 255] before
  // testing -- an HDR highlight is tested like SDR white instead of being cut
  // harder than a 255 pixel. 8-bit samples are already in range, so this is a
  // no-op for them. Only the blend-if alpha factor is affected; the drawn
  // pixel colors are never modified by the range test.
  const display = (v: number) => clamp(v, 0, 255)
  const f = (s: { lo: number; loSoft: number; hi: number; hiSoft: number }, v: number) => {
    v = display(v)
    let a = 1
    if (s.lo > 0 || s.loSoft > 0) {
      if (v < s.lo - s.loSoft) a = 0
      else if (v < s.lo) a = (v - (s.lo - s.loSoft)) / Math.max(1, s.loSoft)
    }
    if (s.hi < 255 || s.hiSoft > 0) {
      if (v > s.hi + s.hiSoft) a = 0
      else if (v > s.hi) a *= (s.hi + s.hiSoft - v) / Math.max(1, s.hiSoft)
    }
    return clamp(a, 0, 1)
  }
  const thisF = f(settings.thisLayer, layerVal)
  const underF = f(settings.underLayer, underVal)
  return thisF * underF
}

/** draw src onto target applying the layer's blend-if against the current accumulation */
function drawWithBlendIf(
  targetCtx: CanvasRenderingContext2D, src: HTMLCanvasElement, layer: Layer, acc: HTMLCanvasElement
) {
  const alpha = layer.opacity / 100
  const gco = BLEND_GCO[layer.blendMode] || 'source-over'
  if (!layer.blendIf) {
    targetCtx.save()
    targetCtx.globalAlpha = alpha
    try { targetCtx.globalCompositeOperation = gco } catch { /* fallback */ }
    targetCtx.drawImage(src, 0, 0)
    targetCtx.restore()
    return
  }
  const w = acc.width, h = acc.height
  const accData = getProcessingPixelData(acc)
  const srcData = getProcessingPixelData(src)
  const ad = accData.data, sd = srcData.data
  const floatSrc = imageOps.isFloatPixelImage(srcData)
  const b = layer.blendIf
  const chanIdx = b.channel === 'r' ? 0 : b.channel === 'g' ? 1 : b.channel === 'b' ? 2 : -1
  for (let i = 0; i < sd.length; i += 4) {
    if (sd[i + 3] === 0) continue
    const lv = chanIdx === -1
      ? blendIfLuma(sd[i], sd[i + 1], sd[i + 2], floatSrc)
      : sd[i + chanIdx]
    const uv = chanIdx === -1
      ? blendIfLuma(ad[i], ad[i + 1], ad[i + 2], floatSrc)
      : ad[i + chanIdx]
    const f = blendIfFactor(b, lv, uv)
    if (f < 1) sd[i + 3] = blendIfAlpha(sd[i + 3], f, floatSrc)
  }
  const tmp = createCanvas(w, h)
  putProcessingPixelData(tmp, srcData)
  targetCtx.save()
  targetCtx.globalAlpha = alpha
  try { targetCtx.globalCompositeOperation = gco } catch { /* fallback */ }
  targetCtx.drawImage(tmp, 0, 0)
  targetCtx.restore()
}

// ---------- adjustment layer application ----------
function applyAdjustmentToCanvas(src: HTMLCanvasElement, type: AdjustmentType, params: Record<string, any>): HTMLCanvasElement {
  const out = cloneCanvas(src)
  const img = getProcessingPixelData(out)
  imageOps.applyAdjustment(img, type, params)
  putProcessingPixelData(out, img)
  return out
}

function applyAdjustmentLayerOver(target: HTMLCanvasElement, layer: Layer) {
  const source = target
  if (!layer.adjustment) return
  let result = applyAdjustmentToCanvas(source, layer.adjustment.type, layer.adjustment.params)
  if (layer.maskEnabled && layer.mask) {
    const tmp = createCanvas(result.width, result.height)
    const tc = ctx2d(tmp)
    tc.drawImage(result, 0, 0)
    tc.globalCompositeOperation = 'destination-in'
    tc.drawImage(layer.mask, 0, 0)
    result = tmp
  }
  const ctx = ctx2d(target)
  ctx.save()
  ctx.globalAlpha = layer.opacity / 100
  try { ctx.globalCompositeOperation = BLEND_GCO[layer.blendMode] || 'source-over' } catch { /* noop */ }
  ctx.drawImage(result, 0, 0)
  ctx.restore()
}

// ---------- layer preparation (cached) ----------
/**
 * Blur dialogs used to run the full JS pixel filter synchronously inside the
 * compositor on every slider tick. On a large document that can monopolize
 * the UI thread before the user even presses OK. Canvas2D's native blur is a
 * sufficiently close live-preview approximation; the committed operation
 * still uses the image-ops implementation in the pixel worker.
 */
function applyFastPreviewFilter(out: HTMLCanvasElement, type: FilterType, params: Record<string, any>): boolean {
  if (type !== 'gaussian-blur' && type !== 'box-blur') return false
  const radius = Math.max(0, Number(params.radius) || 0)
  if (radius < 0.1) return true
  const tmp = createCanvas(out.width, out.height)
  const tc = ctx2d(tmp)
  if (!('filter' in tc)) return false
  tc.filter = `blur(${Math.min(250, radius)}px)`
  tc.drawImage(out, 0, 0)
  tc.filter = 'none'
  const oc = ctx2d(out)
  oc.clearRect(0, 0, out.width, out.height)
  oc.drawImage(tmp, 0, 0)
  return true
}

export function prepareLayer(doc: PsDocument, layer: Layer): HTMLCanvasElement | null {
  const baseCacheKey = `${doc._epoch}|${layer._v}|${layer._mv}|${layer.maskEnabled ? 1 : 0}|vm${layer.vectorMask?.enabled === false ? 0 : layer.vectorMask ? 1 : 0}|${doc.previewFilter && doc.previewFilter.layerId === layer.id ? JSON.stringify(doc.previewFilter) : ''}|${layer.fx ? 'fx' : ''}`
  const cacheKey = `${baseCacheKey}|${doc._strokeLayerId === layer.id ? `st${doc._strokeV}` : ''}`
  const anyLayer = layer as any
  if (anyLayer._cacheKey === cacheKey && anyLayer._cache) return anyLayer._cache

  const cachedBase = anyLayer._strokeBaseCacheKey === baseCacheKey
    ? anyLayer._strokeBaseCache as HTMLCanvasElement | undefined
    : undefined
  let content: HTMLCanvasElement | null = null
  let contentDX = 0, contentDY = 0 // doc-space registration of `content` (raster offset)
  if (!cachedBase) {
  if (layer.kind === 'raster' && layer.canvas) {
    content = layer.canvas
    contentDX = layer.offsetX ?? 0
    contentDY = layer.offsetY ?? 0
  }
  else if (layer.kind === 'text' && layer.text) content = renderTextCanvas(doc, layer.text)
  else if (layer.kind === 'shape' && layer.shape) content = renderShapeCanvas(doc, layer.shape)
  else if (layer.kind === 'smart' && layer.source) {
    const c = createCanvas(doc.width, doc.height)
    const ctx = ctx2d(c)
    const t = layer.transform || { x: doc.width / 2, y: doc.height / 2, scale: 1, rotation: 0 }
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    const affineQuad = () => {
      const hw = layer.source!.width * t.scale / 2
      const hh = layer.source!.height * t.scale / 2
      const cos = Math.cos(t.rotation), sin = Math.sin(t.rotation)
      const map = (x: number, y: number) => ({
        x: t.x + x * cos - y * sin,
        y: t.y + x * sin + y * cos,
      })
      return [map(-hw, -hh), map(hw, -hh), map(hw, hh), map(-hw, hh)]
    }
    const quad = t.quad?.length === 4 ? t.quad : affineQuad()
    const mesh = validateWarpMesh(t.warp)
    if (mesh) {
      const destination = warpMeshDestinationPoints(mesh, quad)
      const warped = warpCanvasToMesh(layer.source, mesh, destination)
      ctx.drawImage(warped.canvas, warped.offsetX, warped.offsetY)
    } else if (t.quad?.length === 4) {
      const warped = warpCanvasToQuad(layer.source, t.quad)
      ctx.drawImage(warped.canvas, warped.offsetX, warped.offsetY)
    } else {
      ctx.save()
      ctx.translate(t.x, t.y)
      ctx.rotate(t.rotation)
      ctx.scale(t.scale, t.scale)
      ctx.drawImage(layer.source, -layer.source.width / 2, -layer.source.height / 2)
      ctx.restore()
    }
    content = c
  }
  if (!cachedBase && !content) return null
  }

  // Cache the expensive, unchanged layer content separately from the live
  // stroke. Pointer movement changes _strokeV every frame, but it must not
  // rerender text/smart transforms or re-run smart and preview filters.
  let out: HTMLCanvasElement
  if (cachedBase) {
    const previewCanvas = anyLayer._strokePreviewCanvas as HTMLCanvasElement | undefined
    if (previewCanvas && previewCanvas.width === doc.width && previewCanvas.height === doc.height) {
      out = previewCanvas
    } else {
      out = createCanvas(doc.width, doc.height)
      anyLayer._strokePreviewCanvas = out
    }
    const previewCtx = ctx2d(out)
    previewCtx.clearRect(0, 0, doc.width, doc.height)
    previewCtx.drawImage(cachedBase, 0, 0)
  } else {
    if (!content) return null
    out = createCanvas(doc.width, doc.height)
    const baseCtx = ctx2d(out)
    baseCtx.drawImage(content, contentDX, contentDY)

    // smart filters (non-destructive chain)
    if (layer.kind === 'smart' && layer.smartFilters.length) {
      for (const sf of layer.smartFilters) {
        if (!sf.enabled) continue
        const img = getProcessingPixelData(out)
        imageOps.applyFilter(img, sf.type, sf.params)
        putProcessingPixelData(out, img)
      }
    }

    // dialog live-preview filter. Broad blurs use native Canvas2D preview
    // instead of synchronous full-resolution JS pixel math on every slider tick.
    if (doc.previewFilter && doc.previewFilter.layerId === layer.id) {
      if (!applyFastPreviewFilter(out, doc.previewFilter.type, doc.previewFilter.params)) {
        const img = getProcessingPixelData(out)
        imageOps.applyFilter(img, doc.previewFilter.type, doc.previewFilter.params)
        putProcessingPixelData(out, img)
      }
    }

    anyLayer._strokeBaseCache = cloneCanvas(out)
    anyLayer._strokeBaseCacheKey = baseCacheKey
    anyLayer._strokePreviewCanvas = out
  }
  const ctx = ctx2d(out)

  // active stroke buffer
  if (doc._stroke && doc._strokeLayerId === layer.id) {
    if (doc._strokeErase) {
      ctx.save()
      ctx.globalAlpha = doc._strokeOpacity
      ctx.globalCompositeOperation = 'destination-out'
      ctx.drawImage(doc._stroke, 0, 0)
      ctx.restore()
    } else {
      ctx.save()
      ctx.globalAlpha = doc._strokeOpacity
      try { ctx.globalCompositeOperation = BLEND_GCO[doc._strokeBlendMode] || 'source-over' } catch { /* noop */ }
      ctx.drawImage(doc._stroke, 0, 0)
      ctx.restore()
    }
  }

  // layer mask
  if (layer.maskEnabled && layer.mask) {
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(layer.mask, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
  }

  // vector mask — rasterized at composition time, so the underlying layer
  // remains fully editable. Compound components use Photoshop-style Add /
  // Subtract / Intersect / Exclude operations without flattening the paths.
  const vectorMask = layer.vectorMask
  if (vectorMask && vectorMask.enabled !== false) {
    const components = vectorMaskComponents(vectorMask)
    if (components.length) {
      const vm = createCanvas(doc.width, doc.height)
      const vc = ctx2d(vm)

      const drawComponent = (
        target: CanvasRenderingContext2D,
        component: { anchors: import('../types').PathAnchor[]; closed: boolean },
      ) => {
        const a = component.anchors
        if (a.length < 2) return
        target.beginPath()
        target.moveTo(a[0].x, a[0].y)
        for (let i = 1; i < a.length; i++) {
          const p0 = a[i - 1], p1 = a[i]
          target.bezierCurveTo(
            p0.x + p0.outX, p0.y + p0.outY,
            p1.x + p1.inX, p1.y + p1.inY,
            p1.x, p1.y,
          )
        }
        if (component.closed && a.length >= 2) {
          const p0 = a[a.length - 1], p1 = a[0]
          target.bezierCurveTo(
            p0.x + p0.outX, p0.y + p0.outY,
            p1.x + p1.inX, p1.y + p1.inY,
            p1.x, p1.y,
          )
          target.closePath()
        }
      }

      for (let i = 0; i < components.length; i++) {
        const component = components[i]
        if (component.anchors.length < 2) continue
        const op = i === 0 ? 'add' : component.op
        if (op === 'intersect') {
          const part = createCanvas(doc.width, doc.height)
          const pc = ctx2d(part)
          pc.fillStyle = '#fff'
          drawComponent(pc, component)
          pc.fill()
          vc.globalCompositeOperation = 'destination-in'
          vc.drawImage(part, 0, 0)
          vc.globalCompositeOperation = 'source-over'
        } else {
          vc.globalCompositeOperation =
            op === 'subtract' ? 'destination-out' :
            op === 'exclude' ? 'xor' :
            'source-over'
          vc.fillStyle = '#fff'
          drawComponent(vc, component)
          vc.fill()
          vc.globalCompositeOperation = 'source-over'
        }
      }

      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(vm, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
    }
  }

  // layer styles (fx) — computed from the POST-MASK silhouette (Photoshop
  // semantics); returns a new canvas (under-effects + content + over-effects)
  const fxv = layer.fx
  if (fxv && hasEnabledFX(fxv)) {
    const withFX = applyLayerFX(out, fxv)
    anyLayer._cache = withFX
    anyLayer._cacheKey = cacheKey
    return withFX
  }

  anyLayer._cache = out
  anyLayer._cacheKey = cacheKey
  return out
}

// ---------- full composite ----------

/** reusable full-size scratch canvas — compositeDocument used to allocate a
 *  fresh accumulator per call (heavy GC churn at multi-layer frame rates) */
let scratchAcc: HTMLCanvasElement | null = null
function getScratch(w: number, h: number): HTMLCanvasElement {
  const profile = currentCanvasWorkingProfile()
  const staleProfile = scratchAcc && (
    canvasProfile(scratchAcc).bitDepth !== profile.bitDepth ||
    canvasProfile(scratchAcc).colorSpace !== profile.colorSpace
  )
  if (!scratchAcc || scratchAcc.width !== w || scratchAcc.height !== h || staleProfile) {
    scratchAcc = createCanvas(w, h, profile)
  }
  return scratchAcc
}

/** composite the layers [start, end) of doc into acc/accCtx (the exact
 *  pipeline logic: clipping stacks, adjustment layers, blend-if). Shared by
 *  compositeDocument and the live-drag split builder. */
function renderLayerRange(
  doc: PsDocument, start: number, end: number, acc: HTMLCanvasElement, accCtx: CanvasRenderingContext2D,
  layersOverride?: readonly Layer[]
) {
  const layers = layersOverride ?? doc.layers
  let i = start
  // layer ids nested inside a group render within that group, never at top level
  const nestedChildIds = new Set(layers.flatMap(l => (l.kind === 'group' && l.children) ? l.children : []))
  while (i < end) {
    const base = layers[i]
    if (nestedChildIds.has(base.id)) { i++; continue }
    // --- group pass: composite children first, then apply the group's own
    //     opacity/blendMode/mask to the composited result as one unit. Groups
    //     do not absorb the `clipped` chain — membership is explicit via
    //     `children` — so advance one slot at a time. ---
    if (base.kind === 'group') {
      if (!base.visible) { i++; continue } // hiding a group hides its children
      const groupCanvas = compositeGroup(doc, base)
      if (groupCanvas) drawWithBlendIf(accCtx, groupCanvas, base, acc)
      i++
      continue
    }
    // gather clipping stack (non-group bases only — existing semantics kept)
    let j = i + 1
    const stack: Layer[] = []
    while (j < end && layers[j].clipped) { stack.push(layers[j]); j++ }

    if (!base.visible) { i = j; continue }

    if (base.kind === 'adjustment' && !base.clipped) {
      if (base.adjustment) applyAdjustmentLayerOver(acc, base)
      i = j
      continue
    }
    if (base.kind === 'adjustment') { i = j; continue }

    const basePrepared = prepareLayer(doc, base)
    if (!basePrepared) { i = j; continue }

    const stackCanvas = cloneCanvas(basePrepared)
    const stackCtx = ctx2d(stackCanvas)

    for (const cl of stack) {
      if (!cl.visible) continue
      if (cl.kind === 'adjustment') {
        if (cl.adjustment) applyAdjustmentLayerOver(stackCanvas, cl)
      } else {
        const c = prepareLayer(doc, cl)
        if (!c) continue
        // clip to accumulated stack alpha, then blend in
        const clipped = createCanvas(doc.width, doc.height)
        const cc = ctx2d(clipped)
        cc.drawImage(c, 0, 0)
        cc.globalCompositeOperation = 'destination-in'
        cc.drawImage(stackCanvas, 0, 0)
        stackCtx.save()
        stackCtx.globalAlpha = cl.opacity / 100
        try { stackCtx.globalCompositeOperation = BLEND_GCO[cl.blendMode] || 'source-over' } catch { /* noop */ }
        stackCtx.drawImage(clipped, 0, 0)
        stackCtx.restore()
      }
    }

    drawWithBlendIf(accCtx, stackCanvas, base, acc)
    i = j
  }
}

/** Composite a group's `children` (in stacking order, recursively) into a
 *  doc-sized canvas, then apply the group's mask to the whole result. Each
 *  child is drawn through drawWithBlendIf so its own opacity/blendMode/blendIf
 *  apply; a nested group recurses. Returns null when nothing visible was drawn.
 *  Groups never read back `acc` pixels except through drawWithBlendIf's blend-if
 *  against the group canvas so far. */
function compositeGroup(doc: PsDocument, group: Layer): HTMLCanvasElement | null {
  const ids = group.children ?? []
  if (!ids.length) return null
  const out = createCanvas(doc.width, doc.height)
  const octx = ctx2d(out)
  octx.clearRect(0, 0, doc.width, doc.height)
  let drew = false
  for (const id of ids) {
    const child = doc.layers.find(l => l.id === id)
    if (!child || !child.visible) continue
    if (child.kind === 'group') {
      const gc = compositeGroup(doc, child)
      if (!gc) continue
      drawWithBlendIf(octx, gc, child, out)
    } else {
      const prepared = prepareLayer(doc, child)
      if (!prepared) continue
      drawWithBlendIf(octx, prepared, child, out)
    }
    drew = true
  }
  if (!drew) return null
  // group mask affects the whole composited group as one unit
  if (group.maskEnabled && group.mask) {
    const masked = createCanvas(doc.width, doc.height)
    const mc = ctx2d(masked)
    mc.drawImage(out, 0, 0)
    mc.globalCompositeOperation = 'destination-in'
    mc.drawImage(group.mask, 0, 0)
    mc.globalCompositeOperation = 'source-over'
    return masked
  }
  return out
}

/** Build the cached split used for interactive layer dragging:
 *  below  = exact composite of everything beneath the layer (static),
 *  stack  = prepared pixels of the layer + its clipped children (static),
 *  above  = composite of everything above (static).
 *  While doc._liveDrag is set, compositeDocument renders this split in 3
 *  drawImage calls instead of the full pipeline — 60fps dragging. */
export function buildLiveDrag(doc: PsDocument, layerId: string): LiveLayerDrag | null {
  const layers = layersForActiveArtboard(doc.layers, doc.artboards ?? [], doc.activeArtboardId)
  const idx = layers.findIndex(l => l.id === layerId)
  if (idx < 0) return null
  const base = layers[idx]
  if (base.kind === 'adjustment') return null

  const below = createCanvas(doc.width, doc.height)
  renderLayerRange(doc, 0, idx, below, ctx2d(below), layers)

  let stack: HTMLCanvasElement
  let stackX = 0
  let stackY = 0
  let movingEnd: number
  let clipMask: HTMLCanvasElement | null = null
  if (base.clipped) {
    // dragging a clipped CHILD: its own pixels move; the clip-base's alpha
    // stays FIXED in doc space. The mask is applied at draw time in the
    // live path (translating content against a fixed mask — a statically
    // pre-clipped canvas would move its clip region WITH the drag and the
    // preview would not match the committed result: parts outside the
    // base were visible mid-drag and vanished on release).
    const p = prepareLayer(doc, base)
    if (!p) return null
    stack = p
    let bi = idx - 1
    while (bi >= 0 && layers[bi].clipped) bi--
    if (bi >= 0) {
      const bp = layers[bi]
      if (bp.kind !== 'adjustment') clipMask = prepareLayer(doc, bp)
    }
    movingEnd = idx + 1
  } else {
    // dragging a stack BASE: move the whole clipped group with it
    const basePrepared = prepareLayer(doc, base)
    if (!basePrepared) return null
    let j = idx + 1
    const children: Layer[] = []
    while (j < layers.length && layers[j].clipped) { children.push(layers[j]); j++ }
    movingEnd = j
    if (children.length) {
      const stackCanvas = cloneCanvas(basePrepared)
      const stackCtx = ctx2d(stackCanvas)
      for (const cl of children) {
        if (!cl.visible) continue
        if (cl.kind === 'adjustment') {
          if (cl.adjustment) applyAdjustmentLayerOver(stackCanvas, cl)
          continue
        }
        const c = prepareLayer(doc, cl)
        if (!c) continue
        const clipped = createCanvas(doc.width, doc.height)
        const cc = ctx2d(clipped)
        cc.drawImage(c, 0, 0)
        cc.globalCompositeOperation = 'destination-in'
        cc.drawImage(stackCanvas, 0, 0)
        stackCtx.save()
        stackCtx.globalAlpha = cl.opacity / 100
        try { stackCtx.globalCompositeOperation = BLEND_GCO[cl.blendMode] || 'source-over' } catch { /* noop */ }
        stackCtx.drawImage(clipped, 0, 0)
        stackCtx.restore()
      }
      stack = stackCanvas
    } else {
      // A plain raster layer may be larger than the document and may already
      // sit partly outside it. prepareLayer() is document-sized, so using it
      // here clips those hidden pixels out of the live-drag cache. Point at
      // the original raster canvas instead whenever no document-space
      // effects/masks need baking; its registration is carried separately.
      const canUseFullRaster =
        base.kind === 'raster' && !!base.canvas &&
        !(base.maskEnabled && base.mask) &&
        !hasEnabledFX(base.fx) &&
        !(doc.previewFilter && doc.previewFilter.layerId === base.id) &&
        !(doc._stroke && doc._strokeLayerId === base.id)
      if (canUseFullRaster) {
        stack = base.canvas!
        stackX = base.offsetX ?? 0
        stackY = base.offsetY ?? 0
      } else {
        stack = basePrepared
      }
    }
  }

  const above = createCanvas(doc.width, doc.height)
  renderLayerRange(doc, movingEnd, layers.length, above, ctx2d(above), layers)

  return {
    layerId, dx: 0, dy: 0,
    below, stack, stackX, stackY, above, clipMask,
    blendMode: base.blendMode, opacity: base.opacity,
  }
}

/**
 * Build a sampling composite for retouch/color tools.
 *
 * Photoshop exposes Current Layer, Current & Below, and All Layers sampling.
 * ignoreAdjustments mirrors the ignore-adjustment-layers sampling toggle.
 * Current-layer sampling is returned from prepareLayer so masks/styles are
 * represented the way the user sees that layer.
 */
export function getSamplingComposite(
  doc: PsDocument,
  layerId: string,
  mode: 'layer' | 'current-below' | 'all',
  ignoreAdjustments = false,
): HTMLCanvasElement | null {
  const layers = layersForActiveArtboard(doc.layers, doc.artboards ?? [], doc.activeArtboardId)
  const idx = layers.findIndex(l => l.id === layerId)
  if (idx < 0) return null

  if (mode === 'layer') {
    const layer = layers[idx]
    if (layer.kind === 'adjustment') return null
    const prepared = prepareLayer(doc, layer)
    return prepared ? cloneCanvas(prepared) : null
  }

  const out = createCanvas(doc.width, doc.height)
  const oc = ctx2d(out)
  const end = mode === 'current-below' ? idx + 1 : layers.length

  if (!ignoreAdjustments) {
    renderLayerRange(doc, 0, end, out, oc, layers)
    return out
  }

  // Same layer-order/clipping semantics as renderLayerRange, except adjustment
  // layers are omitted from the sampling result.
  let i = 0
  while (i < end) {
    const base = layers[i]
    let j = i + 1
    const stack: Layer[] = []
    while (j < end && layers[j].clipped) { stack.push(layers[j]); j++ }

    if (!base.visible || base.kind === 'adjustment') { i = j; continue }

    const basePrepared = prepareLayer(doc, base)
    if (!basePrepared) { i = j; continue }
    const stackCanvas = cloneCanvas(basePrepared)
    const stackCtx = ctx2d(stackCanvas)

    for (const cl of stack) {
      if (!cl.visible || cl.kind === 'adjustment') continue
      const prepared = prepareLayer(doc, cl)
      if (!prepared) continue
      const clipped = createCanvas(doc.width, doc.height)
      const cc = ctx2d(clipped)
      cc.drawImage(prepared, 0, 0)
      cc.globalCompositeOperation = 'destination-in'
      cc.drawImage(stackCanvas, 0, 0)
      stackCtx.save()
      stackCtx.globalAlpha = cl.opacity / 100
      try { stackCtx.globalCompositeOperation = BLEND_GCO[cl.blendMode] || 'source-over' } catch { /* noop */ }
      stackCtx.drawImage(clipped, 0, 0)
      stackCtx.restore()
    }

    drawWithBlendIf(oc, stackCanvas, base, out)
    i = j
  }
  return out
}

/**
 * Composite the document into a canvas.
 *
 * `opts.layers` renders only the given layers, in the given order. The PDF
 * export uses it to flatten one page of an imported PDF: the pages of an
 * import share the document space, so a page is composited on its own.
 * `opts.size` limits the size of the returned canvas; the composite is
 * cropped to it.
 */
export function compositeDocument(doc: PsDocument, target?: HTMLCanvasElement, opts?: { applyChannelTarget?: boolean; layers?: readonly Layer[]; size?: { width: number; height: number } }): HTMLCanvasElement {
  const width = Math.max(1, Math.round(opts?.size?.width ?? doc.width))
  const height = Math.max(1, Math.round(opts?.size?.height ?? doc.height))
  const out = target ?? createCanvas(width, height)
  if (out.width !== width || out.height !== height) { out.width = width; out.height = height }
  const applyTarget = opts?.applyChannelTarget ?? true

  // When an artboard is active, render the same effective layer set shown by
  // the Pages tree: shared/direct assignments plus the artboard's optional
  // inclusion list. A missing board falls back to shared layers only.
  const renderLayers = opts?.layers ?? layersForActiveArtboard(
    doc.layers, doc.artboards ?? [], doc.activeArtboardId,
  )

  // LIVE LAYER-DRAG fast path: 3 drawImages from the cached split instead of
  // the full (allocation-heavy) pipeline — checked BEFORE the GL path because
  // it is faster on both software and hardware GL. Blend-if and preview
  // adjustments are skipped during the drag (restored exactly on commit).
  const ld = doc._liveDrag
  if (ld && !opts?.layers && doc.channelView === 'rgb' && !doc.previewAdjustment) {
    const outCtx = ctx2d(out)
    outCtx.clearRect(0, 0, out.width, out.height)
    outCtx.drawImage(ld.below, 0, 0)
    outCtx.save()
    outCtx.globalAlpha = ld.opacity / 100
    try { outCtx.globalCompositeOperation = BLEND_GCO[ld.blendMode] || 'source-over' } catch { /* noop */ }
    // live free-transform (scale/rotate about a doc-space anchor):
    // p → a + R·S·(p − a). Applied identically in the main canvas blit and
    // the off-canvas drag ghost so the preview matches the commit exactly.
    const lt = ld.liveTransform
    if (lt) {
      outCtx.translate(lt.ax, lt.ay)
      outCtx.rotate(lt.rotation)
      outCtx.scale(lt.sx, lt.sy)
      if (lt.shearX || lt.shearY) outCtx.transform(1, lt.shearY ?? 0, lt.shearX ?? 0, 1, 0, 0)
      outCtx.translate(-lt.ax, -lt.ay)
    }
    if (ld.clipMask) {
      // clipped child: translate the content, THEN intersect with the fixed
      // doc-space clip mask — identical to the committed full-pipeline look
      const scratch = getScratch(doc.width, doc.height)
      const sctx = ctx2d(scratch)
      sctx.clearRect(0, 0, doc.width, doc.height)
      if (lt) {
        sctx.translate(lt.ax, lt.ay)
        sctx.rotate(lt.rotation)
        sctx.scale(lt.sx, lt.sy)
        if (lt.shearX || lt.shearY) sctx.transform(1, lt.shearY ?? 0, lt.shearX ?? 0, 1, 0, 0)
        sctx.translate(-lt.ax, -lt.ay)
      } else {
        sctx.translate(Math.round(ld.dx), Math.round(ld.dy))
      }
      sctx.drawImage(ld.stack, 0, 0)
      sctx.setTransform(1, 0, 0, 1, 0, 0)
      sctx.globalCompositeOperation = 'destination-in'
      sctx.drawImage(ld.clipMask, 0, 0)
      outCtx.drawImage(scratch, 0, 0)
    } else {
      outCtx.drawImage(
        ld.stack,
        Math.round((ld.stackX ?? 0) + ld.dx),
        Math.round((ld.stackY ?? 0) + ld.dy),
      )
    }
    outCtx.restore()
    outCtx.drawImage(ld.above, 0, 0)
    return out
  }

  // GPU fast path (WebGL2) — mirrors this exact pipeline; falls back to the
  // CPU path below for unsupported features (blend-if, unsupported adjustment
  // types, filter previews) or when GL is unavailable/disabled. The GPU path
  // always composites the whole document, so a layer subset, a cropped canvas
  // or an active artboard uses the CPU path to preserve the same filtering.
  const cropped = width !== doc.width || height !== doc.height
  if (!opts?.layers && !cropped && !doc.activeArtboardId && glCompositeDocument(doc, out)) return out

  const outCtx = ctx2d(out)
  outCtx.clearRect(0, 0, out.width, out.height)

  const acc = getScratch(doc.width, doc.height)
  const accCtx = ctx2d(acc)
  accCtx.clearRect(0, 0, doc.width, doc.height)

  renderLayerRange(doc, 0, renderLayers.length, acc, accCtx, renderLayers)

  // channel target (editing target) takes precedence for display; if composite,
  // fall back to channelView (solo view). Subsets render targeted components
  // in colour, others as grayscale.
  if (applyTarget) {
    const target = (doc.channelTarget ?? 'composite') as string
    if (target !== 'composite') {
      const comps = target.split('')
      const rOn = comps.includes('r'), gOn = comps.includes('g'), bOn = comps.includes('b')
      if (!(rOn && gOn && bOn)) {
        const img = getProcessingPixelData(acc)
        const d = img.data
        for (let k = 0; k < d.length; k += 4) {
          const v = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]
          d[k] = rOn ? d[k] : v
          d[k + 1] = gOn ? d[k + 1] : v
          d[k + 2] = bOn ? d[k + 2] : v
        }
        putProcessingPixelData(acc, img)
      }
    } else if (doc.channelView !== 'rgb') {
      const img = getProcessingPixelData(acc)
      const d = img.data
      const ch = doc.channelView === 'r' ? 0 : doc.channelView === 'g' ? 1 : 2
      for (let k = 0; k < d.length; k += 4) {
        const v = d[k + ch]
        d[k] = v; d[k + 1] = v; d[k + 2] = v
      }
      putProcessingPixelData(acc, img)
    }
  } else if (doc.channelView !== 'rgb') {
    // getFlatComposite still honours channelView for thumbnails/sampling
    const img = getProcessingPixelData(acc)
    const d = img.data
    const ch = doc.channelView === 'r' ? 0 : doc.channelView === 'g' ? 1 : 2
    for (let k = 0; k < d.length; k += 4) {
      const v = d[k + ch]
      d[k] = v; d[k + 1] = v; d[k + 2] = v
    }
    putProcessingPixelData(acc, img)
  }

  // dialog live-preview adjustment
  if (doc.previewAdjustment) {
    const img = getProcessingPixelData(acc)
    imageOps.applyAdjustment(img, doc.previewAdjustment.type, doc.previewAdjustment.params)
    putProcessingPixelData(acc, img)
  }

  outCtx.drawImage(acc, 0, 0)
  return out
}

/** flat composite cached for sampling/histogram/export */
export function getFlatComposite(doc: PsDocument): HTMLCanvasElement {
  const anyDoc = doc as any
  if (anyDoc._flatCacheKey === flatKey(doc) && anyDoc._flatCache) return anyDoc._flatCache
  const c = compositeDocument(doc, undefined, { applyChannelTarget: false })
  anyDoc._flatCache = c
  anyDoc._flatCacheKey = flatKey(doc)
  return c
}

function flatKey(doc: PsDocument): string {
  const activeArtboard = doc.activeArtboardId
    ? doc.artboards?.find(board => board.id === doc.activeArtboardId)
    : undefined
  const inclusion = activeArtboard?.visibleLayerIds
    ? JSON.stringify(activeArtboard.visibleLayerIds)
    : ''
  let k = `${doc._epoch}|${doc.activeArtboardId ?? ''}|${inclusion}|${doc.channelView}|${doc.channelTarget}|${doc.previewAdjustment ? JSON.stringify(doc.previewAdjustment) : ''}|${doc._strokeLayerId ?? ''}.${doc._strokeV ?? 0}|${doc.layers.map(l => `${l._v}.${l._mv}.${l.visible ? 1 : 0}.${l.opacity}.${l.blendMode}.${l.maskEnabled ? 1 : 0}${l.clipped ? 'c' : ''}`).join(',')}`
  return k
}

export function invalidateFlat(doc: PsDocument) {
  const anyDoc = doc as any
  anyDoc._flatCache = null
  anyDoc._flatCacheKey = null
}
