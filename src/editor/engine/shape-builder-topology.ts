import type { PathAnchor } from '../types'

export interface ShapeBuilderContour {
  anchors: PathAnchor[]
  closed: boolean
}

export interface ShapeBuilderFace {
  /** Closed, straight-segment contour in document coordinates. */
  points: Array<{ x: number; y: number }>
  /**
   * Fully enclosed contours that are not part of this face. A face with holes
   * renders as an annulus.
   */
  holes?: Array<Array<{ x: number; y: number }>>
  /** Number of source contours containing a point inside this face. */
  coverage: number
  /** Zero-based input contour indices covering this face, in source order. */
  sourceIndices: number[]
  /** Area of the enclosing `points` contour, before subtracting any holes. */
  area: number
}

export interface ShapeBuilderResult {
  faces: ShapeBuilderFace[]
  rejected: number
}

type Point = { x: number; y: number }
type Segment = { a: Point; b: Point; cuts: number[] }

const EPS = 1e-7
const KEY_SCALE = 1e5
const SNAP = 3e-5
const SNAP_CELLS = Math.max(1, Math.ceil(SNAP * KEY_SCALE))
const MAX_SEGMENTS = 4000
const MAX_FACES = 12000

const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
})
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
const key = (p: Point) => `${Math.round(p.x * KEY_SCALE)},${Math.round(p.y * KEY_SCALE)}`

function cubic(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t
  return {
    x: u ** 3 * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t ** 3 * p3.x,
    y: u ** 3 * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t ** 3 * p3.y,
  }
}

function flatten(contour: ShapeBuilderContour, tolerance: number): Point[] | null {
  if (!contour.closed || contour.anchors.length < 3) return null
  const out: Point[] = []
  const n = contour.anchors.length
  for (let i = 0; i < n; i++) {
    const a = contour.anchors[i], b = contour.anchors[(i + 1) % n]
    const p0 = { x: a.x, y: a.y }
    const p1 = { x: a.x + a.outX, y: a.y + a.outY }
    const p2 = { x: b.x + b.inX, y: b.y + b.inY }
    const p3 = { x: b.x, y: b.y }
    const steps = Math.max(1, Math.min(64, Math.ceil(Math.sqrt(
      Math.hypot(p1.x - p0.x, p1.y - p0.y) +
      Math.hypot(p2.x - p1.x, p2.y - p1.y) +
      Math.hypot(p3.x - p2.x, p3.y - p2.y)
    ) / Math.max(.25, tolerance))))
    if (!out.length) out.push(p0)
    for (let j = 1; j <= steps; j++) out.push(cubic(p0, p1, p2, p3, j / steps))
  }
  out.pop()
  return out.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)) ? out : null
}

function pointInPolygon(p: Point, polygon: Point[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j]
    if ((a.y > p.y) !== (b.y > p.y) &&
      p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

function signedArea(points: Point[]): number {
  let sum = 0
  for (let i = 0; i < points.length; i++) sum += cross(points[i], points[(i + 1) % points.length])
  return sum / 2
}

/**
 * Split closed Bézier contours into planar faces. Curves are flattened to line
 * segments before intersection processing; shared collinear boundaries are
 * split at their endpoints and deduplicated in the planar graph. The caller
 * can present each returned face as an independently editable Divide region.
 */
export function extractShapeBuilderFaces(
  contours: ShapeBuilderContour[],
  options: { tolerance?: number; minArea?: number } = {},
): ShapeBuilderResult | null {
  const polygons = contours.map(c => flatten(c, options.tolerance ?? 1))
  if (polygons.some(p => !p || p.length < 3)) return null
  const rings = polygons as Point[][]
  const segments: Segment[] = []
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length]
    if (Math.hypot(b.x - a.x, b.y - a.y) > EPS) segments.push({ a, b, cuts: [0, 1] })
  }
  if (segments.length < 3 || segments.length > MAX_SEGMENTS) return null

  // Find proper crossings, endpoint-on-segment T-junctions, and split points
  // for shared collinear boundaries so adjacent regions form a planar graph.
  for (let i = 0; i < segments.length; i++) for (let j = i + 1; j < segments.length; j++) {
    const s = segments[i], t = segments[j]
    const r = sub(s.b, s.a), q = sub(t.a, s.a), d = sub(t.b, t.a)
    const den = cross(r, d), qxr = cross(q, r)
    if (Math.abs(den) <= EPS) {
      if (Math.abs(qxr) <= EPS) {
        const rr = r.x * r.x + r.y * r.y
        const dd = d.x * d.x + d.y * d.y
        if (rr <= EPS || dd <= EPS) continue
        const project = (p: Point, origin: Point, vector: Point, length2: number) => {
          const delta = sub(p, origin)
          return (delta.x * vector.x + delta.y * vector.y) / length2
        }
        const u0 = project(t.a, s.a, r, rr), u1 = project(t.b, s.a, r, rr)
        const v0 = project(s.a, t.a, d, dd), v1 = project(s.b, t.a, d, dd)
        const overlapLo = Math.max(Math.min(u0, u1), 0)
        const overlapHi = Math.min(Math.max(u0, u1), 1)
        if (overlapHi >= overlapLo - EPS) {
          for (const u of [u0, u1]) if (u >= -EPS && u <= 1 + EPS) s.cuts.push(Math.max(0, Math.min(1, u)))
          for (const v of [v0, v1]) if (v >= -EPS && v <= 1 + EPS) t.cuts.push(Math.max(0, Math.min(1, v)))
        }
      }
      continue
    }
    const u = cross(q, d) / den, v = cross(q, r) / den
    if (u >= -EPS && u <= 1 + EPS && v >= -EPS && v <= 1 + EPS) {
      s.cuts.push(Math.max(0, Math.min(1, u)))
      t.cuts.push(Math.max(0, Math.min(1, v)))
    }
  }

  const vertices = new Map<string, Point>()
  const adjacency = new Map<string, Set<string>>()
  // Intersections computed from different flattened segment pairs can differ by
  // floating-point noise and land on opposite sides of a grid-cell boundary.
  // Snap near-identical vertices to one canonical point; otherwise the planar
  // graph contains a microscopic gap and face traversal can merge otherwise
  // separate regions into one self-intersecting cycle.
  const canonicalVertex = (p: Point): string => {
    const gx = Math.round(p.x * KEY_SCALE), gy = Math.round(p.y * KEY_SCALE)
    const center = `${gx},${gy}`
    if (vertices.has(center)) return center
    for (let dx = -SNAP_CELLS; dx <= SNAP_CELLS; dx++) for (let dy = -SNAP_CELLS; dy <= SNAP_CELLS; dy++) {
      const candidate = `${gx + dx},${gy + dy}`
      const existing = vertices.get(candidate)
      if (existing && Math.hypot(existing.x - p.x, existing.y - p.y) <= SNAP) return candidate
    }
    vertices.set(center, p)
    return center
  }
  const addEdge = (a: Point, b: Point) => {
    const ka = canonicalVertex(a), kb = canonicalVertex(b)
    if (ka === kb) return
    if (!adjacency.has(ka)) adjacency.set(ka, new Set())
    if (!adjacency.has(kb)) adjacency.set(kb, new Set())
    adjacency.get(ka)!.add(kb); adjacency.get(kb)!.add(ka)
  }
  for (const segment of segments) {
    const cuts = [...new Set(segment.cuts.map(t => Math.round(t * 1e9) / 1e9))].sort((a, b) => a - b)
    for (let i = 0; i + 1 < cuts.length; i++) addEdge(mix(segment.a, segment.b, cuts[i]), mix(segment.a, segment.b, cuts[i + 1]))
  }

  const ordered = new Map<string, string[]>()
  for (const [origin, neighbors] of adjacency) {
    const p = vertices.get(origin)!
    ordered.set(origin, [...neighbors].sort((ka, kb) => {
      const a = vertices.get(ka)!, b = vertices.get(kb)!
      return Math.atan2(a.y - p.y, a.x - p.x) - Math.atan2(b.y - p.y, b.x - p.x)
    }))
  }

  // Faces of one connected planar graph never overlap. Faces of different
  // components can be nested, though: a contour drawn inside another contour
  // is a separate component. Track the component of each vertex so a nested
  // component can be cut out of the face that encloses it instead of being
  // reported as a second, overlapping face.
  const componentParent = new Map<string, string>()
  const findComponent = (node: string): string => {
    let root = node
    for (;;) {
      const parent = componentParent.get(root)
      if (!parent || parent === root) break
      root = parent
    }
    let current = node
    while (current !== root) {
      const next = componentParent.get(current)!
      componentParent.set(current, root)
      current = next
    }
    return root
  }
  for (const [origin, neighbors] of adjacency) {
    for (const neighbor of neighbors) {
      const a = findComponent(origin), b = findComponent(neighbor)
      if (a !== b) componentParent.set(a, b)
    }
  }

  const visited = new Set<string>()
  const faces: ShapeBuilderFace[] = []
  let rejected = 0
  for (const [from, neighbors] of ordered) for (const to of neighbors) {
    const start = `${from}>${to}`
    if (visited.has(start)) continue
    const cycle: Point[] = []
    let a = from, b = to, closed = false
    for (let guard = 0; guard < MAX_FACES * 4; guard++) {
      const edge = `${a}>${b}`
      if (visited.has(edge)) { closed = edge === start; break }
      visited.add(edge)
      cycle.push(vertices.get(a)!)
      const around = ordered.get(b)!
      const reverse = around.indexOf(a)
      if (reverse < 0 || !around.length) break
      const next = around[(reverse - 1 + around.length) % around.length]
      a = b; b = next
      if (a === from && b === to) { closed = true; break }
    }
    if (!closed || cycle.length < 3) { rejected++; continue }
    const area = signedArea(cycle)
    if (area <= (options.minArea ?? .25)) continue
    const p0 = cycle[0], p1 = cycle[1]
    const dx = p1.x - p0.x, dy = p1.y - p0.y
    const length = Math.hypot(dx, dy) || 1
    const probe = { x: (p0.x + p1.x) / 2 - dy / length * 1e-4, y: (p0.y + p1.y) / 2 + dx / length * 1e-4 }
    const sourceIndices = rings.reduce<number[]>((indices, ring, index) => {
      if (pointInPolygon(probe, ring)) indices.push(index)
      return indices
    }, [])
    const coverage = sourceIndices.length
    if (coverage > 0) faces.push({ points: cycle, coverage, sourceIndices, area })
    if (faces.length > MAX_FACES) return null
  }

  // Attach nested components as holes. Only the immediate contained faces are
  // holes; deeper nested faces are holes of their own parent. This keeps the
  // even-odd outline of an annulus valid and avoids subtracting the same
  // region twice.
  if (faces.length > 1) {
    const boxes = faces.map(face => {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (const point of face.points) {
        if (point.x < minX) minX = point.x
        if (point.y < minY) minY = point.y
        if (point.x > maxX) maxX = point.x
        if (point.y > maxY) maxY = point.y
      }
      return { minX, minY, maxX, maxY, component: findComponent(key(face.points[0])) }
    })
    for (let i = 0; i < faces.length; i++) {
      const outer = faces[i], outerBox = boxes[i]
      const contained: number[] = []
      for (let j = 0; j < faces.length; j++) {
        if (i === j || boxes[j].component === outerBox.component) continue
        if (faces[j].area >= outer.area - EPS) continue
        const innerBox = boxes[j]
        if (innerBox.minX <= outerBox.minX + EPS || innerBox.maxX >= outerBox.maxX - EPS ||
            innerBox.minY <= outerBox.minY + EPS || innerBox.maxY >= outerBox.maxY - EPS) continue
        if (!pointInPolygon(faces[j].points[0], outer.points)) continue
        contained.push(j)
      }
      if (!contained.length) continue
      const immediate = contained.filter(j => !contained.some(k =>
        k !== j && faces[k].area > faces[j].area + EPS &&
        pointInPolygon(faces[j].points[0], faces[k].points)))
      outer.holes = immediate.map(j => faces[j].points)
    }
  }
  return { faces, rejected }
}
