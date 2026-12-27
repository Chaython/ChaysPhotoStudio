// Pure curved mesh cell colour sampling (parity line 198 follow-through).
// Samples node colours at a cell parameter in premultiplied space via the
// shared interpolateGradientMeshTriangle, splitting the cell quad at its
// u+v diagonal; pairs with sampleMeshCell geometry for full curved-cell
// sampling. Pure data; no canvas.
import type { GradientMeshSpec } from '../types'
import { interpolateGradientMeshTriangle } from './gradient-mesh'
import { sampleMeshCell } from './mesh-curved-cells'

export interface MeshCellSample {
  position: { x: number; y: number }
  color: [number, number, number]
  opacity: number
}

/** Sample the cell's node colours at (u, v), clamped to the cell quad and
 *  split at the u+v diagonal into the two triangles (N00,N01,N10) and
 *  (N01,N10,N11). Returns null when the mesh/cell is invalid. */
export function sampleMeshCellColor(
  mesh: GradientMeshSpec, row: number, column: number, u: number, v: number,
): { color: [number, number, number]; opacity: number } | null {
  if (!Number.isInteger(row) || !Number.isInteger(column)) return null
  if (row < 0 || column < 0 || row > mesh.rows - 2 || column > mesh.columns - 2) return null
  if (mesh.rows < 2 || mesh.columns < 2 || mesh.nodes.length !== mesh.rows * mesh.columns) return null
  if (!mesh.nodes.every(n => Number.isFinite(n.u) && Number.isFinite(n.v))) return null
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null
  const cu = Math.max(0, Math.min(1, u)), cv = Math.max(0, Math.min(1, v))
  const at = (r: number, c: number) => mesh.nodes[r * mesh.columns + c]
  const n00 = at(row, column), n01 = at(row, column + 1)
  const n10 = at(row + 1, column), n11 = at(row + 1, column + 1)
  if (cu + cv <= 1) {
    return interpolateGradientMeshTriangle(n00, n01, n10, [1 - cu - cv, cu, cv])
  }
  return interpolateGradientMeshTriangle(n01, n10, n11, [1 - cv, 1 - cu, cu + cv - 1])
}

/** Full curved-cell sample: Bézier-patch position plus premultiplied colour.
 *  Null when the cell is invalid. */
export function sampleCurvedMeshCell(mesh: GradientMeshSpec, row: number, column: number, u: number, v: number): MeshCellSample | null {
  const position = sampleMeshCell(mesh, row, column, u, v)
  const color = sampleMeshCellColor(mesh, row, column, u, v)
  if (!position || !color) return null
  return { position, color: color.color, opacity: color.opacity }
}
