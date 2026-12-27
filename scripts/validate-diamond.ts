import assert from 'node:assert'
import { diamondPixels } from '../src/editor/image-ops/diamond'

// 9x9 buffer, diamond centred (4,4) with semi-axes 4,4: centre and axis
// endpoint inside; corner outside; zero-width and zero-rx guards.
{
  const out = diamondPixels(9, 9, 4, 4, 4, 4, [255, 0, 0])!
  assert.deepStrictEqual(Array.from(out.slice((4 * 9 + 4) * 4, (4 * 9 + 4) * 4 + 4)), [255, 0, 0, 255], 'centre inside')
  assert.deepStrictEqual(Array.from(out.slice((4 * 9 + 8) * 4, (4 * 9 + 8) * 4 + 4)), [255, 0, 0, 255], 'axis endpoint inside')
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 0], 'corner outside')
  assert.strictEqual(diamondPixels(0, 9, 4, 4, 4, 4, [255, 0, 0]), null, 'zero width')
  assert.strictEqual(diamondPixels(9, 9, 4, 4, 0, 4, [255, 0, 0]), null, 'zero rx')
}
console.log('diamond: centre/axis inside, corner outside and guards verified.')
