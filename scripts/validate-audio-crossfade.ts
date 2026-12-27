import assert from 'node:assert'
import { crossfadeSamples } from '../src/editor/engine/audio-crossfade'

// Linear crossfade: A fades out, B fades in over the overlap region.
{
  const a = [1, 1, 1, 1], b = [0, 0, 0, 0]
  const out = crossfadeSamples(a, b, 2, 'linear')
  assert.strictEqual(out.length, 6, 'length = a + b - overlap')
  assert.deepStrictEqual(out, [1, 1, 1, 0.5, 0, 0], 'linear blend')
}
// Equal-power crossfade at the midpoint sums to sqrt(2) (constant power).
{
  const a = [1, 1], b = [1, 1]
  const out = crossfadeSamples(a, b, 2, 'equal-power')
  assert.strictEqual(out.length, 2, 'two-sample overlap')
  assert.ok(Math.abs(out[0] - 1) < 1e-9, 't=0 keeps A')
  assert.ok(Math.abs(out[1] - Math.SQRT2) < 1e-9, 't=0.5 equal-power sum')
}
// Guards: empty sides, zero overlap, overlap clamping.
assert.deepStrictEqual(crossfadeSamples([], [1, 2], 2), [1, 2], 'empty A returns B')
assert.deepStrictEqual(crossfadeSamples([1, 2], [], 2), [1, 2], 'empty B returns A')
assert.deepStrictEqual(crossfadeSamples([1, 2, 3], [4, 5], 0), [1, 2, 3], 'zero overlap returns A')
{
  const out = crossfadeSamples([1, 1, 1], [0, 0], 5, 'linear')
  assert.strictEqual(out.length, 3, 'overlap clamps to shorter buffer')
}
console.log('audio crossfade: linear/equal-power blending, length, guards and clamping verified.')
