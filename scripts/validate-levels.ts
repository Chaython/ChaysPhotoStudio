import assert from 'node:assert'
import { levelsPixels } from '../src/editor/image-ops/levels'

// Full-range levels with gamma 1 are the identity.',
assert.deepStrictEqual(Array.from(levelsPixels(new Uint8ClampedArray([100, 100, 100, 255]), { black: 0, white: 255, gamma: 1 })!), [100, 100, 100, 255], 'identity')
// A narrow white point clips high values and stretches the rest.',
{
  const out = levelsPixels(new Uint8ClampedArray([100, 200, 0, 255]), { black: 0, white: 128, gamma: 1 })!
  assert.strictEqual(out[0], 199, '100 stretched to 199')
  assert.strictEqual(out[1], 255, '200 clipped to white')
  assert.strictEqual(out[2], 0, 'black stays black')
}
// Gamma 2 (invGamma 0.5) brightens the midpoint.',
assert.deepStrictEqual(Array.from(levelsPixels(new Uint8ClampedArray([128, 128, 128, 255]), { black: 0, white: 255, gamma: 2 })!), [181, 181, 181, 255], 'gamma brightens')
// Guards: empty, bad length, and a non-positive range.',
assert.strictEqual(levelsPixels(new Uint8ClampedArray(), { black: 0, white: 255, gamma: 1 }), null, 'empty')
assert.strictEqual(levelsPixels(new Uint8ClampedArray([1, 2, 3]), { black: 0, white: 255, gamma: 1 }), null, 'bad length')
assert.strictEqual(levelsPixels(new Uint8ClampedArray([10, 10, 10, 255]), { black: 200, white: 100, gamma: 1 }), null, 'inverted range')
console.log('levels: identity, white-point clip/stretch, gamma brighten, range and length guards verified.')
