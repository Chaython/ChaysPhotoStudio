import assert from 'node:assert'
import { colorCastPixels } from '../src/editor/image-ops/color-cast'

// RGB offsets are clamped by Uint8ClampedArray, alpha is preserved, a zero
// cast is identity, and empty/bad-length buffers return null.
{
  const src = new Uint8ClampedArray([100, 150, 200, 255, 250, 250, 250, 128])
  const out = colorCastPixels(src, 20, -50, 100)!
  assert.deepStrictEqual(Array.from(out), [120, 100, 255, 255, 255, 200, 255, 128], 'colour cast clamp and alpha preserved')
  const identity = colorCastPixels(src, 0, 0, 0)!
  assert.deepStrictEqual(Array.from(identity), Array.from(src), 'zero cast identity')
  assert.strictEqual(colorCastPixels(new Uint8ClampedArray(0), 1, 2, 3), null, 'empty buffer')
  assert.strictEqual(colorCastPixels(new Uint8ClampedArray([1, 2, 3]), 1, 2, 3), null, 'bad length')
}
console.log('colour cast: RGB clamp, alpha preservation, zero identity and guards verified.')
