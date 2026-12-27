// Headless fixtures for the gradient fill-mode transforms in
// src/editor/tools/fill.ts (parity line 178 transform/repeat fixtures):
// gradientParametricT maps a pixel offset to the parametric t for each mode
// (linear, radial, angle/conic, reflected mirrored, diamond). Axis here is
// horizontal from (0,0) to (100,0), so dx=100, dy=0, dist=100, dist2=10000,
// ca=1, sa=0, baseAngle=0 — matching the paint loop's derivation.
import assert from 'node:assert/strict'
import { gradientParametricT } from '../src/editor/tools/fill'

const DX = 100, DY = 0, DIST = 100, DIST2 = 10000, CA = 1, SA = 0, BASE = 0
const t = (mode: string, rx: number, ry: number) =>
  gradientParametricT(mode, rx, ry, DX, DY, DIST, DIST2, CA, SA, BASE)
const approx = (a: number, e: number, msg: string) =>
  assert.ok(Math.abs(a - e) < 1e-9, `${msg}: got ${a}, want ${e}`)

// linear: projection onto the axis, normalized by dist2.
approx(t('linear', 0, 0), 0, 'linear at start')
approx(t('linear', 50, 0), 0.5, 'linear midpoint')
approx(t('linear', 100, 0), 1, 'linear at end')
approx(t('linear', 200, 0), 2, 'linear extrapolates past the end')

// radial: distance from the start over dist (circular rings).
approx(t('radial', 0, 0), 0, 'radial at center')
approx(t('radial', 50, 0), 0.5, 'radial along axis')
approx(t('radial', 0, 50), 0.5, 'radial perpendicular is symmetric')

// angle/conic: azimuth relative to baseAngle, wrapped to [0,1).
approx(t('angle', 50, 0), 0, 'angle along base direction is 0')
approx(t('angle', 0, 50), 0.25, 'angle 90deg CCW is a quarter')
approx(t('angle', 0, -50), 0.75, 'angle -90deg (atan2 negative) wraps to 0.75')

// reflected: mirrored projection — absolute value of the linear t.
approx(t('reflected', 50, 0), 0.5, 'reflected forward matches linear')
approx(t('reflected', -50, 0), 0.5, 'reflected mirrors the negative side')
approx(t('reflected', -100, 0), 1, 'reflected mirror reaches the far stop')

// diamond: |u| + |v| in the axis-aligned frame (taxicab rings).
approx(t('diamond', 0, 0), 0, 'diamond at center')
approx(t('diamond', 50, 0), 0.5, 'diamond along axis')
approx(t('diamond', 50, 50), 1, 'diamond diagonal doubles the axis offset')

// Rotated axis sanity: a 45-degree axis from (0,0) to (100,100).
{
  const dx = 100, dy = 100
  const dist = Math.hypot(dx, dy), dist2 = dx * dx + dy * dy
  const ca = dx / dist, sa = dy / dist, base = Math.atan2(dy, dx)
  const g = (mode: string, rx: number, ry: number) =>
    gradientParametricT(mode, rx, ry, dx, dy, dist, dist2, ca, sa, base)
  approx(g('linear', 50, 50), 0.5, 'rotated linear midpoint')
  approx(g('radial', 50, 50), Math.hypot(50, 50) / dist, 'rotated radial midpoint')
}

console.log('gradient transforms: linear/radial/angle/reflected/diamond parametric t fixtures verified.')
