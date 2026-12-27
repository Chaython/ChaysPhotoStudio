import assert from 'node:assert'
import { linePixels } from '../src/editor/image-ops/line-draw'

// A horizontal line stamps every column.',
{
  const out = linePixels(4, 1, 0, 0, 3, 0, [255, 0, 0])!
  for (let x = 0; x < 4; x++) {
    assert.deepStrictEqual(Array.from(out.slice(x * 4, x * 4 + 4)), [255, 0, 0, 255], `column ${x}`)
  }
}
// A diagonal line stamps only the diagonal pixels.',
{
  const out = linePixels(3, 3, 0, 0, 2, 2, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice((1 * 3 + 1) * 4, (1 * 3 + 1) * 4 + 4)), [255, 0, 0, 255], 'diagonal mid')
  assert.deepStrictEqual(Array.from(out.slice((0 * 3 + 1) * 4, (0 * 3 + 1) * 4 + 4)), [0, 0, 0, 0], 'off-diagonal transparent')
}
// Guards: zero dims.',
assert.strictEqual(linePixels(0, 3, 0, 0, 1, 1, [0, 0, 0]), null, 'zero width')
assert.strictEqual(linePixels(3, 0, 0, 0, 1, 1, [0, 0, 0]), null, 'zero height')
console.log('line draw: horizontal span, diagonal pixels, off-line transparency and guards verified.')
