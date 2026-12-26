// Headless validation of the mask morphology helpers in
// src/editor/image-ops/core.ts (dilateMask, erodeMask, shiftMask). Pure
// separable min/max filters over Uint8ClampedArray alpha masks.
import assert from 'node:assert/strict'
import { dilateMask, erodeMask, shiftMask } from '../src/editor/image-ops/core'

const mk = (n: number, set: number[] = []) => {
  const a = new Uint8ClampedArray(n)
  for (const i of set) a[i] = 255
  return a
}

// Dilate is a max filter: one bright pixel at r=1 floods its whole neighbourhood.
assert.deepStrictEqual(Array.from(dilateMask(mk(9, [4]), 3, 3, 1)), new Array(9).fill(255), 'dilate r1 floods a single pixel')

// Erode is a min filter: an isolated bright pixel disappears entirely.
assert.deepStrictEqual(Array.from(erodeMask(mk(9, [4]), 3, 3, 1)), new Array(9).fill(0), 'erode r1 removes an isolated pixel')

// A radius below 1 is the identity (same array returned).
{
  const a = mk(9, [4])
  assert.strictEqual(erodeMask(a, 3, 3, 0), a, 'erode r0 returns the input array')
  assert.strictEqual(dilateMask(a, 3, 3, 0), a, 'dilate r0 returns the input array')
}

// Uniform masks are fixed points of both operations.
assert.deepStrictEqual(Array.from(dilateMask(mk(9).fill(255), 3, 3, 1)), new Array(9).fill(255), 'all-255 dilate is a fixed point')
assert.deepStrictEqual(Array.from(erodeMask(mk(9), 3, 3, 1)), new Array(9).fill(0), 'all-0 erode is a fixed point')

// shiftMask dispatches: 0 is identity, positive dilates, negative erodes.
{
  const a = mk(9, [4])
  assert.strictEqual(shiftMask(a, 3, 3, 0), a, 'shift 0 is identity')
  assert.deepStrictEqual(Array.from(shiftMask(a, 3, 3, 1)), Array.from(dilateMask(a, 3, 3, 1)), 'shift +1 matches dilate')
  assert.deepStrictEqual(Array.from(shiftMask(a, 3, 3, -1)), Array.from(erodeMask(a, 3, 3, 1)), 'shift -1 matches erode')
}

console.log('image-ops: dilateMask/erodeMask separable morphology (flood, isolate, identity, fixed points) and shiftMask dispatch verified.')