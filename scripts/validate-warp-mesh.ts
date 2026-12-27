// Headless validation of the pure warp-mesh helpers in
// src/editor/image-ops/transform.ts: regularWarpMesh (uniform grid construction),
// cloneWarpMesh (deep copy), and validateWarpMesh (structure/monotonicity
// gates). Deterministic; complements validate-transform.ts (which covers
// mapNormalizedPointThroughWarp / puppetWarpMesh).
import assert from 'node:assert/strict'
import { regularWarpMesh, cloneWarpMesh, validateWarpMesh, presetWarpMesh, resampleWarpMesh, warpMeshDestinationPoints, splitWarpMesh, removeWarpSplit } from '../src/editor/image-ops/transform'

// regularWarpMesh(2,3): u has 3 stops, v has 4, points is a 4x3 row-major grid.
{
  const m = regularWarpMesh(2, 3)
  assert.strictEqual(m.u.length, 3, 'u has cols+1 stops')
  assert.strictEqual(m.v.length, 4, 'v has rows+1 stops')
  assert.strictEqual(m.points.length, 12, 'points is (cols+1)*(rows+1)')
  assert.deepStrictEqual(m.points[0], { x: 0, y: 0 }, 'first grid point is the origin')
  assert.deepStrictEqual(m.points[2], { x: 1, y: 0 }, 'second row stop is x=1')
  assert.ok(Math.abs(m.points[3].y - 1 / 3) < 1e-9, 'third row starts at y=1/3')
}

// regularWarpMesh clamps the grid to 1..12 on each axis.
{
  const lo = regularWarpMesh(0, 0)
  assert.strictEqual(lo.points.length, 4, 'a zero-size request clamps to a 1x1 grid (4 points)')
  const hi = regularWarpMesh(99, 99)
  assert.strictEqual(hi.points.length, 169, 'an oversized request clamps to a 12x12 grid (169 points)')
}

// cloneWarpMesh is a deep copy: points are new objects, and mutating the clone
// leaves the original untouched.
{
  const m = regularWarpMesh(2, 2)
  const c = cloneWarpMesh(m)
  assert.notStrictEqual(c.points[0], m.points[0], 'clone points are distinct objects')
  assert.deepStrictEqual(c.points[0], m.points[0], 'clone point values match the original')
  c.points[0].x = 0.9
  assert.strictEqual(m.points[0].x, 0, 'mutating the clone does not touch the original')
}

// validateWarpMesh accepts a regular mesh and returns a normalized copy.
{
  const m = regularWarpMesh(2, 2)
  const v = validateWarpMesh(m)
  assert.ok(v, 'a regular mesh validates')
  assert.strictEqual(v!.points.length, m.points.length, 'validated mesh keeps the point count')
}

// validateWarpMesh rejects a non-monotonic u axis.
{
  const bad = { u: [0, 0.5, 0.3, 1], v: [0, 1], points: Array.from({ length: 8 }, () => ({ x: 0, y: 0 })) }
  assert.strictEqual(validateWarpMesh(bad as never), null, 'a non-monotonic u axis is rejected')
}

// validateWarpMesh rejects a point-count mismatch.
{
  const bad = { u: [0, 1], v: [0, 1], points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] }
  assert.strictEqual(validateWarpMesh(bad as never), null, 'a point-count mismatch is rejected')
}

// validateWarpMesh rejects endpoints outside [0,1].
{
  const bad = { u: [0.1, 0.5, 1], v: [0, 1], points: Array.from({ length: 6 }, () => ({ x: 0, y: 0 })) }
  assert.strictEqual(validateWarpMesh(bad as never), null, 'a u axis not starting at 0 is rejected')
}

// validateWarpMesh rejects null / non-array input.
assert.strictEqual(validateWarpMesh(null), null, 'null is rejected')
assert.strictEqual(validateWarpMesh({} as never), null, 'a mesh without arrays is rejected')

// presetWarpMesh 'custom' returns the plain regular grid unchanged.
{
  assert.deepStrictEqual(presetWarpMesh(2, 2, 'custom').points, regularWarpMesh(2, 2).points, 'the custom preset is the regular grid')
}

// presetWarpMesh 'arc' with bend=0 is undistorted; bend=100 lifts the top interior points.
{
  assert.deepStrictEqual(presetWarpMesh(3, 3, 'arc', 0).points, regularWarpMesh(3, 3).points, 'an arc with zero bend is the regular grid')
  const bent = presetWarpMesh(3, 3, 'arc', 100)
  assert.deepStrictEqual(bent.points[0], { x: 0, y: 0 }, 'arc corners stay put')
  assert.ok(bent.points[1].y < 0, 'the top interior point is lifted upward by the arc')
  assert.ok(Math.abs(bent.points[1].x - 1 / 3) < 1e-9, 'the arc keeps the interior column at x=1/3')
}

// resampleWarpMesh re-samples an identity mesh onto the same grid unchanged.
{
  assert.deepStrictEqual(resampleWarpMesh(regularWarpMesh(2, 2), 2, 2).points, regularWarpMesh(2, 2).points, 'resampling an identity mesh to the same grid is the identity')
}

// warpMeshDestinationPoints maps mesh points through the unit-quad homography (identity here),
// and returns [] for an invalid mesh or a quad that is not four points.
{
  const unit = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
  const mapped = warpMeshDestinationPoints(regularWarpMesh(2, 2), unit)
  assert.deepStrictEqual(mapped[0], { x: 0, y: 0 }, 'the first mesh point maps to the origin')
  assert.deepStrictEqual(mapped[4], { x: 0.5, y: 0.5 }, 'the centre point maps to the unit centre')
  assert.deepStrictEqual(mapped[8], { x: 1, y: 1 }, 'the last mesh point maps to the unit corner')
  assert.deepStrictEqual(warpMeshDestinationPoints(null as never, unit), [], 'an invalid mesh yields no points')
  assert.deepStrictEqual(warpMeshDestinationPoints(regularWarpMesh(2, 2), unit.slice(0, 3)), [], 'a three-point quad yields no points')
}

// splitWarpMesh inserts a new split line on an axis and resamples the grid.
{
  const s = splitWarpMesh(regularWarpMesh(3, 3), 'u', 0.5)
  assert.strictEqual(s.u.length, 5, 'a u split adds one u stop')
  assert.strictEqual(s.points.length, 20, 'the resampled grid is (v stops)*(u stops)')
  assert.ok(s.u.some(v => Math.abs(v - 0.5) < 1e-9), 'the split line appears in u')
}

// splitWarpMesh refuses to split within 0.005 of an existing line (returns a clone).
{
  const s = splitWarpMesh(regularWarpMesh(3, 3), 'u', 0.333)
  assert.strictEqual(s.u.length, 4, 'a split near an existing line does not add a stop')
  assert.strictEqual(s.points.length, 16, 'a refused split keeps the point count')
}

// splitWarpMesh clamps the position into [0.01, 0.99].
{
  const s = splitWarpMesh(regularWarpMesh(3, 3), 'u', 0)
  assert.ok(Math.abs(s.u[1] - 0.01) < 1e-9, 'a position below 0.01 clamps up to 0.01')
}

// removeWarpSplit drops an interior split line and its column of points.
{
  const r = removeWarpSplit(regularWarpMesh(3, 3), 'u', 1)
  assert.strictEqual(r.u.length, 3, 'removing an interior u stop leaves three')
  assert.strictEqual(r.points.length, 12, 'the removed column is dropped from the grid')
}

// removeWarpSplit keeps endpoint and too-short axes untouched, and falls back to a 3x3 grid for an invalid mesh.
{
  const endpoint = removeWarpSplit(regularWarpMesh(3, 3), 'u', 0)
  assert.strictEqual(endpoint.u.length, 4, 'an endpoint line index is not removed')
  const fallback = removeWarpSplit(null as never, 'u', 1)
  assert.strictEqual(fallback.u.length, 4, 'an invalid mesh falls back to a 3x3 grid')
  assert.strictEqual(fallback.points.length, 16, 'the fallback grid has 16 points')
}

console.log('Warp mesh: regularWarpMesh grid + clamping, cloneWarpMesh deep copy, validateWarpMesh accept/reject gates verified.')
