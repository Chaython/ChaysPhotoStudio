import assert from 'node:assert'
import { retimeDurations } from '../src/editor/engine/animation-retime'

// Proportional scaling: [100,200,300] (total 600) to 1200 doubles exactly.
{
  const out = retimeDurations([100, 200, 300], 1200)!
  assert.deepStrictEqual(out, [200, 400, 600], 'proportional doubling')
  assert.strictEqual(out.reduce((s, d) => s + d, 0), 1200, 'sum invariant')
}
// Rounding remainder: three equal frames to 100ms sum to exactly 100.
{
  const out = retimeDurations([100, 100, 100], 100)!
  assert.strictEqual(out.reduce((s, d) => s + d, 0), 100, 'exact sum after rounding')
  assert.ok(out.every(d => d > 0), 'no zero-length frames')
}
// Single frame absorbs the whole target.
assert.deepStrictEqual(retimeDurations([250], 900), [900], 'single frame')
// Guards: empty, zero total, non-positive target.
assert.strictEqual(retimeDurations([], 100), null, 'empty list')
assert.strictEqual(retimeDurations([0, 0], 100), null, 'zero total')
assert.strictEqual(retimeDurations([100], 0), null, 'zero target')
console.log('animation retiming: proportional scaling, rounding sum invariant, single frame and guards verified.')
