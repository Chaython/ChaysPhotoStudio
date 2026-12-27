import assert from 'node:assert'
import { dilateMask, erodeMask } from '../src/editor/image-ops/morphology'

// 5x5 mask with a single set pixel at (2,2); dilate r=1 grows a 3x3 block.
{
  const mask = new Uint8Array(25)
  mask[2 * 5 + 2] = 255
  const out = dilateMask(mask, 5, 5, 1)!
  let set = 0
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) if (out[y * 5 + x] === 255) set++
  assert.strictEqual(set, 9, '3x3 block grown')
  assert.strictEqual(out[0], 0, 'corner untouched')
}
// Erode r=1 of a 3x3 block leaves only its centre pixel.',
{
  const mask = new Uint8Array(25)
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) mask[y * 5 + x] = 255
  const out = erodeMask(mask, 5, 5, 1)!
  let set = 0
  for (let i = 0; i < 25; i++) if (out[i] === 255) set++
  assert.strictEqual(set, 1, 'only centre survives erosion')
  assert.strictEqual(out[2 * 5 + 2], 255, 'centre kept')
}
// Radius 0 is the identity; guards reject bad dims/short masks.',
assert.deepStrictEqual(Array.from(dilateMask(new Uint8Array([0, 255, 0]), 3, 1, 0)!), [0, 255, 0], 'radius 0 identity')
assert.strictEqual(dilateMask(new Uint8Array(9), 0, 3, 1), null, 'zero width')
assert.strictEqual(erodeMask(new Uint8Array(4), 3, 3, 1), null, 'short mask')
console.log('morphology: dilate growth, erode shrink, radius-0 identity and guards verified.')
