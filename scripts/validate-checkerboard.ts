import assert from 'node:assert'
import { checkerboardPixels } from '../src/editor/image-ops/checkerboard'

// 2x2 with cell 1: (0,0)=a, (1,0)=b, (0,1)=b, (1,1)=a.',
{
  const out = checkerboardPixels(2, 2, 1, [0, 0, 0], [255, 255, 255])!
  assert.strictEqual(out[0], 0, 'top-left a')
  assert.strictEqual(out[4], 255, 'top-right b')
  assert.strictEqual(out[8], 255, 'bottom-left b')
  assert.strictEqual(out[12], 0, 'bottom-right a')
}
// A 2x2 cell fill: whole top-left cell is a.',
{
  const out = checkerboardPixels(4, 4, 2, [10, 20, 30], [200, 100, 50])!
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [10, 20, 30, 255], 'cell colour')
}
// Guards: zero cell, zero width.',
assert.strictEqual(checkerboardPixels(2, 2, 0, [0, 0, 0], [255, 255, 255]), null, 'zero cell')
assert.strictEqual(checkerboardPixels(0, 2, 1, [0, 0, 0], [255, 255, 255]), null, 'zero width')
console.log('checkerboard: parity alternation, cell fill, dimension guards verified.')
