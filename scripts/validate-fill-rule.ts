// Headless validation of pointInPath in src/editor/engine/fill-rule.ts — parity
// line 182 (vector masks: holes, self-intersections, compound paths). Pure ray-cast
// winding/parity over subpaths; no canvas. Holes are additional subpaths.
import assert from 'node:assert/strict'
import { pointInPath } from '../src/editor/engine/fill-rule'

const P = (x: number, y: number) => ({ x, y })
const outer = [P(0, 0), P(10, 0), P(10, 10), P(0, 10)]
const hole = [P(3, 3), P(3, 7), P(7, 7), P(7, 3)]

// --- simple convex square ---
assert.strictEqual(pointInPath([outer], 5, 5), true, 'center is inside (nonzero)')
assert.strictEqual(pointInPath([outer], 5, 5, 'evenodd'), true, 'center is inside (evenodd)')
assert.strictEqual(pointInPath([outer], 12, 5), false, 'outside to the right')
assert.strictEqual(pointInPath([outer], -1, -1), false, 'outside the corner')

// --- compound path with a hole: the hole cancels winding / flips parity ---
assert.strictEqual(pointInPath([outer, hole], 5, 5), false, 'point inside the hole is outside (nonzero)')
assert.strictEqual(pointInPath([outer, hole], 5, 5, 'evenodd'), false, 'point inside the hole is outside (evenodd)')
assert.strictEqual(pointInPath([outer, hole], 1, 5), true, 'point in the ring stays inside (nonzero)')
assert.strictEqual(pointInPath([outer, hole], 1, 5, 'evenodd'), true, 'point in the ring stays inside (evenodd)')

// --- overlapping subpaths: nonzero keeps the overlap, even-odd cancels it ---
const a = [P(0, 0), P(4, 0), P(4, 4), P(0, 4)]
const b = [P(2, 2), P(6, 2), P(6, 6), P(2, 6)]
assert.strictEqual(pointInPath([a, b], 3, 3), true, 'overlap stays filled under nonzero')
assert.strictEqual(pointInPath([a, b], 3, 3, 'evenodd'), false, 'overlap cancels under even-odd')
assert.strictEqual(pointInPath([a, b], 1, 1), true, 'A-only region is inside under both rules')
assert.strictEqual(pointInPath([a, b], 1, 1, 'evenodd'), true, 'A-only region is inside under even-odd')
assert.strictEqual(pointInPath([a, b], 5, 5), true, 'B-only region is inside under both rules')
assert.strictEqual(pointInPath([a, b], 5, 5, 'evenodd'), true, 'B-only region is inside under even-odd')

// --- degenerate subpaths (< 2 points) are ignored ---
assert.strictEqual(pointInPath([a, [P(9, 9)]], 1, 1), true, 'a lone point does not disturb the result')

console.log('fill rule: convex containment, hole cancellation, nonzero vs even-odd overlap and degenerate subpaths verified.')
