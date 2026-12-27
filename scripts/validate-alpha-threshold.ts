import assert from 'node:assert'
import { alphaThresholdPixels } from '../src/editor/image-ops/alpha-threshold'

// Below-threshold alpha becomes 0, at/above-threshold alpha becomes 255,
// RGB is preserved, and empty/bad-length buffers return null.
{
  const src = new Uint8ClampedArray([
    10, 20, 30, 100,
    50, 60, 70, 128,
    80, 90, 100, 200,
  ])
  const out = alphaThresholdPixels(src, 128)!
  assert.deepStrictEqual(Array.from(out), [
    10, 20, 30, 0,
    50, 60, 70, 255,
    80, 90, 100, 255,
  ], 'alpha threshold RGB preserved')
  assert.strictEqual(alphaThresholdPixels(new Uint8ClampedArray(0), 128), null, 'empty buffer')
  assert.strictEqual(alphaThresholdPixels(new Uint8ClampedArray([1, 2, 3]), 128), null, 'bad length')
}
console.log('alpha threshold: RGB preserved, alpha binarised and guards verified.')
