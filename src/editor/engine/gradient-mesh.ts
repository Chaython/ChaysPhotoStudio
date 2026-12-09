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

function midpoint(a: GradientMeshNode, b: GradientMeshNode): GradientMeshNode {
  const ca = a.color.match(/[0-9a-f]{2}/gi)?.map(value => parseInt(value, 16)) ?? [255, 255, 255]
  const cb = b.color.match(/[0-9a-f]{2}/gi)?.map(value => parseInt(value, 16)) ?? [255, 255, 255]
  const color = '#' + ca.map((value, index) =>
    Math.round((value + (cb[index] ?? value)) / 2).toString(16).padStart(2, '0'),
  ).join('')
  return {
    u: (a.u + b.u) / 2,
    v: (a.v + b.v) / 2,
    color,
    opacity: (a.opacity + b.opacity) / 2,
  }
}

/** Split the central horizontal mesh interval, preserving row-major ordering. */
export function insertGradientMeshRow(mesh: GradientMeshSpec): GradientMeshSpec | null {
  if (mesh.rows < 2 || mesh.rows >= 12 || mesh.columns < 2 ||
      mesh.nodes.length !== mesh.rows * mesh.columns) return null
  const row = Math.max(0, Math.min(mesh.rows - 2, Math.floor((mesh.rows - 1) / 2)))
  const nodes = [...mesh.nodes]
  for (let col = 0; col < mesh.columns; col++) {
    const a = mesh.nodes[row * mesh.columns + col]
    const b = mesh.nodes[(row + 1) * mesh.columns + col]
    nodes.splice((row + 1) * mesh.columns + col, 0, midpoint(a, b))
  }
  return { ...mesh, rows: mesh.rows + 1, nodes }
}

/** Split the central vertical mesh interval, preserving row-major ordering. */
export function insertGradientMeshColumn(mesh: GradientMeshSpec): GradientMeshSpec | null {
  if (mesh.rows < 2 || mesh.columns < 2 || mesh.columns >= 12 ||
      mesh.nodes.length !== mesh.rows * mesh.columns) return null
  const col = Math.max(0, Math.min(mesh.columns - 2, Math.floor((mesh.columns - 1) / 2)))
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
  if (mesh.rows <= 2 || mesh.nodes.length !== mesh.rows * mesh.columns) return null
  const row = Math.floor(mesh.rows / 2)
  const nodes = mesh.nodes.filter((_, index) => Math.floor(index / mesh.columns) !== row)
  return { ...mesh, rows: mesh.rows - 1, nodes }
}

/** Remove the central interior column; the minimum supported column count is two. */
export function removeGradientMeshColumn(mesh: GradientMeshSpec): GradientMeshSpec | null {
  if (mesh.columns <= 2 || mesh.nodes.length !== mesh.rows * mesh.columns) return null
  const col = Math.floor(mesh.columns / 2)
  const nodes = mesh.nodes.filter((_, index) => index % mesh.columns !== col)
  return { ...mesh, columns: mesh.columns - 1, nodes }
}
