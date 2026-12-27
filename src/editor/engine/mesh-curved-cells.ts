// Pure curved gradient-mesh cell control grids (parity line 198 — the
// "wiring curved mesh cells remains" gap). Derives a 4x4 bicubic Bezier
// control grid for a mesh cell via tensor-product Catmull-Rom conversion
// (two 1D passes over the clamped 4x4 node neighbourhood) — the control
// grid sampleCubicPatch consumes. Corners reproduce the cell's four node
// positions; geometry only (cell colour stays with interpolateGradientMeshCell).
// Pure math; no canvas.
import type { GradientMeshSpec } from '../types'
import { sampleCubicPatch, type PatchPoint } from './bezier-patch'

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** 1D Catmull-Rom -> Bezier: curve from p1 to p2 through the grid. */
function bezier1D(p0: PatchPoint, p1: PatchPoint, p2: PatchPoint, p3: PatchPoint): PatchPoint[] {
  return [
    p1,
    { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
    { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
    p2,
  ]
}

/** 4x4 bicubic Bezier control grid for the mesh cell at (row, column), or
 *  null when the mesh/cell is invalid. Tensor product: each neighbourhood
 *  row converts column-wise, then each slot converts row-wise; boundary
 *  neighbours clamp to the mesh edge. */
export function meshCellControlGrid(mesh: GradientMeshSpec, row: number, column: number): PatchPoint[][] | null {
  if (!Number.isInteger(row) || !Number.isInteger(column)) return null
  if (row < 0 || column < 0 || row > mesh.rows - 2 || column > mesh.columns - 2) return null
  if (mesh.rows < 2 || mesh.columns < 2 || mesh.nodes.length !== mesh.rows * mesh.columns) return null
  if (!mesh.nodes.every(n => Number.isFinite(n.u) && Number.isFinite(n.v))) return null
  const at = (r: number, c: number): PatchPoint => {
    const n = mesh.nodes[clampInt(r, 0, mesh.rows - 1) * mesh.columns + clampInt(c, 0, mesh.columns - 1)]
    return { x: n.u, y: n.v }
  }
  // Pass 1: column-direction Bezier rows over neighbourhood rows row-1..row+2.
  const rows: PatchPoint[][] = []
  for (let dr = -1; dr <= 2; dr++) {
    rows.push(bezier1D(at(row + dr, column - 1), at(row + dr, column), at(row + dr, column + 1), at(row + dr, column + 2)))
  }
  // Pass 2: row-direction Bezier columns over the four row-curve slots.
  const cols: PatchPoint[][] = []
  for (let j = 0; j <= 3; j++) cols.push(bezier1D(rows[0][j], rows[1][j], rows[2][j], rows[3][j]))
  const grid: PatchPoint[][] = [[], [], [], []]
  for (let i = 0; i <= 3; i++) for (let j = 0; j <= 3; j++) grid[i][j] = cols[j][i]
  return grid
}

/** Sample the curved mesh cell surface at (u, v); null when the cell is
 *  invalid. Puts sampleCubicPatch to work on mesh cells. */
export function sampleMeshCell(mesh: GradientMeshSpec, row: number, column: number, u: number, v: number): PatchPoint | null {
  const grid = meshCellControlGrid(mesh, row, column)
  if (!grid) return null
  return sampleCubicPatch(grid, u, v)
}
