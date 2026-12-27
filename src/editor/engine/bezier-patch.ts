// Pure bicubic Bézier patch surface sampling (parity line 198 — the "curved
// patch interpolation remains" gap for gradient meshes). Tensor-product
// evaluation over a 4×4 control grid: cubic Bézier along rows, then along
// columns. Pure math; no canvas.

export interface PatchPoint { x: number; y: number }

function bezier1(p0: PatchPoint, p1: PatchPoint, p2: PatchPoint, p3: PatchPoint, t: number): PatchPoint {
  const mt = 1 - t
  const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  }
}

/** Evaluate the bicubic Bézier patch defined by a 4×4 control grid at (u, v),
 *  each clamped to 0..1. Corner samples reproduce the corner control points;
 *  an evenly spaced (linear) grid reproduces bilinear interpolation; pulled
 *  control points bend the surface away from the chord. */
export function sampleCubicPatch(grid: readonly (readonly PatchPoint[])[], u: number, v: number): PatchPoint {
  const cu = Math.max(0, Math.min(1, u))
  const cv = Math.max(0, Math.min(1, v))
  const rows = grid.map(row => bezier1(row[0]!, row[1]!, row[2]!, row[3]!, cu))
  return bezier1(rows[0]!, rows[1]!, rows[2]!, rows[3]!, cv)
}
