import assert from 'node:assert'
import { sharpenPixels } from '../src/editor/image-ops/sharpen'

// Amount 0 reproduces the source exactly.',
const src = new Uint8ClampedArray([10, 200, 30, 255, 40, 50, 60, 255])
assert.deepStrictEqual(Array.from(sharpenPixels(src, 2, 1, 0)!), Array.from(src), 'amount 0 identity')
// A uniform field is unchanged (zero difference from its blur).',
const uniform = new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 255])
assert.deepStrictEqual(Array.from(sharpenPixels(uniform, 2, 1, 1)!), Array.from(uniform), 'uniform invariant')
// A lone centre pixel is amplified by the unsharp formula (100 + (100-100/9)).',
{
  const buf = new Uint8ClampedArray(36)
  buf[4 * 4] = 100; buf[4 * 4 + 1] = 100; buf[4 * 4 + 2] = 100; buf[4 * 4 + 3] = 255
  const out = sharpenPixels(buf, 3, 3, 1)!
  assert.deepStrictEqual(Array.from(out.slice(16, 20)), [189, 189, 189, 255], 'centre amplified')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'neighbour clamped (alpha untouched)')
}
// Guards: non-positive dims and short buffer.',
assert.strictEqual(sharpenPixels(new Uint8ClampedArray(36), 0, 3, 1), null, 'zero width')
assert.strictEqual(sharpenPixels(new Uint8ClampedArray(4), 3, 3, 1), null, 'short buffer')
console.log('sharpen: amount-0 identity, uniform invariance, unsharp amplification and guards verified.')
