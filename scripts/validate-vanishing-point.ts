// Headless validation of createBoxPlane in src/editor/plugins/gimp-vanishing-point.ts.
// Pure 3D->2D geometry: eight box corners rotated around Y then X and projected
// with a fixed focal length of 500; the front-face corners become the plane.
import assert from 'node:assert/strict'
import { createBoxPlane } from '../src/editor/plugins/gimp-vanishing-point'

// An unrotated unit-ish box at the origin projects its front face symmetrically.
{
  const plane = createBoxPlane(0, 0, 2, 2, 2, 0, 0) as import('../src/editor/plugins/gimp-vanishing-point').VanishingPointPlane
  assert.strictEqual(plane.name, '3D Box', 'plane name')
  assert.strictEqual(plane.points.length, 4, 'front face has four points')
  assert.strictEqual(plane.gridSize, 50, 'default grid size')
  // focal 500, z = -1 for the front face -> scale 500/499.
  const s = 500 / 499
  assert.ok(Math.abs(plane.points[0].x - -s) < 1e-9, 'corner 0 x')
  assert.ok(Math.abs(plane.points[0].y - -s) < 1e-9, 'corner 0 y')
  assert.ok(Math.abs(plane.points[2].x - s) < 1e-9, 'corner 2 x')
  assert.ok(Math.abs(plane.points[2].y - s) < 1e-9, 'corner 2 y')
}

// The center offsets every projected point.
{
  const plane = createBoxPlane(100, 50, 2, 2, 2, 0, 0) as import('../src/editor/plugins/gimp-vanishing-point').VanishingPointPlane
  const s = 500 / 499
  assert.ok(Math.abs(plane.points[0].x - (100 - s)) < 1e-9, 'offset x')
  assert.ok(Math.abs(plane.points[0].y - (50 - s)) < 1e-9, 'offset y')
}

console.log('vanishing-point: createBoxPlane perspective projection and center offset verified.')