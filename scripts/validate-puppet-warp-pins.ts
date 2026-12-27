// Headless validation of Puppet Warp pin/mesh fixtures in
// src/editor/image-ops/transform.ts — parity line 185 (Puppet Warp depth) asks for
// known pin/mesh fixtures. validate-transform.ts covers single-pin landing and
// aspect rotation; this adds multiple-pin exact landing, coordinate clamping, the
// uniform single-pin translation, depth dominance where influences overlap, and
// structural validity. Pure geometry, headless.
import assert from 'node:assert/strict'
import { puppetWarpMesh, mapNormalizedPointThroughWarp, validateWarpMesh, type PuppetWarpPin } from '../src/editor/image-ops/transform'

const near = (a: number, b: number, label: string) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${label}: expected ${b}, got ${a}`)
const pin = (id: string, x: number, y: number, tx: number, ty: number, rotation = 0, depth = 0): PuppetWarpPin =>
  ({ id, x, y, targetX: tx, targetY: ty, rotation, depth })

// --- multiple pins each land exactly on their own targets ---
const pins = [pin('a', 0.2, 0.2, 0.3, 0.25), pin('b', 0.5, 0.5, 0.6, 0.55), pin('c', 0.8, 0.8, 0.75, 0.85)]
const mesh = puppetWarpMesh(pins, 6, 50, 1)
for (const p of pins) {
  const m = mapNormalizedPointThroughWarp({ x: p.x, y: p.y }, mesh)
  near(m.x, p.targetX, `pin ${p.id} lands on target X`)
  near(m.y, p.targetY, `pin ${p.id} lands on target Y`)
}

// --- out-of-range pin coordinates are clamped before landing ---
const clampMesh = puppetWarpMesh([pin('c', 1.5, -0.5, 0.9, 0.1)], 6, 50, 1)
const cl = mapNormalizedPointThroughWarp({ x: 1, y: 0 }, clampMesh)
near(cl.x, 0.9, 'clamped pin lands on target X')
near(cl.y, 0.1, 'clamped pin lands on target Y')

// --- a lone pin translates every point by the same displacement ---
const dx = 0.7 - 0.5, dy = 0.6 - 0.5
const trans = puppetWarpMesh([pin('t', 0.5, 0.5, 0.7, 0.6)], 6, 50, 1)
const p1 = mapNormalizedPointThroughWarp({ x: 0.1, y: 0.1 }, trans)
const p2 = mapNormalizedPointThroughWarp({ x: 0.6, y: 0.2 }, trans)
near(p1.x - 0.1, dx, 'first point moves by the pin delta X')
near(p2.x - 0.6, dx, 'second point moves by the same delta X')
near(p1.y - 0.1, dy, 'first point moves by the pin delta Y')

// --- depth dominance: the higher-depth pin wins where influences overlap ---
const overlap = puppetWarpMesh([
  pin('L', 0.3, 0.5, 0.5, 0.5, 0, 20),
  pin('R', 0.7, 0.5, 0.5, 0.5, 0, 0),
], 6, 50, 1)
const mid = mapNormalizedPointThroughWarp({ x: 0.5, y: 0.5 }, overlap)
assert.ok(mid.x > 0.5, 'the higher-depth pin pulls the midpoint toward its displacement')

// --- the warped mesh is structurally valid with finite points ---
assert.ok(validateWarpMesh(mesh), 'puppet mesh validates')
assert.ok(mesh.points.every(pt => Number.isFinite(pt.x) && Number.isFinite(pt.y)), 'all warped points are finite')
assert.strictEqual(mesh.points.length, mesh.u.length * mesh.v.length, 'point count matches the grid')

console.log('puppet warp pins: multiple-pin exact landing, coordinate clamping, uniform single-pin translation, depth dominance and mesh validity verified.')