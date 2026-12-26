// Headless validation of the pure warp-mesh helpers in
// src/editor/image-ops/transform.ts: regularWarpMesh (uniform grid construction),
// cloneWarpMesh (deep copy), and validateWarpMesh (structure/monotonicity
// gates). Deterministic; complements validate-transform.ts (which covers
// mapNormalizedPointThroughWarp / puppetWarpMesh).
import assert from 'node:assert/strict'
import { regularWarpMesh, cloneWarpMesh, validateWarpMesh } from '../src/editor/image-ops/transform'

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

console.log('Warp mesh: regularWarpMesh grid + clamping, cloneWarpMesh deep copy, validateWarpMesh accept/reject gates verified.')
