// Headless validation of miterJoin in src/editor/engine/stroke-outline-join.ts —
// variable-width stroke joins (parity line 200). Pure math; no canvas.
import assert from 'node:assert/strict'
import { miterJoin } from '../src/editor/engine/stroke-outline-join'

// --- collinear vertices: join is the vertex offset by the half width ---
{
  const j = miterJoin({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }, 1)
  assert.ok(j)
  assert.ok(Math.abs(j.left.x - 2) < 1e-9 && Math.abs(j.left.y - 1) < 1e-9)
  assert.ok(Math.abs(j.right.x - 2) < 1e-9 && Math.abs(j.right.y + 1) < 1e-9)
}

// --- 90-degree left turn: miter extends by sqrt(2) at 45 degrees ---
{
  const j = miterJoin({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, 1)
  assert.ok(j)
  assert.ok(Math.abs(j.left.x - 1) < 1e-9 && Math.abs(j.left.y - 1) < 1e-9, `left=${JSON.stringify(j.left)}`)
  assert.ok(Math.abs(j.right.x - 3) < 1e-9 && Math.abs(j.right.y + 1) < 1e-9)
}

// --- sharp reversal beyond the miter limit returns null ---
{
  const j = miterJoin({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0.1, y: 0.01 }, 1)
  assert.equal(j, null)
  const exact = miterJoin({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 0 }, 1)
  assert.equal(exact, null, 'exact reversal has no miter direction')
}

// --- degenerate guards ---
{
  assert.equal(miterJoin({ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 2 }, 1), null, 'zero-length first segment')
  assert.equal(miterJoin({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 0 }, 1), null, 'zero-length second segment')
  assert.equal(miterJoin({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }, 0), null, 'non-positive half width')
}

console.log('miter join: collinear offset, 90-degree miter, limit reversal and degenerate guards verified.')
