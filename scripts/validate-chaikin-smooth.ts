// Headless validation of chaikinSmooth in src/editor/engine/chaikin-smooth.ts —
// Chaikin corner-cutting path smoothing. Pure math; no canvas.
import assert from 'node:assert/strict'
import { chaikinSmooth } from '../src/editor/engine/chaikin-smooth'

function P(x: number, y: number) { return { x, y } }

// --- zero iterations returns the input unchanged ---
{
  const pts = [P(0, 0), P(10, 0), P(10, 10)]
  assert.deepStrictEqual(chaikinSmooth(pts, 0), pts, 'zero iterations is a no-op')
}

// --- one open iteration cuts the corner and keeps endpoints ---
{
  const out = chaikinSmooth([P(0, 0), P(10, 0), P(10, 10)], 1, false)
  assert.strictEqual(out.length, 6, 'open L gains four cut points plus two endpoints')
  assert.deepStrictEqual(out[0], P(0, 0), 'first endpoint preserved')
  assert.deepStrictEqual(out[out.length - 1], P(10, 10), 'last endpoint preserved')
  assert.deepStrictEqual(out[1], P(2.5, 0), 'quarter point of the first segment')
  assert.deepStrictEqual(out[2], P(7.5, 0), 'three-quarter point of the first segment')
}

// --- the original corner point is removed ---
{
  const out = chaikinSmooth([P(0, 0), P(10, 0), P(10, 10)], 1, false)
  const hasCorner = out.some(p => p.x === 10 && p.y === 0)
  assert.strictEqual(hasCorner, false, 'the sharp corner is cut away')
}

// --- closed smoothing doubles the point count per iteration ---
{
  const square = [P(0, 0), P(10, 0), P(10, 10), P(0, 10)]
  const out = chaikinSmooth(square, 1, true)
  assert.strictEqual(out.length, 8, 'closed square yields 2 points per segment')
  const out2 = chaikinSmooth(square, 2, true)
  assert.strictEqual(out2.length, 16, 'two iterations double again')
}

// --- degenerate inputs ---
{
  assert.deepStrictEqual(chaikinSmooth([], 3), [], 'empty stays empty')
  assert.deepStrictEqual(chaikinSmooth([P(5, 5)], 2), [P(5, 5)], 'single point is unchanged')
}

console.log('chaikin smooth: no-op, corner cut with preserved endpoints, closed doubling and degenerate inputs verified.')
