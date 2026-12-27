// Headless validation of expandStrokeOutline in src/editor/engine/stroke-outline.ts —
// expand-to-shape core (parity line 200). Pure math; no canvas.
import assert from 'node:assert/strict'
import { expandStrokeOutline, type StrokePoint } from '../src/editor/engine/stroke-outline'

// --- two-point horizontal stroke expands to a rectangle ---
{
  const pts: StrokePoint[] = [{ x: 0, y: 0, width: 4 }, { x: 2, y: 0, width: 4 }]
  const outline = expandStrokeOutline(pts)
  assert.deepStrictEqual(outline, [
    { x: 0, y: 2 }, { x: 2, y: 2 }, { x: 2, y: -2 }, { x: 0, y: -2 },
  ])
}

// --- width scales the half-offset ---
{
  const pts: StrokePoint[] = [{ x: 0, y: 0, width: 10 }, { x: 0, y: 4, width: 10 }]
  const outline = expandStrokeOutline(pts)
  const xs = outline.map(p => p.x)
  assert.ok(Math.max(...xs) === 5 && Math.min(...xs) === -5, 'vertical stroke offsets +-5 in x')
}

// --- fewer than two points (or degenerate) yield [] ---
{
  assert.deepStrictEqual(expandStrokeOutline([]), [])
  assert.deepStrictEqual(expandStrokeOutline([{ x: 1, y: 1, width: 2 }]), [])
  const degenerate: StrokePoint[] = [{ x: 1, y: 1, width: 2 }, { x: 1, y: 1, width: 2 }]
  assert.deepStrictEqual(expandStrokeOutline(degenerate), [])
}

// --- variable width: outline reaches the wider end ---
{
  const pts: StrokePoint[] = [{ x: 0, y: 0, width: 2 }, { x: 4, y: 0, width: 8 }]
  const outline = expandStrokeOutline(pts)
  assert.ok(outline.some(p => p.x === 4 && p.y === 4), 'wide end reaches y=4')
  assert.ok(outline.some(p => p.x === 0 && p.y === 1), 'narrow end reaches y=1')
}

console.log('stroke outline: rectangle expansion, width scaling, degenerate guards and variable width verified.')
