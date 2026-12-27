import assert from 'node:assert'
import { curvesPixels, applyCurves } from '../src/editor/image-ops/curves'

// An identity LUT leaves the buffer unchanged; alpha preserved.',
{
  const identity = new Uint8ClampedArray(256)
  for (let v = 0; v < 256; v++) identity[v] = v
  assert.deepStrictEqual(Array.from(curvesPixels(new Uint8ClampedArray([10, 20, 30, 128]), identity)!), [10, 20, 30, 128], 'identity LUT')
}
// applyCurves with the two diagonal points is linear; a midpoint is unchanged.',
assert.deepStrictEqual(Array.from(applyCurves(new Uint8ClampedArray([100, 100, 100, 255]), [{ x: 0, y: 0 }, { x: 255, y: 255 }])!), [100, 100, 100, 255], 'linear curves')
// Guards: bad LUT length, insufficient points, empty and bad buffer length.',
assert.strictEqual(curvesPixels(new Uint8ClampedArray([1, 2, 3, 4]), new Uint8ClampedArray(255)), null, 'bad LUT length')
assert.strictEqual(applyCurves(new Uint8ClampedArray([1, 2, 3, 4]), [{ x: 0, y: 0 }]), null, 'insufficient points')
assert.strictEqual(curvesPixels(new Uint8ClampedArray(), new Uint8ClampedArray(256)), null, 'empty')
assert.strictEqual(curvesPixels(new Uint8ClampedArray([1, 2, 3]), new Uint8ClampedArray(256)), null, 'bad length')
console.log('curves: identity LUT, linear applyCurves, LUT/point/buffer guards verified.')
