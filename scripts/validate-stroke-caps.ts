// Headless validation of strokeCapPolygons in src/editor/engine/stroke-caps.ts —
// stroke end caps (parity line 200). Pure math; no canvas.
import assert from 'node:assert/strict'
import { strokeCapPolygons, type CapPoint } from '../src/editor/engine/stroke-caps'

// --- butt yields no caps ---
{
  const pts: CapPoint[] = [{ x: 0, y: 0, width: 4 }, { x: 2, y: 0, width: 4 }]
  assert.deepStrictEqual(strokeCapPolygons(pts, 'butt'), [])
}

// --- square caps extend a half-width rectangle past each endpoint ---
{
  const pts: CapPoint[] = [{ x: 0, y: 0, width: 4 }, { x: 2, y: 0, width: 4 }]
  const caps = strokeCapPolygons(pts, 'square')
  assert.equal(caps.length, 2)
  assert.deepStrictEqual(caps[0], [
    { x: 0, y: 2 }, { x: -2, y: 2 }, { x: -2, y: -2 }, { x: 0, y: -2 },
  ])
  assert.deepStrictEqual(caps[1], [
    { x: 2, y: -2 }, { x: 4, y: -2 }, { x: 4, y: 2 }, { x: 2, y: 2 },
  ])
}

// --- round cap fans a semicircle: rim endpoints and apex ---
{
  const pts: CapPoint[] = [{ x: 0, y: 0, width: 4 }, { x: 2, y: 0, width: 4 }]
  const caps = strokeCapPolygons(pts, 'round', 8)
  assert.equal(caps.length, 2)
  assert.equal(caps[0].length, 9, '8 segments -> 9 points')
  assert.ok(Math.abs(caps[0][0].y - 2) < 1e-9 && Math.abs(caps[0][0].x) < 1e-9, 'rim start at (0,2)')
  assert.ok(Math.abs(caps[0][4].x + 2) < 1e-9 && Math.abs(caps[0][4].y) < 1e-9, 'apex at (-2,0)')
  assert.ok(Math.abs(caps[0][8].y + 2) < 1e-9 && Math.abs(caps[0][8].x) < 1e-9, 'rim end at (0,-2)')
}

// --- degenerate guards ---
{
  assert.deepStrictEqual(strokeCapPolygons([], 'square'), [])
  assert.deepStrictEqual(strokeCapPolygons([{ x: 1, y: 1, width: 2 }], 'round'), [])
}

console.log('stroke caps: butt none, square rectangles, round semicircle fan and degenerate guards verified.')
