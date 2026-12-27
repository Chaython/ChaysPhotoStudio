import assert from 'node:assert'
import { addNoisePixels } from '../src/editor/image-ops/add-noise'

// amount 0 reproduces the source; alpha preserved.',
{
  const src = new Uint8ClampedArray([100, 150, 200, 255])
  assert.deepStrictEqual(Array.from(addNoisePixels(src, 0, 1)!), [100, 150, 200, 255], 'zero amount identity')
}
// Determinism: the same seed yields identical output.',
{
  const src = new Uint8ClampedArray([100, 100, 100, 255])
  const a = addNoisePixels(src, 40, 7)!
  const b = addNoisePixels(src, 40, 7)!
  assert.deepStrictEqual(Array.from(a), Array.from(b), 'same seed deterministic')
  // noise stays within +/- amount',
  assert.ok(Math.abs(a[0] - 100) <= 40, 'noise within amount')
  assert.strictEqual(a[3], 255, 'alpha preserved')
}
// Guards: empty, bad length.',
assert.strictEqual(addNoisePixels(new Uint8ClampedArray(), 10, 1), null, 'empty')
assert.strictEqual(addNoisePixels(new Uint8ClampedArray([1, 2, 3]), 10, 1), null, 'bad length')
console.log('add noise: zero identity, seed determinism, amplitude bound, alpha and guards verified.')
