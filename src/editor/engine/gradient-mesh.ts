import type { GradientMeshSpec, GradientMeshNode } from '../types'

/** Interpolate in premultiplied-alpha space so transparent node RGB cannot
 * create coloured fringes in the visible gradient. */
export function interpolateGradientMeshTriangle(
  a: GradientMeshNode,
  b: GradientMeshNode,
  c: GradientMeshNode,
  weights: [number, number, number],
): { color: [number, number, number]; opacity: number } {
  const nodes = [a, b, c]
  const alphas = nodes.map(node => Math.max(0, Math.min(100, node.opacity)) / 100)
  const colors = nodes.map(node => {
    const match = /^#([0-9a-f]{6})$/i.exec(node.color)
    const hex = match?.[1] ?? '000000'
    return [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16))
  })
  const alpha = weights.reduce((sum, weight, index) => sum + weight * alphas[index], 0)
  if (alpha <= 1e-8) return { color: [0, 0, 0], opacity: 0 }
  const color = [0, 1, 2].map(channel => {
    const premultiplied = weights.reduce((sum, weight, index) =>
      sum + weight * alphas[index] * colors[index][channel], 0)
    return Math.max(0, Math.min(255, Math.round(premultiplied / alpha)))
  }) as [number, number, number]
  return { color, opacity: Math.max(0, Math.min(100, alpha * 100)) }
}


/** Reject malformed persisted mesh data before it reaches pixel sampling.
 * Imported or older project files must never make the renderer dereference
 * missing nodes or propagate NaN values into ImageData. */
export function isValidGradientMeshSpec(mesh: GradientMeshSpec | null | undefined): mesh is GradientMeshSpec {
  return !!mesh &&
    Number.isInteger(mesh.rows) && Number.isInteger(mesh.columns) &&
    mesh.rows >= 2 && mesh.rows <= 12 && mesh.columns >= 2 && mesh.columns <= 12 &&
    Array.isArray(mesh.nodes) && mesh.nodes.length === mesh.rows * mesh.columns &&
    mesh.nodes.every(node => !!node &&
      Number.isFinite(node.u) && Number.isFinite(node.v) &&
      typeof node.color === 'string' && /^#[0-9a-f]{6}$/i.test(node.color) &&
      Number.isFinite(node.opacity))
}

function hasValidGradientMeshTopology(mesh: GradientMeshSpec): boolean {
  return isValidGradientMeshSpec(mesh)
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t, t3 = t2 * t
  return 0.5 * ((2 * p1) + (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
}

/** Smoothly sample a mesh cell with a bicubic Catmull–Rom neighbourhood.
 * RGB is filtered premultiplied by alpha; output is clamped to valid RGBA. */
export type PreparedGradientMeshSample = [number, number, number, number]

/** Maximum edge length of a temporary gradient-mesh pixel tile. */
export const GRADIENT_MESH_TILE_SIZE = 512

/** The document-space rectangle occupied by the shape that owns a mesh. */
export interface GradientMeshFrame {
  x: number
  y: number
  width: number
  height: number
}

/** A document-space pixel rectangle rendered into one caller-owned buffer. */
export interface GradientMeshTile {
  x: number
  y: number
  width: number
  height: number
}

/** The document-space bounds covered by the mesh nodes. */
export interface GradientMeshBounds {
  left: number
  top: number
  right: number
  bottom: number
}

function isValidGradientMeshFrame(frame: GradientMeshFrame): boolean {
  return Number.isFinite(frame.x) && Number.isFinite(frame.y) &&
    Number.isFinite(frame.width) && Number.isFinite(frame.height) &&
    frame.width > 0 && frame.height > 0
}

function isValidGradientMeshTile(tile: GradientMeshTile): boolean {
  return Number.isInteger(tile.x) && Number.isInteger(tile.y) &&
    Number.isInteger(tile.width) && Number.isInteger(tile.height) &&
    tile.width > 0 && tile.height > 0
}

/** Find the document-space bounds of a mesh without allocating a canvas. */
export function gradientMeshBounds(
  mesh: GradientMeshSpec | null | undefined,
  frame: GradientMeshFrame,
): GradientMeshBounds | null {
  if (!isValidGradientMeshSpec(mesh) || !isValidGradientMeshFrame(frame)) return null
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const node of mesh.nodes) {
    const x = frame.x + node.u * frame.width
    const y = frame.y + node.v * frame.height
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  return { left, top, right, bottom }
}

/**
 * Render one document-space tile into a caller-owned RGBA buffer.
 *
 * The buffer is cleared before rendering so a tile canvas can be reused without
 * stale pixels leaking across tile boundaries. Invalid input is rejected before
 * the buffer is touched.
 */
export function renderGradientMeshTile(
  mesh: GradientMeshSpec | null | undefined,
  frame: GradientMeshFrame,
  tile: GradientMeshTile,
  target: Uint8ClampedArray,
  prepared?: PreparedGradientMeshSample[],
): boolean {
  if (!isValidGradientMeshSpec(mesh) || !isValidGradientMeshFrame(frame) ||
      !isValidGradientMeshTile(tile) ||
      target.length !== tile.width * tile.height * 4) return false

  target.fill(0)
  const preparedSamples = prepared ?? prepareGradientMeshSamples(mesh)
  const points = mesh.nodes.map(node => ({
    x: frame.x + node.u * frame.width,
    y: frame.y + node.v * frame.height,
  }))
  const drawTriangle = (ia: number, ib: number, ic: number, row: number, col: number, first: boolean) => {
    const a = points[ia], b = points[ib], c = points[ic]
    const minX = Math.max(tile.x, Math.floor(Math.min(a.x, b.x, c.x)))
    const maxX = Math.min(tile.x + tile.width - 1, Math.ceil(Math.max(a.x, b.x, c.x)))
    const minY = Math.max(tile.y, Math.floor(Math.min(a.y, b.y, c.y)))
    const maxY = Math.min(tile.y + tile.height - 1, Math.ceil(Math.max(a.y, b.y, c.y)))
    const den = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y)
    if (Math.abs(den) < 1e-8) return
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const px = x + .5
      const py = y + .5
      const wa = ((b.y - c.y) * (px - c.x) + (c.x - b.x) * (py - c.y)) / den
      const wb = ((c.y - a.y) * (px - c.x) + (a.x - c.x) * (py - c.y)) / den
      const wc = 1 - wa - wb
      if (wa < -1e-5 || wb < -1e-5 || wc < -1e-5) continue
      const offset = ((y - tile.y) * tile.width + (x - tile.x)) * 4
      const localU = first ? wb + wc : wb
      const localV = first ? wc : wb + wc
      const sample = interpolateGradientMeshCell(mesh, row, col, localU, localV, preparedSamples)
      target[offset] = sample.color[0]
      target[offset + 1] = sample.color[1]
      target[offset + 2] = sample.color[2]
      target[offset + 3] = Math.round(sample.opacity / 100 * 255)
    }
  }
  for (let row = 0; row < mesh.rows - 1; row++) for (let col = 0; col < mesh.columns - 1; col++) {
    const a = row * mesh.columns + col, b = a + 1
    const c = a + mesh.columns, e = c + 1
    drawTriangle(a, b, e, row, col, true)
    drawTriangle(a, e, c, row, col, false)
  }
  return true
}

/** Convert node HEX/opacity values once per render instead of once per pixel. */
export function prepareGradientMeshSamples(mesh: GradientMeshSpec): PreparedGradientMeshSample[] {
  if (!isValidGradientMeshSpec(mesh)) return []
  return mesh.nodes.map(node => {
    const hex = /^#([0-9a-f]{6})$/i.exec(node.color)?.[1] ?? '000000'
    const alpha = Math.max(0, Math.min(100, node.opacity)) / 100
    return [parseInt(hex.slice(0, 2), 16) * alpha, parseInt(hex.slice(2, 4), 16) * alpha,
      parseInt(hex.slice(4, 6), 16) * alpha, alpha]
  })
}

export function interpolateGradientMeshCell(
  mesh: GradientMeshSpec,
  row: number,
  column: number,
  u: number,
  v: number,
  prepared?: PreparedGradientMeshSample[],
): { color: [number, number, number]; opacity: number } {
  if (!hasValidGradientMeshTopology(mesh) ||
      !Number.isInteger(row) || !Number.isInteger(column) ||
      row < 0 || row >= mesh.rows - 1 || column < 0 || column >= mesh.columns - 1) {
    return { color: [0, 0, 0], opacity: 0 }
  }
  // Keep the sampler total for hostile or stale numeric input. A pointer or
  // imported project can briefly supply NaN/out-of-range local coordinates.
  const sampleU = Number.isNaN(u) ? 0 : Math.max(0, Math.min(1, u))
  const sampleV = Number.isNaN(v) ? 0 : Math.max(0, Math.min(1, v))
  const read = (r: number, c: number) => {
    const index = Math.max(0, Math.min(mesh.rows - 1, r)) * mesh.columns +
      Math.max(0, Math.min(mesh.columns - 1, c))
    const cached = prepared?.[index]
    if (cached && cached.length === 4 && cached.every(Number.isFinite)) return cached
    const node = mesh.nodes[index]
    const hex = /^#([0-9a-f]{6})$/i.exec(node.color)?.[1] ?? '000000'
    const alpha = Math.max(0, Math.min(100, node.opacity)) / 100
    return [
      parseInt(hex.slice(0, 2), 16) * alpha,
      parseInt(hex.slice(2, 4), 16) * alpha,
      parseInt(hex.slice(4, 6), 16) * alpha,
      alpha,
    ]
  }
  const horizontal = (r: number, channel: number) => catmullRom(
    read(r, column - 1)[channel], read(r, column)[channel],
    read(r, column + 1)[channel], read(r, column + 2)[channel], sampleU,
  )
  const values = [0, 1, 2, 3].map(offset => {
    const r = row + offset - 1
    return [0, 1, 2, 3].map(channel => horizontal(r, channel))
  })
  const sample = [0, 1, 2, 3].map(channel =>
    catmullRom(values[0][channel], values[1][channel], values[2][channel], values[3][channel], sampleV),
  )
  const alpha = Math.max(0, Math.min(1, sample[3]))
  if (alpha <= 1e-8) return { color: [0, 0, 0], opacity: 0 }
  const color = [0, 1, 2].map(channel =>
    Math.max(0, Math.min(255, Math.round(Math.max(0, Math.min(255 * alpha, sample[channel])) / alpha))),
  ) as [number, number, number]
  return { color, opacity: alpha * 100 }
}

function midpoint(a: GradientMeshNode, b: GradientMeshNode): GradientMeshNode {
  const readColor = (value: string) => {
    const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1] ?? 'ffffff'
    return [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16))
  }
  const ca = readColor(a.color), cb = readColor(b.color)
  const alphaA = Math.max(0, Math.min(100, a.opacity)) / 100
  const alphaB = Math.max(0, Math.min(100, b.opacity)) / 100
  const alpha = (alphaA + alphaB) / 2
  const channels = [0, 1, 2].map(channel => alpha <= 1e-8 ? 0 :
    Math.round((ca[channel] * alphaA + cb[channel] * alphaB) / (alphaA + alphaB)))
  const color = '#' + channels.map(value => value.toString(16).padStart(2, '0')).join('')
  return {
    u: (a.u + b.u) / 2,
    v: (a.v + b.v) / 2,
    color,
    opacity: alpha * 100,
  }
}

/** Split the central horizontal mesh interval, preserving row-major ordering. */
export function insertGradientMeshRow(mesh: GradientMeshSpec, interval?: number): GradientMeshSpec | null {
  if (!hasValidGradientMeshTopology(mesh) || mesh.rows >= 12) return null
  const row = interval ?? Math.floor((mesh.rows - 1) / 2)
  if (!Number.isInteger(row) || row < 0 || row >= mesh.rows - 1) return null
  const nodes = [...mesh.nodes]
  for (let col = 0; col < mesh.columns; col++) {
    const a = mesh.nodes[row * mesh.columns + col]
    const b = mesh.nodes[(row + 1) * mesh.columns + col]
    nodes.splice((row + 1) * mesh.columns + col, 0, midpoint(a, b))
  }
  return { ...mesh, rows: mesh.rows + 1, nodes }
}

/** Split the central vertical mesh interval, preserving row-major ordering. */
export function insertGradientMeshColumn(mesh: GradientMeshSpec, interval?: number): GradientMeshSpec | null {
  if (!hasValidGradientMeshTopology(mesh) || mesh.columns >= 12) return null
  const col = interval ?? Math.floor((mesh.columns - 1) / 2)
  if (!Number.isInteger(col) || col < 0 || col >= mesh.columns - 1) return null
  const nodes: GradientMeshNode[] = []
  for (let row = 0; row < mesh.rows; row++) {
    const values = mesh.nodes.slice(row * mesh.columns, (row + 1) * mesh.columns)
    nodes.push(...values.slice(0, col + 1))
    nodes.push(midpoint(values[col], values[col + 1]))
    nodes.push(...values.slice(col + 1))
  }
  return { ...mesh, columns: mesh.columns + 1, nodes }
}

/** Remove the central interior row; the minimum supported row count is two. */
export function removeGradientMeshRow(mesh: GradientMeshSpec): GradientMeshSpec | null {
  if (!hasValidGradientMeshTopology(mesh) || mesh.rows <= 2) return null
  const row = Math.floor(mesh.rows / 2)
  const nodes = mesh.nodes.filter((_, index) => Math.floor(index / mesh.columns) !== row)
  return { ...mesh, rows: mesh.rows - 1, nodes }
}

/** Remove the central interior column; the minimum supported column count is two. */
export function removeGradientMeshColumn(mesh: GradientMeshSpec): GradientMeshSpec | null {
  if (!hasValidGradientMeshTopology(mesh) || mesh.columns <= 2) return null
  const col = Math.floor(mesh.columns / 2)
  const nodes = mesh.nodes.filter((_, index) => index % mesh.columns !== col)
  return { ...mesh, columns: mesh.columns - 1, nodes }
}

/** Stable JSON serialization of a gradient mesh for interchange (import/export).
 * Key order is fixed so an export/import round trip is byte-stable. */
export function exportGradientMeshJSON(mesh: GradientMeshSpec): string {
  return JSON.stringify({
    rows: mesh.rows,
    columns: mesh.columns,
    nodes: mesh.nodes.map(node => ({
      u: node.u,
      v: node.v,
      color: node.color,
      opacity: node.opacity,
    })),
  })
}

/** Parse and validate an exported gradient mesh for interchange. Returns null for
 * malformed JSON, bad topology, missing/invalid node fields or a node count that does
 * not match rows*columns, so a corrupt file never reaches pixel sampling. */
export function importGradientMeshJSON(json: string): GradientMeshSpec | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const record = parsed as Record<string, unknown>
  if (!Array.isArray(record.nodes)) return null
  const nodes: GradientMeshNode[] = record.nodes.map(entry => {
    const node = (entry ?? {}) as Record<string, unknown>
    return {
      u: Number(node.u),
      v: Number(node.v),
      color: String(node.color),
      opacity: Number(node.opacity),
    }
  })
  const spec: GradientMeshSpec = {
    rows: Number(record.rows),
    columns: Number(record.columns),
    nodes,
  }
  return isValidGradientMeshSpec(spec) ? spec : null
}
