import type { PathAnchor } from '../types'

export interface RasterTraceImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface RasterTraceOptions {
  /** 0 or "auto" selects a threshold with Otsu's between-class variance. */
  threshold?: number | 'auto'
  /** Dark pixels are foreground by default (ink on paper). */
  darkForeground?: boolean
  /** Pixels below this alpha are always treated as background. */
  alphaThreshold?: number
  /** Discard contours with a smaller absolute pixel area. */
  minArea?: number
  /** Douglas-Peucker tolerance in document pixels. */
  simplify?: number
  /** Limit the number of largest contours returned. */
  maxPaths?: number
  /** 0 keeps hard corners; 1 applies a full Catmull-Rom handle fit. */
  smoothness?: number
  /** Protect the UI from accidental multi-gigapixel allocations. */
  maxPixels?: number
  /** Bound worst-case edge-map memory for noisy/checkerboard inputs. */
  maxEdges?: number
}

export interface RasterTracePath {
  anchors: PathAnchor[]
  area: number
  isHole: boolean
}

export interface RasterTraceResult {
  threshold: number
  paths: RasterTracePath[]
}

interface BoundaryEdge {
  from: number
  to: number
  direction: number
  used: boolean
}

const vertexKey = (x: number, y: number, stride: number) => y * stride + x
const pointFromKey = (key: number, stride: number) => ({ x: key % stride, y: Math.floor(key / stride) })

function luminance(data: Uint8ClampedArray, pixel: number): number {
  const i = pixel * 4
  return data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722
}

function otsuThreshold(histogram: Uint32Array, count: number): number {
  if (!count) return 127
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * histogram[i]
  let backgroundWeight = 0
  let backgroundSum = 0
  let bestVariance = -1
  let best = 127
  for (let threshold = 0; threshold < 255; threshold++) {
    backgroundWeight += histogram[threshold]
    if (!backgroundWeight) continue
    const foregroundWeight = count - backgroundWeight
    if (!foregroundWeight) break
    backgroundSum += threshold * histogram[threshold]
    const meanBackground = backgroundSum / backgroundWeight
    const meanForeground = (sum - backgroundSum) / foregroundWeight
    const delta = meanBackground - meanForeground
    const variance = backgroundWeight * foregroundWeight * delta * delta
    if (variance > bestVariance) {
      bestVariance = variance
      best = threshold
    }
  }
  return best
}

function makeForegroundMask(image: RasterTraceImage, options: RasterTraceOptions) {
  const { width, height, data } = image
  const alphaThreshold = Math.max(0, Math.min(255, Math.round(options.alphaThreshold ?? 8)))
  const histogram = new Uint32Array(256)
  let samples = 0
  for (let p = 0; p < width * height; p++) {
    const i = p * 4
    if (data[i + 3] < alphaThreshold) continue
    histogram[Math.max(0, Math.min(255, Math.round(luminance(data, p))))]++
    samples++
  }

  const requested = options.threshold ?? 'auto'
  const threshold = requested === 'auto' || requested === 0
    ? otsuThreshold(histogram, samples)
    : Math.max(0, Math.min(255, Math.round(requested)))
  const darkForeground = options.darkForeground !== false
  const mask = new Uint8Array(width * height)
  for (let p = 0; p < mask.length; p++) {
    const i = p * 4
    if (data[i + 3] < alphaThreshold) continue
    const value = luminance(data, p)
    // Otsu's threshold is the last value of the lower class, so the upper
    // class starts at the next integer. Using >= would also select the lower
    // class whenever the threshold is 0 (a pure black background).
    mask[p] = (darkForeground ? value <= threshold : value > threshold) ? 1 : 0
  }
  return { mask, threshold }
}

/** Emit clockwise boundary edges with foreground consistently on the right. */
function boundaryEdges(mask: Uint8Array, width: number, height: number, maxEdges: number): BoundaryEdge[] {
  const stride = width + 1
  const edges: BoundaryEdge[] = []
  const add = (x1: number, y1: number, x2: number, y2: number, direction: number) => {
    if (edges.length >= maxEdges) {
      throw new Error(`Vector trace exceeded the ${maxEdges.toLocaleString()}-segment complexity limit. Increase minimum area, simplify the source, or crop the image.`)
    }
    edges.push({
      from: vertexKey(x1, y1, stride),
      to: vertexKey(x2, y2, stride),
      direction,
      used: false,
    })
  }
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue
      if (y === 0 || !mask[row - width + x]) add(x, y, x + 1, y, 0)
      if (x === width - 1 || !mask[row + x + 1]) add(x + 1, y, x + 1, y + 1, 1)
      if (y === height - 1 || !mask[row + width + x]) add(x + 1, y + 1, x, y + 1, 2)
      if (x === 0 || !mask[row + x - 1]) add(x, y + 1, x, y, 3)
    }
  }
  return edges
}

function chainContours(edges: BoundaryEdge[], width: number): Array<{ x: number; y: number }[]> {
  const stride = width + 1
  const outgoing = new Map<number, number[]>()
  for (let i = 0; i < edges.length; i++) {
    const list = outgoing.get(edges[i].from)
    if (list) list.push(i)
    else outgoing.set(edges[i].from, [i])
  }

  const contours: Array<{ x: number; y: number }[]> = []
  // Prefer a right turn, then straight, left, reverse. This keeps diagonally
  // touching foreground islands as separate contours instead of joining them.
  const turnRank = (delta: number) => delta === 1 ? 0 : delta === 0 ? 1 : delta === 3 ? 2 : 3
  for (let startIndex = 0; startIndex < edges.length; startIndex++) {
    const first = edges[startIndex]
    if (first.used) continue
    const points: { x: number; y: number }[] = [pointFromKey(first.from, stride)]
    let current = startIndex
    let closed = false
    for (let guard = 0; guard <= edges.length; guard++) {
      const edge = edges[current]
      if (edge.used) break
      edge.used = true
      points.push(pointFromKey(edge.to, stride))
      if (edge.to === first.from) { closed = true; break }
      const candidates = (outgoing.get(edge.to) ?? []).filter(i => !edges[i].used)
      if (!candidates.length) break
      candidates.sort((a, b) => {
        const da = (edges[a].direction - edge.direction + 4) % 4
        const db = (edges[b].direction - edge.direction + 4) % 4
        return turnRank(da) - turnRank(db)
      })
      current = candidates[0]
    }
    if (closed && points.length >= 5) {
      points.pop() // remove the repeated start vertex
      contours.push(points)
    }
  }
  return contours
}

function pointLineDistance(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x, dy = b.y - a.y
  if (dx === 0 && dy === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

function simplifyOpen(points: { x: number; y: number }[], tolerance: number): { x: number; y: number }[] {
  if (points.length <= 2 || tolerance <= 0) return points.slice()
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: Array<[number, number]> = [[0, points.length - 1]]
  const toleranceSq = tolerance * tolerance
  while (stack.length) {
    const [first, last] = stack.pop()!
    let maxDistance = tolerance
    let maxIndex = -1
    for (let i = first + 1; i < last; i++) {
      const distance = pointLineDistance(points[i], points[first], points[last])
      if (distance > maxDistance) { maxDistance = distance; maxIndex = i }
    }
    if (maxIndex >= 0 && maxDistance * maxDistance >= toleranceSq) {
      keep[maxIndex] = 1
      stack.push([first, maxIndex], [maxIndex, last])
    }
  }
  return points.filter((_, i) => keep[i] === 1)
}

function simplifyClosed(points: { x: number; y: number }[], tolerance: number) {
  if (points.length <= 4 || tolerance <= 0) return points.slice()
  let farthest = 1, farthestDistance = 0
  for (let i = 1; i < points.length; i++) {
    const d = (points[i].x - points[0].x) ** 2 + (points[i].y - points[0].y) ** 2
    if (d > farthestDistance) { farthestDistance = d; farthest = i }
  }
  const firstArc = points.slice(0, farthest + 1)
  const secondArc = [...points.slice(farthest), points[0]]
  const a = simplifyOpen(firstArc, tolerance)
  const b = simplifyOpen(secondArc, tolerance)
  return [...a.slice(0, -1), ...b.slice(0, -1)]
}

function signedArea(points: { x: number; y: number }[]): number {
  let area = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    area += a.x * b.y - b.x * a.y
  }
  return area / 2
}

function toAnchors(points: { x: number; y: number }[], smoothness: number): PathAnchor[] {
  const tension = Math.max(0, Math.min(1, smoothness)) / 6
  return points.map((point, i) => {
    const previous = points[(i - 1 + points.length) % points.length]
    const next = points[(i + 1) % points.length]
    const dx = (next.x - previous.x) * tension
    const dy = (next.y - previous.y) * tension
    return {
      x: point.x, y: point.y,
      inX: -dx, inY: -dy,
      outX: dx, outY: dy,
      pair: true,
    }
  })
}

/**
 * Convert a raster image into editable closed Bézier paths.
 *
 * This is a deterministic, local bitmap silhouette tracer (not semantic AI).
 * It extracts both outer contours and holes, retains them as separate paths,
 * and never changes the source image/document.
 */
export function traceRasterToPaths(
  image: RasterTraceImage,
  options: RasterTraceOptions = {},
): RasterTraceResult {
  const { width, height, data } = image
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('Vector trace requires a non-empty image')
  }
  if (data.length !== width * height * 4) throw new Error('Vector trace image data length does not match its dimensions')
  const maxPixels = Math.max(1, Math.floor(options.maxPixels ?? 8_000_000))
  if (width * height > maxPixels) {
    throw new Error(`Vector trace is limited to ${maxPixels.toLocaleString()} pixels per run; resize or crop the source first`)
  }

  const { mask, threshold } = makeForegroundMask(image, options)
  const maxEdges = Math.max(4, Math.floor(options.maxEdges ?? 500_000))
  const edges = boundaryEdges(mask, width, height, maxEdges)
  if (!edges.length) return { threshold, paths: [] }

  const minArea = Math.max(0, options.minArea ?? 8)
  const simplify = Math.max(0, options.simplify ?? 1.25)
  const smoothness = Math.max(0, Math.min(1, options.smoothness ?? .35))
  const maxPaths = Math.max(1, Math.floor(options.maxPaths ?? 5000))
  const paths = chainContours(edges, width)
    .map(points => {
      const area = signedArea(points)
      return { points: simplifyClosed(points, simplify), area }
    })
    .filter(path => path.points.length >= 3 && Math.abs(path.area) >= minArea)
    .sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
    .slice(0, maxPaths)
    .map(path => ({
      anchors: toAnchors(path.points, smoothness),
      area: path.area,
      isHole: path.area < 0,
    }))

  return { threshold, paths }
}
