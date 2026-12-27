// Headless validation of offsetPolygon in src/editor/engine/polygon-offset.ts —
// vector Offset Path primitive (parity line 203). Pure math; no canvas.
import assert from 'node:assert/strict'
import { offsetPolygon } from '../src/editor/engine/polygon-offset'

function P(x: number, y: number) { return { x, y } }

// --- 4x4 square offset outward by 1 grows to (-1..5) ---
{
  const sq = [P(0, 0), P(4, 0), P(4, 4), P(0, 4)]
  const r = offsetPolygon(sq, 1)
  assert.deepStrictEqual(r, [P(-1, -1), P(5, -1), P(5, 5), P(-1, 5)], 'outward offset of a square')
}

// --- negative distance insets ---
{
  const sq = [P(0, 0), P(4, 0), P(4, 4), P(0, 4)]
  const r = offsetPolygon(sq, -1)
  assert.deepStrictEqual(r, [P(1, 1), P(3, 1), P(3, 3), P(1, 3)], 'inward offset of a square')
}

// --- fewer than 3 points returns a copy unchanged ---
{
  const two = [P(0, 0), P(1, 1)]
  assert.deepStrictEqual(offsetPolygon(two, 5), two, 'degenerate polygon is copied unchanged')
}

// --- triangle offset moves every vertex away from the centroid ---
{
  const tri = [P(0, 0), P(2, 0), P(0, 2)]
  const cx = (0 + 2 + 0) / 3, cy = (0 + 0 + 2) / 3
  const r = offsetPolygon(tri, 1)
  assert.strictEqual(r.length, 3, 'triangle keeps three vertices')
  for (let i = 0; i < 3; i++) {
    const before = Math.hypot(tri[i].x - cx, tri[i].y - cy)
    const after = Math.hypot(r[i].x - cx, r[i].y - cy)
    assert.ok(after > before, `vertex ${i} moves outward`)
  }
}

console.log('polygon offset: square grow, square inset, degenerate copy and triangle outward verified.')
