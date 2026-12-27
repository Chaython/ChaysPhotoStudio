import assert from 'node:assert'
import { radialGradientPixels } from '../src/editor/image-ops/radial-gradient'

// Centre pixel is the centre colour; a pixel at the radius is the edge.',
{
  const out = radialGradientPixels(3, 3, 1, 1, 2, [0, 0, 0], [255, 255, 255])!
  // centre (1,1): t=0 -> black; (2,1) distance 1 -> t=0.5 -> 128
  assert.strictEqual(out[(1 * 3 + 1) * 4], 0, 'centre black')
  assert.strictEqual(out[(1 * 3 + 2) * 4], 128, 'mid radius grey')
  // (0,1) distance 1 -> 128; corner (0,0) distance sqrt2 -> t=sqrt2/2
  assert.strictEqual(out[(0 * 3 + 0) * 4], Math.round(255 * Math.sqrt(2) / 2), 'corner diagonal')
}
// Guards: non-positive radius, zero dims.',
assert.strictEqual(radialGradientPixels(3, 3, 1, 1, 0, [0, 0, 0], [255, 255, 255]), null, 'zero radius')
assert.strictEqual(radialGradientPixels(0, 3, 0, 0, 2, [0, 0, 0], [255, 255, 255]), null, 'zero width')
console.log('radial gradient: centre/edge span, mid and corner distances, dimension guards verified.')
