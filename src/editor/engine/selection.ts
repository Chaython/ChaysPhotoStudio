// Selection state management — masks, combine modes, marching-ants contours
import type { Rect, SelectionCombine, SelectionState, PsDocument } from '../types'
import { createCanvas, ctx2d, cloneCanvas, getImageData, putImageData, setMaskAlpha, uid, clamp, clampRectToSize, unionRect } from '../utils/canvas'
import { gaussianBlurChannel } from '../image-ops/core'
import { engine } from '../engine/engine'

/** Photoshop Paste Outside: complement the selection's feathered alpha.
 * Keep this a pure byte transformation so no original selection or History
 * mask is ever modified in place. */
export function invertMaskAlpha(alpha: Uint8ClampedArray): Uint8ClampedArray {
  const inverted = new Uint8ClampedArray(alpha.length)
  for (let i = 0; i < alpha.length; i++) inverted[i] = 255 - alpha[i]
  return inverted
}

export function maskCanvasFromAlpha(alpha: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
  const c = createCanvas(w, h)
  setMaskAlpha(c, alpha)
  return c
}

export function selectionFromMask(mask: HTMLCanvasElement, v = 1): SelectionState {
  const sel: SelectionState = { mask, bounds: computeBounds(mask), _v: v, _pathsV: -1, _paths: null }
  return sel
}

export function computeBounds(mask: HTMLCanvasElement): Rect {
  const { width: w, height: h } = mask
  const mc = ctx2d(mask)
  let minX = w, minY = h, maxX = -1, maxY = -1

  // Scan in strips to cap peak ImageData allocation on very large documents.
  const rowsPerStrip = Math.max(1, Math.min(256, Math.floor(4_000_000 / Math.max(1, w))))
  for (let y0 = 0; y0 < h; y0 += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, h - y0)
    const d = mc.getImageData(0, y0, w, rows).data
    for (let y = 0; y < rows; y++) {
      const gy = y0 + y
      const row = y * w
      for (let x = 0; x < w; x++) {
        if (d[(row + x) * 4 + 3] <= 0) continue
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (gy < minY) minY = gy
        if (gy > maxY) maxY = gy
      }
    }
  }
  if (maxX < 0) return { x: 0, y: 0, w: 0, h: 0 }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

export function combineSelection(
  existing: SelectionState | null, mask: HTMLCanvasElement, mode: SelectionCombine
): SelectionState | null {
  const w = mask.width, h = mask.height
  if (!existing || mode === 'new') {
    if (mode === 'new') return selectionFromMask(cloneCanvas(mask))
    return selectionFromMask(mask)
  }
  if (existing.mask.width !== w || existing.mask.height !== h) return selectionFromMask(cloneCanvas(mask))

  const incomingBounds = computeBounds(mask)
  if (incomingBounds.w <= 0 || incomingBounds.h <= 0) {
    return mode === 'intersect' ? null : existing
  }

  const region = clampRectToSize(
    unionRect(existing.bounds, incomingBounds),
    w,
    h,
  )
  if (region.w <= 0 || region.h <= 0) return null

  const aData = ctx2d(existing.mask).getImageData(region.x, region.y, region.w, region.h).data
  const bData = ctx2d(mask).getImageData(region.x, region.y, region.w, region.h).data
  const combined = new Uint8ClampedArray(region.w * region.h)

  for (let i = 0, j = 3; i < combined.length; i++, j += 4) {
    const a = aData[j]
    const b = bData[j]
    combined[i] = mode === 'add'
      ? Math.max(a, b)
      : mode === 'subtract'
        ? Math.max(0, a - b)
        : Math.min(a, b)
  }

  return selectionFromLocalAlpha(combined, region, w, h, Math.max(existing._v + 1, 1))
}

/** Build a document-space selection from a local alpha buffer without ever
 * allocating document-sized ImageData/Float32 work buffers. */
function selectionFromLocalAlpha(
  alpha: Uint8ClampedArray,
  region: Rect,
  docW: number,
  docH: number,
  v: number,
): SelectionState | null {
  let minX = region.w, minY = region.h, maxX = -1, maxY = -1
  const local = new ImageData(region.w, region.h)
  for (let y = 0; y < region.h; y++) {
    for (let x = 0; x < region.w; x++) {
      const i = y * region.w + x
      const a = alpha[i]
      if (!a) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      const j = i * 4
      local.data[j] = 255
      local.data[j + 1] = 255
      local.data[j + 2] = 255
      local.data[j + 3] = a
    }
  }
  if (maxX < minX || maxY < minY) return null

  const mask = createCanvas(docW, docH)
  ctx2d(mask).putImageData(local, region.x, region.y)
  return {
    mask,
    bounds: {
      x: region.x + minX,
      y: region.y + minY,
      w: maxX - minX + 1,
      h: maxY - minY + 1,
    },
    _v: v,
    _pathsV: -1,
    _paths: null,
  }
}

function localSelectionAlpha(sel: SelectionState, region: Rect): Uint8ClampedArray {
  const d = ctx2d(sel.mask).getImageData(region.x, region.y, region.w, region.h).data
  const out = new Uint8ClampedArray(region.w * region.h)
  for (let i = 0, j = 3; i < out.length; i++, j += 4) out[i] = d[j]
  return out
}

function morphLocal(
  arr: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number,
  useMax: boolean,
): Uint8ClampedArray {
  const tmp = new Uint8ClampedArray(arr.length)
  const out = new Uint8ClampedArray(arr.length)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = useMax ? 0 : 255
      for (let dx = -radius; dx <= radius; dx++) {
        const xx = Math.min(w - 1, Math.max(0, x + dx))
        v = useMax ? Math.max(v, arr[y * w + xx]) : Math.min(v, arr[y * w + xx])
      }
      tmp[y * w + x] = v
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = useMax ? 0 : 255
      for (let dy = -radius; dy <= radius; dy++) {
        const yy = Math.min(h - 1, Math.max(0, y + dy))
        v = useMax ? Math.max(v, tmp[yy * w + x]) : Math.min(v, tmp[yy * w + x])
      }
      out[y * w + x] = v
    }
  }
  return out
}

/** Border-continuation options for `modifySelection`.
 *
 * `borderContinuation` implements GIMP's "Selected area continue outside image"
 * feather policy: when the selection touches the canvas border the feather is
 * allowed to extend beyond the edge instead of being replicate-clamped flat.
 * Default: false — current clamp behavior, bitwise unchanged.
 */
export interface ModifySelectionOptions {
  /** When true and the selection touches the canvas border, the feather blur is
   *  computed on a reflect-padded buffer that extends past the canvas edge
   *  (edge content mirrored outward), so border-touching selections feather
   *  outward rather than clamping flat. Feather only; ignored by grow/contract/
   *  border/smooth. Default false. */
  borderContinuation?: boolean
}

/** modify selection: grow/contract/feather/border/smooth/invert
 *
 * All neighborhood-based operations work only on a padded selection rectangle.
 * The mask canvas remains document-space for compatibility, but expensive
 * Float32/temporary arrays scale with the selected area rather than the photo.
 *
 * Radius-to-sigma contract (documented for parity audits): feather and smooth
 * use sigma = px (1:1, feather floored at 0.5); grow/contract/border use
 * sigma = radius/2. Kernel support is ceil(sigma*4)+2. By default the working
 * region is clamped to the canvas and the blur edge-replicates, so a selection
 * touching the border does NOT continue outside the image; pass
 * { borderContinuation: true } for the feather op to opt into GIMP's "Selected
 * area continue outside image" behavior: the blur then samples mirrored edge
 * content beyond the canvas edge, so the feather continues outward instead of
 * being clamped flat. With the option off, or when the selection does not reach
 * the canvas border, results are bitwise identical to the historical behavior.
 */
export function modifySelection(sel: SelectionState, op: 'grow' | 'contract' | 'feather' | 'border' | 'smooth' | 'invert', px: number, opts?: ModifySelectionOptions): SelectionState | null {
  const w = sel.mask.width, h = sel.mask.height

  // Invert genuinely affects the entire document and therefore cannot be
  // region-limited without changing semantics.
  if (op === 'invert') {
    const d = ctx2d(sel.mask).getImageData(0, 0, w, h)
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255 - d.data[i]
    const out = createCanvas(w, h)
    putImageData(out, d)
    return selectionFromMask(out, sel._v + 1)
  }

  if (sel.bounds.w <= 0 || sel.bounds.h <= 0) return null
  const amount = Math.max(0, Number(px) || 0)
  const radius = Math.max(1, Math.round(amount))
  const sigma = op === 'smooth' ? Math.max(1, amount)
    : op === 'feather' ? Math.max(.5, amount)
    : Math.max(.5, radius / 2)
  const support = op === 'grow' || op === 'contract' || op === 'border'
    ? radius + Math.ceil(sigma * 4) + 2
    : Math.ceil(sigma * 4) + 2

  const ideal = {
    x: sel.bounds.x - support,
    y: sel.bounds.y - support,
    w: sel.bounds.w + support * 2,
    h: sel.bounds.h + support * 2,
  }
  const region = clampRectToSize({
    ...ideal,
  }, w, h)
  if (region.w <= 0 || region.h <= 0) return null

  const alpha = localSelectionAlpha(sel, region)
  let result: Uint8ClampedArray

  if (op === 'feather' || op === 'smooth') {
    const f = new Float32Array(alpha.length)
    for (let i = 0; i < alpha.length; i++) f[i] = alpha[i]
    const padL = region.x - ideal.x
    const padT = region.y - ideal.y
    const padR = (ideal.x + ideal.w) - (region.x + region.w)
    const padB = (ideal.y + ideal.h) - (region.y + region.h)
    const continued = op === 'feather' && opts?.borderContinuation === true && (padL || padT || padR || padB)
    const b = continued
      ? blurContinued(f, region.w, region.h, sigma, padL, padT, padR, padB)
      : gaussianBlurChannel(f, region.w, region.h, sigma)
    result = new Uint8ClampedArray(alpha.length)
    if (op === 'feather') {
      for (let i = 0; i < result.length; i++) result[i] = b[i]
    } else {
      for (let i = 0; i < result.length; i++) result[i] = clampLocal((b[i] - 96) * 255 / 63, 0, 255)
    }
  } else {
    const bin = new Uint8ClampedArray(alpha.length)
    for (let i = 0; i < alpha.length; i++) bin[i] = alpha[i] >= 128 ? 255 : 0
    const contracted = morphLocal(bin, region.w, region.h, radius, false)

    if (op === 'border') {
      result = new Uint8ClampedArray(alpha.length)
      for (let i = 0; i < result.length; i++) result[i] = Math.max(0, alpha[i] - contracted[i])
    } else {
      const shifted = op === 'grow'
        ? morphLocal(bin, region.w, region.h, radius, true)
        : contracted
      const f = new Float32Array(shifted.length)
      for (let i = 0; i < shifted.length; i++) f[i] = shifted[i]
      const soft = gaussianBlurChannel(f, region.w, region.h, sigma)
      result = new Uint8ClampedArray(alpha.length)
      for (let i = 0; i < result.length; i++) result[i] = clampLocal((soft[i] - 100) * 255 / 55, 0, 255)
    }
  }

  return selectionFromLocalAlpha(result, region, w, h, sel._v + 1)
}

/** Gaussian blur of `buf` (w x h) with reflected ("continue outside image")
 * edge sampling on the sides where `pad*` exceed zero: the buffer is extended
 * by padL/padT/padR/padB, the padding is filled by whole-sample symmetric
 * mirroring of the edge content, then the canvas-aligned body is returned.
 * With zero padding this is bitwise identical to `gaussianBlurChannel`, but
 * the padded path is only taken when `borderContinuation` is set. */
function blurContinued(
  buf: Float32Array,
  w: number,
  h: number,
  sigma: number,
  padL: number,
  padT: number,
  padR: number,
  padB: number,
): Float32Array {
  const ew = w + padL + padR
  const eh = h + padT + padB
  const ext = new Float32Array(ew * eh)
  for (let y = 0; y < h; y++) {
    ext.set(buf.subarray(y * w, (y + 1) * w), (padT + y) * ew + padL)
  }
  // Horizontal padding, body rows only.
  for (let y = 0; y < h; y++) {
    const row = (padT + y) * ew
    for (let k = 0; k < padL; k++) {
      ext[row + padL - 1 - k] = ext[row + clamp(padL + 1 + k, padL, padL + w - 1)]
    }
    for (let k = 0; k < padR; k++) {
      ext[row + padL + w + k] = ext[row + clamp(padL + w - 2 - k, padL, padL + w - 1)]
    }
  }
  // Vertical padding across the full (already padded) width.
  for (let k = 0; k < padT; k++) {
    const row = padT - 1 - k
    const srcRow = clamp(padT + 1 + k, padT, padT + h - 1)
    for (let x = 0; x < ew; x++) ext[row * ew + x] = ext[srcRow * ew + x]
  }
  for (let k = 0; k < padB; k++) {
    const row = padT + h + k
    const srcRow = clamp(padT + h - 2 - k, padT, padT + h - 1)
    for (let x = 0; x < ew; x++) ext[row * ew + x] = ext[srcRow * ew + x]
  }
  const blurred = gaussianBlurChannel(ext, ew, eh, sigma)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    out.set(blurred.subarray((padT + y) * ew + padL, (padT + y) * ew + padL + w), y * w)
  }
  return out
}

/** Color-aware Selection Grow (Photoshop-style).
 *  Expands the selection to include adjacent pixels whose color is similar
 *  to the boundary pixels of the current selection. Uses a flood-fill-like
 *  approach with color tolerance. */
export function modifySelectionColorAware(
  sel: SelectionState,
  tolerance: number,
  px: number,
): SelectionState | null {
  const w = sel.mask.width, h = sel.mask.height
  if (sel.bounds.w <= 0 || sel.bounds.h <= 0) return null
  const radius = Math.max(1, Math.round(Math.max(0, Number(px) || 0)))
  const tol = Math.max(0, Math.min(255, Number(tolerance) || 32))

  // Get the active document
  const doc = engine.activeDoc
  if (!doc) return null

  // Get a composite of the visible layers for color sampling
  const composite = createCanvas(doc.width, doc.height)
  const compositeCtx = ctx2d(composite)
  const layers = doc.layers.filter(l => l.visible && l.kind !== 'adjustment')
  for (const layer of layers) {
    const c = engine.layerCanvas(layer.id)
    if (c) {
      const ox = layer.offsetX ?? 0, oy = layer.offsetY ?? 0
      compositeCtx.drawImage(c, ox, oy)
    }
  }
  const compData = compositeCtx.getImageData(0, 0, w, h).data

  // Get selection alpha
  const selData = ctx2d(sel.mask).getImageData(0, 0, w, h).data

  // Find boundary pixels of the current selection
  const boundaryColors: { r: number; g: number; b: number; a: number }[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4
      const a = selData[idx + 3]
      if (a >= 128) {
        // Check if this is a boundary pixel (has neighbor with alpha < 128)
        let isBoundary = false
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue
            const nx = x + dx, ny = y + dy
            if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
              const nIdx = (ny * w + nx) * 4
              if (selData[nIdx + 3] < 128) { isBoundary = true; break }
            }
          }
          if (isBoundary) break
        }
        if (isBoundary) {
          boundaryColors.push({
            r: compData[idx],
            g: compData[idx + 1],
            b: compData[idx + 2],
            a: compData[idx + 3],
          })
        }
      }
    }
  }

  if (boundaryColors.length === 0) return null

  // Compute average boundary color
  let avgR = 0, avgG = 0, avgB = 0
  for (const c of boundaryColors) {
    avgR += c.r; avgG += c.g; avgB += c.b
  }
  avgR /= boundaryColors.length
  avgG /= boundaryColors.length
  avgB /= boundaryColors.length

  // Flood fill from the current selection, expanding to similar colors
  const newAlpha = new Uint8ClampedArray(selData)
  const queue: [number, number][] = []
  const inQueue = new Uint8Array(w * h)

  // Initialize queue with all selected pixels
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4
      if (selData[idx + 3] >= 128) {
        queue.push([x, y])
        inQueue[y * w + x] = 1
      }
    }
  }

  const maxIterations = radius * w * h // Safety limit
  let iterations = 0

  while (queue.length > 0 && iterations < maxIterations) {
    const [x, y] = queue.shift()!
    inQueue[y * w + x] = 0
    const idx = (y * w + x) * 4

    // Check 4-connected neighbors
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const nIdx = (ny * w + nx) * 4
      if (newAlpha[nIdx + 3] >= 128) continue // Already selected

      // Check color similarity to average boundary color
      const dr = compData[nIdx] - avgR
      const dg = compData[nIdx + 1] - avgG
      const db = compData[nIdx + 2] - avgB
      const dist = Math.sqrt(dr * dr + dg * dg + db * db)

      if (dist <= tol) {
        newAlpha[nIdx + 3] = 255
        if (!inQueue[ny * w + nx]) {
          queue.push([nx, ny])
          inQueue[ny * w + nx] = 1
        }
      }
    }
    iterations++
  }

  if (iterations >= maxIterations) {
    console.warn('[selection] color-aware grow hit iteration limit')
  }

  const outMask = createCanvas(w, h)
  putImageData(outMask, new ImageData(newAlpha, w, h))
  return selectionFromMask(outMask, sel._v + 1)
}

function clampLocal(v: number, lo: number, hi: number) { return v < lo ? lo : v > hi ? hi : v }

/** Trace marching-ants contours (Moore-neighbor boundary following).
 *
 * The old renderer emitted one Path2D line segment per boundary pixel. Large
 * ellipses, polygon selections and especially wand masks could therefore create
 * tens or hundreds of thousands of segments and stroke them twice every ants
 * frame. We now keep only direction changes, then apply a hard display-only
 * segment budget. The selection mask itself remains pixel-perfect.
 */
const MAX_ANTS_SEGMENTS = 4096
const MAX_CONTOUR_SEGMENTS = 1536

interface ContourPoint { x: number; y: number }

function pathFromContour(points: ContourPoint[], remainingBudget: number): { path: Path2D; segments: number } | null {
  if (points.length < 3 || remainingBudget < 3) return null
  const cap = Math.max(3, Math.min(MAX_CONTOUR_SEGMENTS, remainingBudget))
  const stride = Math.max(1, Math.ceil(points.length / cap))
  const path = new Path2D()
  path.moveTo(points[0].x + 0.5, points[0].y + 0.5)
  let segments = 0
  for (let i = stride; i < points.length && segments < cap; i += stride) {
    path.lineTo(points[i].x + 0.5, points[i].y + 0.5)
    segments++
  }
  path.closePath()
  return { path, segments: segments + 1 }
}

export function selectionContours(sel: SelectionState): Path2D[] {
  if (sel._paths && sel._pathsV === sel._v) return sel._paths
  const { width: w, height: h } = sel.mask
  const d = getImageData(sel.mask).data
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] >= 128
  const paths: Path2D[] = []
  const bx0 = Math.max(0, Math.floor(sel.bounds.x))
  const by0 = Math.max(0, Math.floor(sel.bounds.y))
  const bx1 = Math.min(w - 1, Math.ceil(sel.bounds.x + sel.bounds.w))
  const by1 = Math.min(h - 1, Math.ceil(sel.bounds.y + sel.bounds.h))
  const bw = Math.max(1, bx1 - bx0 + 1)
  const bh = Math.max(1, by1 - by0 + 1)
  const visited = new Uint8Array(bw * bh)
  const visitIndex = (x: number, y: number) => (y - by0) * bw + (x - bx0)
  const dirs = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]]
  let usedSegments = 0

  outer:
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      if (usedSegments >= MAX_ANTS_SEGMENTS) break outer
      if (!at(x, y) || visited[visitIndex(x, y)]) continue

      let isBoundary = false
      for (const [dx, dy] of dirs) {
        if (!at(x + dx, y + dy)) { isBoundary = true; break }
      }
      if (!isBoundary) {
        visited[visitIndex(x, y)] = 1
        continue
      }

      const points: ContourPoint[] = [{ x, y }]
      let cx = x, cy = y
      let dir = 0
      let lastDir = -1
      let guard = 0
      const maxGuard = Math.max((w + h) * 8, 4096)
      visited[visitIndex(cx, cy)] = 1

      do {
        let found = false
        for (let k = 0; k < 8; k++) {
          const nd = (dir + 6 + k) % 8
          const nx = cx + dirs[nd][0]
          const ny = cy + dirs[nd][1]
          if (!at(nx, ny)) continue

          // Preserve the endpoint of each straight run instead of every pixel.
          if (lastDir !== -1 && nd !== lastDir) points.push({ x: cx, y: cy })
          lastDir = nd
          cx = nx
          cy = ny
          dir = nd
          found = true
          visited[visitIndex(cx, cy)] = 1
          break
        }
        if (!found) break
        guard++
        if (guard > maxGuard) break
      } while (!(cx === x && cy === y))

      if (points.length > 2) {
        if (points[points.length - 1].x !== cx || points[points.length - 1].y !== cy) {
          points.push({ x: cx, y: cy })
        }
        const built = pathFromContour(points, MAX_ANTS_SEGMENTS - usedSegments)
        if (built) {
          paths.push(built.path)
          usedSegments += built.segments
        }
      }
    }
  }

  sel._paths = paths
  sel._pathsV = sel._v
  return paths
}

/** draw ants into an overlay ctx (screen space transform applied outside) */
export function drawAnts(ctx: CanvasRenderingContext2D, sel: SelectionState, zoom: number, offset: number) {
  const paths = selectionContours(sel)
  if (!paths.length) return
  ctx.save()
  ctx.lineWidth = Math.max(1, 1 / Math.max(zoom, 0.02))
  ctx.strokeStyle = '#000000'
  ctx.setLineDash([4 / Math.max(zoom, 0.02), 4 / Math.max(zoom, 0.02)])
  ctx.lineDashOffset = -offset / Math.max(zoom, 0.02)
  for (const p of paths) ctx.stroke(p)
  ctx.strokeStyle = '#ffffff'
  ctx.lineDashOffset = (-offset / Math.max(zoom, 0.02)) + 4 / Math.max(zoom, 0.02)
  for (const p of paths) ctx.stroke(p)
  ctx.restore()
}

// ---------- saved channels ----------
export function saveSelectionAsChannel(doc: PsDocument, name: string): SavedChannelRef {
  const chan: SavedChannelRef = {
    id: uid(), name, mask: doc.selection ? cloneCanvas(doc.selection.mask) : createCanvas(doc.width, doc.height),
    _v: 1,
  }
  return chan
}
export interface SavedChannelRef { id: string; name: string; mask: HTMLCanvasElement; _v: number }

/** build a channel/luminosity mask canvas from a flat composite */
export function channelMaskFromComposite(composite: HTMLCanvasElement, channel: 'r' | 'g' | 'b' | 'luminosity' | 'rgb'): HTMLCanvasElement {
  const w = composite.width, h = composite.height
  const src = ctx2d(composite).getImageData(0, 0, w, h)
  const out = new ImageData(w, h)
  const d = src.data, o = out.data
  for (let i = 0; i < d.length; i += 4) {
    let v: number
    if (channel === 'r') v = d[i]
    else if (channel === 'g') v = d[i + 1]
    else if (channel === 'b') v = d[i + 2]
    else v = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) // luminosity
    o[i] = 255; o[i + 1] = 255; o[i + 2] = 255; o[i + 3] = d[i + 3] > 0 ? v : 0
  }
  const c = createCanvas(w, h)
  putImageData(c, out)
  return c
}

/** draw a mask canvas as visible grayscale into a display canvas */
export function drawMaskPreview(mask: HTMLCanvasElement, target: HTMLCanvasElement, w: number, h: number) {
  const ctx = ctx2d(target)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, w, h)
  ctx.save()
  ctx.drawImage(mask, 0, 0, w, h)
  ctx.globalCompositeOperation = 'source-atop'
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.restore()
}
