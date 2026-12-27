// Headless validation of the projective-geometry helpers behind Perspective
// Crop (src/editor/image-ops/perspective.ts): homography (DLT solve),
// projectPoint, quadOutputSize, and isValidPerspectiveQuad. Pure math,
// deterministic; assertions use projectPoint outputs to stay float-robust.
import assert from 'node:assert/strict'
import { homography, projectPoint, quadOutputSize, isValidPerspectiveQuad } from '../src/editor/image-ops/perspective'

// Identity: mapping four points to themselves yields the identity homography.
{
  const q = [{ x: 1, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 9 }, { x: 1, y: 9 }]
  const h = homography(q, q)
  assert.ok(h, 'identity homography solves')
  const p = projectPoint(h!, { x: 5, y: 5 })
  assert.ok(Math.abs(p.x - 5) < 1e-9 && Math.abs(p.y - 5) < 1e-9, 'identity homography maps a point to itself')
}

// Translation: a square shifted by (+5,+5) yields a translation homography.
{
  const from = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  const to = from.map(p => ({ x: p.x + 5, y: p.y + 5 }))
  const h = homography(from, to)
  assert.ok(h, 'translation homography solves')
  const a = projectPoint(h!, { x: 0, y: 0 })
  const b = projectPoint(h!, { x: 10, y: 10 })
  assert.ok(Math.abs(a.x - 5) < 1e-9 && Math.abs(a.y - 5) < 1e-9, 'translation maps origin to (+5,+5)')
  assert.ok(Math.abs(b.x - 15) < 1e-9 && Math.abs(b.y - 15) < 1e-9, 'translation maps (10,10) to (15,15)')
}

// Uniform 2x scale: a square doubled yields a scale homography.
{
  const from = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  const to = from.map(p => ({ x: p.x * 2, y: p.y * 2 }))
  const h = homography(from, to)
  assert.ok(h, 'scale homography solves')
  const p = projectPoint(h!, { x: 5, y: 5 })
  assert.ok(Math.abs(p.x - 10) < 1e-9 && Math.abs(p.y - 10) < 1e-9, 'scale-by-2 maps (5,5) to (10,10)')
}

// Wrong input count yields null (DLT needs exactly four pairs).
assert.strictEqual(homography([{ x: 0, y: 0 }], [{ x: 0, y: 0 }]), null, 'fewer than four points yields null')

// quadOutputSize: an axis-aligned rectangle reports its width and height.
{
  const q = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }]
  const s = quadOutputSize(q)
  assert.strictEqual(s.w, 10, 'rectangle width is the top/bottom edge average')
  assert.strictEqual(s.h, 5, 'rectangle height is the left/right edge average')
}

// quadOutputSize: a trapezoid averages the parallel edges and rounds.
{
  const q = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 8, y: 4 }, { x: 2, y: 4 }]
  const s = quadOutputSize(q)
  assert.strictEqual(s.w, 8, 'trapezoid width averages top(10) and bottom(6)')
  assert.strictEqual(s.h, 4, 'trapezoid height averages the two slanted edges (~4.47) and rounds')
}

// isValidPerspectiveQuad: a convex quad is valid.
assert.strictEqual(isValidPerspectiveQuad([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]), true, 'a convex quad is valid')
// Non-finite coordinates are rejected.
assert.strictEqual(isValidPerspectiveQuad([{ x: 0, y: 0 }, { x: NaN, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]), false, 'a non-finite point is rejected')
// Collinear (zero-area) quads are rejected.
assert.strictEqual(isValidPerspectiveQuad([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }]), false, 'a collapsed collinear quad is rejected')
// A self-crossing (bowtie) quad is rejected.
assert.strictEqual(isValidPerspectiveQuad([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }]), false, 'a self-crossing bowtie quad is rejected')
// Wrong point count is rejected.
assert.strictEqual(isValidPerspectiveQuad([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]), false, 'a three-point quad is rejected')

// homography needs exactly four points on BOTH sides.
assert.strictEqual(homography([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]), null, 'four source points with three targets yield null')

// projectPoint: a zero denominator (point at the homography's vanishing plane) returns the origin.
assert.deepStrictEqual(projectPoint([1, 0, 0, 0, 1, 0, 0, 0, 0], { x: 0, y: 0 }), { x: 0, y: 0 }, 'a zero denominator projects to the origin')
// and a plain scale homography scales the point.
assert.deepStrictEqual(projectPoint([2, 0, 0, 0, 2, 0, 0, 0, 1], { x: 3, y: 4 }), { x: 6, y: 8 }, 'a scale homography scales the point')

// quadOutputSize clamps a sub-pixel quad to at least 1x1.
assert.deepStrictEqual(quadOutputSize([{ x: 0, y: 0 }, { x: 0.2, y: 0 }, { x: 0.2, y: 0.2 }, { x: 0, y: 0.2 }]), { w: 1, h: 1 }, 'a sub-pixel quad clamps to 1x1')

// isValidPerspectiveQuad rejects a convex quad whose doubled area is at most 1.
assert.strictEqual(isValidPerspectiveQuad([{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }, { x: 0, y: 0.5 }]), false, 'a tiny convex quad is rejected')
assert.strictEqual(isValidPerspectiveQuad([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]), true, 'a unit convex quad is accepted')

console.log('Perspective geometry: homography (identity/translation/scale), projectPoint, quadOutputSize, and quad validity verified.')
