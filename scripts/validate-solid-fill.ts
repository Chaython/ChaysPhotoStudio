import assert from 'node:assert'
import { solidFillPixels } from '../src/editor/image-ops/solid-fill'

// A 2x2 fill is uniformly the colour at alpha 255.',
{
  const out = solidFillPixels(2, 2, [10, 20, 30])!
  assert.strictEqual(out.length, 16, '2x2x4 output')
  for (let i = 0; i < 16; i += 4) {
    assert.deepStrictEqual(Array.from(out.slice(i, i + 4)), [10, 20, 30, 255], 'uniform fill')
  }
}
// Alpha is applied and clamped.',
{
  const out = solidFillPixels(1, 1, [5, 5, 5], 128)!
  assert.deepStrictEqual(Array.from(out), [5, 5, 5, 128], 'alpha applied')
  const clamped = solidFillPixels(1, 1, [5, 5, 5], 999)!
  assert.strictEqual(clamped[3], 255, 'alpha clamped high')
}
// Guards: zero dims.',
assert.strictEqual(solidFillPixels(0, 2, [0, 0, 0]), null, 'zero width')
assert.strictEqual(solidFillPixels(2, 0, [0, 0, 0]), null, 'zero height')
console.log('solid fill: uniform colour, alpha application/clamping and dimension guards verified.')
