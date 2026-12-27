// Pure face extraction from a path arrangement (parity line 118 — "face
// extraction"). Splits every closed polyline's edges at their pairwise
// intersections, builds the planar arrangement and traverses its minimal
// bounded faces (the regions a Divide/Pathfinder produces). Straight edges
// only; Bézier face extraction remains. Pure data; no canvas.

export interface FacePoint { x: number; y: number }

const EPS = 1e-9

function key(p: FacePoint): string {
  return `${Math.round(p.x * 1e6)},${Math.round(p.y * 1e6)}`
}

function edgeKey(a: FacePoint, b: FacePoint): string {
  const ka = key(a), kb = key(b)
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
}

/** Proper/endpoint intersection of segments s1->e1 and s2->e2; null when
 *  parallel or the hit falls outside either segment. */
function intersect(
  s1: FacePoint, e1: FacePoint, s2: FacePoint, e2: FacePoint,
): { t: number; u: number; p: FacePoint } | null {
  const d1x = e1.x - s1.x, d1y = e1.y - s1.y
  const d2x = e2.x - s2.x, d2y = e2.y - s2.y
  const denom = d1x * d2y - d1y * d2x
  if (Math.abs(denom) < EPS) return null
  const rx = s2.x - s1.x, ry = s2.y - s1.y
  const t = (rx * d2y - ry * d2x) / denom
  const u = (rx * d1y - ry * d1x) / denom
  if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) return null
  return { t, u, p: { x: s1.x + t * d1x, y: s1.y + t * d1y } }
}

/** Extract the bounded faces of the arrangement formed by `polylines`
 *  (each a closed loop of >= 3 points). Faces are CCW point loops; the
 *  unbounded outer face is excluded. */
export function extractFaces(polylines: ReadonlyArray<ReadonlyArray<FacePoint>>): FacePoint[][] {
  const edgeMap = new Map<string, { a: FacePoint; b: FacePoint }>()
  for (const poly of polylines) {
    const n = poly.length
    if (n < 3) continue
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n]
      if (Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS) continue
      const k = edgeKey(a, b)
      if (!edgeMap.has(k)) edgeMap.set(k, { a, b })
    }
  }
  const edges = [...edgeMap.values()]
  const splits: number[][] = edges.map(() => [0, 1])
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const hit = intersect(edges[i].a, edges[i].b, edges[j].a, edges[j].b)
      if (!hit) continue
      const add = (list: number[], t: number) => {
        if (!list.some(v => Math.abs(v - t) < 1e-6)) list.push(t)
      }
      add(splits[i], hit.t)
      add(splits[j], hit.u)
    }
  }
  const vertexIndex = new Map<string, number>()
  const vertices: FacePoint[] = []
  const getVertex = (p: FacePoint): number => {
    const k = key(p)
    let idx = vertexIndex.get(k)
    if (idx === undefined) { idx = vertices.length; vertices.push(p); vertexIndex.set(k, idx) }
    return idx
  }
  interface HalfEdge { from: number; to: number }
  const halfEdges: HalfEdge[] = []
  const seenSub = new Set<string>()
  edges.forEach((e, i) => {
    const ts = splits[i].slice().sort((a, b) => a - b)
    for (let s = 0; s + 1 < ts.length; s++) {
      const t0 = ts[s], t1 = ts[s + 1]
      if (t1 - t0 < 1e-9) continue
      const p0 = { x: e.a.x + t0 * (e.b.x - e.a.x), y: e.a.y + t0 * (e.b.y - e.a.y) }
      const p1 = { x: e.a.x + t1 * (e.b.x - e.a.x), y: e.a.y + t1 * (e.b.y - e.a.y) }
      const from = getVertex(p0), to = getVertex(p1)
      if (from === to) continue
      const subKey = from < to ? `${from}-${to}` : `${to}-${from}`
      if (seenSub.has(subKey)) continue
      seenSub.add(subKey)
      halfEdges.push({ from, to })
      halfEdges.push({ from: to, to: from })
    }
  })
  const outgoing: number[][] = vertices.map(() => [])
  halfEdges.forEach((h, idx) => outgoing[h.from].push(idx))
  const angle = (idx: number) => {
    const h = halfEdges[idx]
    return Math.atan2(vertices[h.to].y - vertices[h.from].y, vertices[h.to].x - vertices[h.from].x)
  }
  for (const list of outgoing) list.sort((i, j) => angle(i) - angle(j))
  const posInList = new Map<number, number>()
  outgoing.forEach((list, v) => list.forEach((hIdx, pos) => posInList.set(hIdx, pos)))
  const visited = new Array(halfEdges.length).fill(false)
  const faces: FacePoint[][] = []
  for (let start = 0; start < halfEdges.length; start++) {
    if (visited[start]) continue
    const face: FacePoint[] = []
    let cur = start
    let guard = 0
    do {
      visited[cur] = true
      face.push(vertices[halfEdges[cur].from])
      const twin = cur ^ 1
      const to = halfEdges[cur].to
      const list = outgoing[to]
      const posTwin = posInList.get(twin)
      if (posTwin === undefined) break
      cur = list[(posTwin - 1 + list.length) % list.length]
      if (++guard > halfEdges.length * 2 + 2) break
    } while (cur !== start)
    if (face.length < 3) continue
    let area = 0
    for (let i = 0; i < face.length; i++) {
      const a = face[i], b = face[(i + 1) % face.length]
      area += a.x * b.y - b.x * a.y
    }
    if (area > 0) faces.push(face)
  }
  return faces
}
