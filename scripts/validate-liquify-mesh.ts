// Headless validation of the pure liquify mesh helpers in
// src/editor/image-ops/liquify.ts: createMesh (grid sizing), meshAt/meshAtOut
// (bilinear displacement lookup with edge clamp), and meshDirtyBounds (the
// bounding box of displaced nodes). All pure; the CPU warp commit needs a
// canvas, so this covers the mesh math surface.
import assert from 'node:assert/strict'
import { createMesh, meshAt, meshAtOut, meshDirtyBounds } from '../src/editor/image-ops/liquify'
import type { LiquifyMesh } from '../src/editor/image-ops/liquify'

// createMesh: spacing is floored at 8px, so a 100x100 doc gives a 14x14 grid.
{
  const m = createMesh(100, 100, 96)
  assert.strictEqual(m.cols, 14, 'a 100px doc at 8px spacing gives 14 columns')
  assert.strictEqual(m.rows, 14, 'a 100px doc at 8px spacing gives 14 rows')
  assert.strictEqual(m.cellW, 8, 'cell width is the 8px floor')
  assert.strictEqual(m.disp.length, 14 * 14 * 2, 'disp holds dx,dy per node')
}

// A 2x2 mesh whose nodes map (0,0)->(0,0) and (10,10)->(10,10).
function rampMesh(): LiquifyMesh {
  return { cols: 2, rows: 2, cellW: 10, cellH: 10, disp: new Float32Array([0, 0, 10, 0, 0, 10, 10, 10]) }
}
{
  const m = rampMesh()
  const a = meshAt(m, 0, 0)
  assert.strictEqual(a.dx, 0, 'the origin node has zero displacement')
  assert.strictEqual(a.dy, 0, 'the origin node has zero displacement')
  const mid = meshAt(m, 5, 5)
  assert.strictEqual(mid.dx, 5, 'the cell centre interpolates dx to 5')
  assert.strictEqual(mid.dy, 5, 'the cell centre interpolates dy to 5')
  const far = meshAt(m, 10, 10)
  assert.strictEqual(far.dx, 10, 'the far corner node maps to 10')
  assert.strictEqual(far.dy, 10, 'the far corner node maps to 10')
  const neg = meshAt(m, -5, -5)
  assert.strictEqual(neg.dx, 0, 'a negative position clamps to the origin')
  const over = meshAt(m, 100, 100)
  assert.strictEqual(over.dx, 10, 'an over-range position clamps to the far corner')
}

// meshAtOut is the allocation-free variant and must match meshAt.
{
  const m = rampMesh()
  const out = { dx: 0, dy: 0 }
  meshAtOut(m, 5, 5, out)
  const ref = meshAt(m, 5, 5)
  assert.strictEqual(out.dx, ref.dx, 'meshAtOut dx matches meshAt')
  assert.strictEqual(out.dy, ref.dy, 'meshAtOut dy matches meshAt')
}

// meshDirtyBounds: null when nothing is displaced; otherwise the node bounding
// box expanded by one cell plus a 1px margin.
{
  const empty: LiquifyMesh = { cols: 3, rows: 3, cellW: 10, cellH: 10, disp: new Float32Array(18) }
  assert.strictEqual(meshDirtyBounds(empty), null, 'an undisplaced mesh has no dirty bounds')
  const one: LiquifyMesh = { cols: 3, rows: 3, cellW: 10, cellH: 10, disp: new Float32Array(18) }
  one.disp[(1 * 3 + 1) * 2] = 5
  one.disp[(1 * 3 + 1) * 2 + 1] = 5
  const b = meshDirtyBounds(one)!
  assert.strictEqual(b.x, 0, 'the centre node expands to the left edge')
  assert.strictEqual(b.w, 21, 'one cell of margin each side gives w=21')
  assert.strictEqual(b.h, 21, 'one cell of margin each side gives h=21')
}

console.log('liquify mesh: createMesh sizing, meshAt/meshAtOut interpolation+clamp, and meshDirtyBounds verified.')
