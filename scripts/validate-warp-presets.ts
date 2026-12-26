// Headless validation of the remaining pure warp-mesh operations in
// src/editor/image-ops/transform.ts: splitWarpMesh / removeWarpSplit (line
// insert + removal), resampleWarpMesh (grid re-evaluation),
// warpMeshDestinationPoints (unit->quad homography), and presetWarpMesh
// (Photoshop Bend/H/V presets). Deterministic; complements validate-warp-mesh.ts.
import assert from 'node:assert/strict'
import { regularWarpMesh, splitWarpMesh, removeWarpSplit, resampleWarpMesh, warpMeshDestinationPoints, presetWarpMesh } from '../src/editor/image-ops/transform'

// splitWarpMesh inserts a new u line and re-evaluates the grid on the original
// (identity) warp, so the new points land on the plain grid at the new stops.
{
  const m = regularWarpMesh(3, 3)
  const s = splitWarpMesh(m, 'u', 0.5)
  assert.strictEqual(s.u.length, 5, 'a new u split grows u to five lines')
  assert.ok(s.u.some(x => Math.abs(x - 0.5) < 1e-9), 'the 0.5 stop is present')
  assert.strictEqual(s.points.length, 20, 'points are (v.length 4) x (u.length 5)')
  assert.deepStrictEqual(s.points[0], { x: 0, y: 0 }, 'first split point is the origin')
  assert.ok(Math.abs(s.points[2].x - 0.5) < 1e-9 && Math.abs(s.points[2].y) < 1e-9, 'the 0.5 column lands at x=0.5 on the first row')
}

// splitWarpMesh at a position that already exists returns an unchanged clone.
{
  const m = regularWarpMesh(3, 3)
  const s = splitWarpMesh(m, 'u', 1 / 3)
  assert.strictEqual(s.u.length, m.u.length, 'splitting on an existing line adds nothing')
}

// removeWarpSplit drops an interior u line and keeps the remaining grid columns.
{
  const m = regularWarpMesh(3, 3)
  const r = removeWarpSplit(m, 'u', 1)
  assert.strictEqual(r.u.length, 3, 'removing an interior u line leaves three lines')
  assert.strictEqual(r.points.length, 12, 'points drop to 4 rows x 3 remaining columns')
}

// removeWarpSplit on an endpoint or a two-line axis returns an unchanged clone.
{
  const m = regularWarpMesh(3, 3)
  assert.strictEqual(removeWarpSplit(m, 'u', 0).u.length, m.u.length, 'removing the first line is a no-op')
  assert.strictEqual(removeWarpSplit(m, 'u', m.u.length - 1).u.length, m.u.length, 'removing the last line is a no-op')
}

// resampleWarpMesh re-evaluates onto a fresh regular grid of the requested size.
{
  const m = regularWarpMesh(3, 3)
  const r = resampleWarpMesh(m, 2, 2)
  assert.strictEqual(r.points.length, 9, 'a 2x2 resample has nine points')
  const r2 = resampleWarpMesh(m, 4, 1)
  assert.strictEqual(r2.points.length, 10, 'a 4x1 resample has ten points')
}

// warpMeshDestinationPoints maps mesh points through unit->quad; the identity
// quad reproduces the mesh, a 2x quad scales it.
{
  const m = regularWarpMesh(2, 2)
  const unit = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
  const id = warpMeshDestinationPoints(m, unit)
  assert.ok(Math.abs(id[4].x - 0.5) < 1e-9 && Math.abs(id[4].y - 0.5) < 1e-9, 'identity quad reproduces the center mesh point')
  const scaled = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]
  const sc = warpMeshDestinationPoints(m, scaled)
  assert.ok(Math.abs(sc[4].x - 1) < 1e-9 && Math.abs(sc[4].y - 1) < 1e-9, 'a 2x quad scales the center mesh point to (1,1)')
  assert.deepStrictEqual(warpMeshDestinationPoints(m, [{ x: 0, y: 0 }, { x: 1, y: 0 }]), [], 'a non-quad target yields no points')
}

// presetWarpMesh 'custom' returns the plain regular grid unchanged.
{
  const p = presetWarpMesh(2, 2, 'custom')
  const base = regularWarpMesh(2, 2)
  assert.deepStrictEqual(p.u, base.u, 'custom preset keeps the u axis')
  assert.deepStrictEqual(p.points[4], { x: 0.5, y: 0.5 }, 'custom preset keeps the center point')
}

// presetWarpMesh 'arc' at bend 100 bends the center point down by 0.35.
{
  const p = presetWarpMesh(2, 2, 'arc', 100, 0, 0, 'horizontal')
  assert.ok(Math.abs(p.points[4].x - 0.5) < 1e-9, 'arc keeps the center x')
  assert.ok(Math.abs(p.points[4].y - 0.15) < 1e-9, 'arc bend 100 moves the center y to 0.15')
}

console.log('Warp presets: split/remove line ops, resample, unit->quad destination mapping, and Bend presets verified.')
