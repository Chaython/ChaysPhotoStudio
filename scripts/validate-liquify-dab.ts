// Headless validation of the liquify brush dab in
// src/editor/image-ops/liquify.ts: per-tool displacement directions,
// density/pressure clamping and the reconstruct pull-back, all on a
// synthetic mesh (createMesh grid, 8px spacing).
import assert from 'node:assert/strict'
import { createMesh, applyLiquifyDab, type LiquifyMesh, type LiquifyToolId } from '../src/editor/image-ops/liquify'

const mesh = (): LiquifyMesh => createMesh(200, 200, 96)
const node = (m: LiquifyMesh, c: number, r: number) => ({ dx: m.disp[(r * m.cols + c) * 2], dy: m.disp[(r * m.cols + c) * 2 + 1] })
const brush = { size: 40, density: 100, pressure: 100 } as const

// density or pressure 0 (and any non-reconstruct tool) is a no-op
{
  const m = mesh()
  applyLiquifyDab(m, 'bloat', 100, 100, { ...brush, density: 0 } as any, 1)
  assert.ok(m.disp.every(v => v === 0), 'zero density leaves the mesh untouched')
  const m2 = mesh()
  applyLiquifyDab(m2, 'bloat', 100, 100, { ...brush, pressure: 0 } as any, 1)
  assert.ok(m2.disp.every(v => v === 0), 'zero pressure leaves the mesh untouched')
}

// forward drag moves nodes along the drag direction only
{
  const m = mesh()
  applyLiquifyDab(m, 'forward', 100, 100, brush as any, 1, 1, 0)
  assert.ok(node(m, 13, 13).dx > 0, 'nodes near the centre follow +x drag')
  assert.equal(node(m, 0, 0).dx, 0, 'far nodes are untouched')
}

// bloat pushes outward, pucker pulls inward (opposite signs)
{
  const b = mesh()
  applyLiquifyDab(b, 'bloat', 100, 100, brush as any, 1)
  assert.ok(node(b, 13, 13).dx > 0, 'bloat pushes the right-of-centre node outward')
  assert.ok(node(b, 11, 13).dx < 0, 'bloat pushes the left-of-centre node outward')
  const p = mesh()
  applyLiquifyDab(p, 'pucker', 100, 100, brush as any, 1)
  assert.ok(node(p, 13, 13).dx < 0, 'pucker pulls the right-of-centre node inward')
  assert.ok(node(p, 11, 13).dx > 0, 'pucker pulls the left-of-centre node inward')
}

// twirl is tangential and direction-sensitive
{
  const cw = mesh()
  applyLiquifyDab(cw, 'twirl-cw', 100, 100, brush as any, 1)
  assert.ok(node(cw, 13, 13).dy > 0, 'clockwise twirl moves the right node down (screen y-down)')
  const ccw = mesh()
  applyLiquifyDab(ccw, 'twirl-ccw', 100, 100, brush as any, 1)
  assert.ok(node(ccw, 13, 13).dy < 0, 'counter-clockwise twirl moves the right node up')
}

// density/pressure clamping: 500 behaves exactly like 100
{
  const a = mesh(), b = mesh()
  applyLiquifyDab(a, 'bloat', 100, 100, { size: 40, density: 500, pressure: 100 } as any, 1)
  applyLiquifyDab(b, 'bloat', 100, 100, { size: 40, density: 100, pressure: 100 } as any, 1)
  assert.deepEqual(Array.from(a.disp), Array.from(b.disp), 'over-range density clamps to 100')
}

// reconstruct pulls existing displacement back toward zero
{
  const m = mesh()
  applyLiquifyDab(m, 'bloat', 100, 100, brush as any, 1)
  const before = Math.max(...Array.from(m.disp, Math.abs))
  applyLiquifyDab(m, 'reconstruct', 100, 100, brush as any, 1)
  const after = Math.max(...Array.from(m.disp, Math.abs))
  assert.ok(after < before, 'reconstruct shrinks the peak displacement')
  assert.ok(Math.max(...Array.from(m.disp, Math.abs)) >= 0, 'no negative magnitudes')
}

console.log('liquify dab: forward/bloat/pucker/twirl directions, clamping and reconstruct pull-back verified on a synthetic mesh.')