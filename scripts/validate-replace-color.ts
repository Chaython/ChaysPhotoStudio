import assert from 'node:assert'
import { replaceColorPixels } from '../src/editor/image-ops/replace-color'

// Red becomes blue; green is untouched; alpha preserved.',
{
  const buf = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128])
  const { pixels, replaced } = replaceColorPixels(buf, { from: [255, 0, 0], to: [0, 0, 255], tolerance: 32 })!
  assert.deepStrictEqual(Array.from(pixels.slice(0, 4)), [0, 0, 255, 255], 'red replaced, alpha kept')
  assert.deepStrictEqual(Array.from(pixels.slice(4, 8)), [0, 255, 0, 128], 'green untouched')
  assert.strictEqual(replaced, 1, 'one replacement')
}
// Tolerance boundary: within tol matches, beyond does not.',
{
  const buf = new Uint8ClampedArray([255, 30, 0, 255, 255, 40, 0, 255])
  const { replaced } = replaceColorPixels(buf, { from: [255, 0, 0], to: [0, 0, 255], tolerance: 32 })!
  assert.strictEqual(replaced, 1, 'only the within-tolerance pixel matches')
}
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(replaceColorPixels(new Uint8ClampedArray(), { from: [0, 0, 0], to: [1, 1, 1] }), null, 'empty')
assert.strictEqual(replaceColorPixels(new Uint8ClampedArray([1, 2, 3]), { from: [0, 0, 0], to: [1, 1, 1] }), null, 'bad length')
console.log('replace color: tolerance matching, alpha preservation, boundary and guards verified.')
