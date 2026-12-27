import assert from 'node:assert'
import { vignettePixels } from '../src/editor/image-ops/vignette'

// A uniform 3x3 buffer, strength 1, centre (1,1): centre unchanged, corner
// fully darkened, edge midpoint halved.',
{
  const buf = new Uint8ClampedArray(36)
  for (let i = 0; i < 36; i += 4) { buf[i] = 100; buf[i + 1] = 100; buf[i + 2] = 100; buf[i + 3] = 255 }
  const out = vignettePixels(buf, 3, 3, 1)!
  assert.strictEqual(out[(1 * 3 + 1) * 4], 100, 'centre unchanged')
  assert.strictEqual(out[0], 0, 'corner darkened to 0')
  assert.strictEqual(out[(0 * 3 + 1) * 4], 50, 'edge midpoint halved')
}
// strength 0 reproduces the source; alpha preserved.',
{
  const buf = new Uint8ClampedArray([100, 100, 100, 255])
  assert.deepStrictEqual(Array.from(vignettePixels(buf, 1, 1, 0)!), [100, 100, 100, 255], 'zero strength identity')
}
// Guards: bad length, non-positive dims.',
assert.strictEqual(vignettePixels(new Uint8ClampedArray([1, 2, 3]), 1, 1, 1), null, 'bad length')
assert.strictEqual(vignettePixels(new Uint8ClampedArray(36), 0, 3, 1), null, 'zero width')
console.log('vignette: centre/corner/edge falloff, zero identity, alpha and guards verified.')
