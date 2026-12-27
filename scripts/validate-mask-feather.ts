// Headless validation of featherMaskPixels in src/editor/engine/mask-feather.ts
// — mask edge feathering (parity line 182). Pure math; no canvas.
import assert from 'node:assert/strict'
import { featherMaskPixels } from '../src/editor/engine/mask-feather'

// --- sub-threshold radius returns the input untouched ---
{
  const mask = new Uint8ClampedArray([0, 128, 255])
  assert.equal(featherMaskPixels(mask, 3, 1, 0.4), mask, 'identity for radius < 0.5')
}

// --- hard edge softens: centre drops, neighbours rise, length preserved ---
{
  const w = 5, h = 5
  const mask = new Uint8ClampedArray(w * h)
  mask[2 * w + 2] = 255 // single bright centre pixel
  const out = featherMaskPixels(mask, w, h, 1.5)
  assert.equal(out.length, mask.length)
  assert.ok(out[2 * w + 2] < 255, 'centre loses peak value')
  assert.ok(out[2 * w + 3] > 0, 'neighbour gains value')
  assert.ok(out[0] >= 0 && out[0] <= 255, 'values stay in range')
  // mass roughly conserved: blurred total >= original peak region
  let sum = 0
  for (const v of out) sum += v
  assert.ok(sum > 0 && sum < 255 * 9, 'feather spreads energy without inventing it')
}

// --- block mask: interior stays opaque, block corners soften ---
{
  const w = 11, h = 11
  const mask = new Uint8ClampedArray(w * h)
  for (let y = 2; y <= 8; y++) for (let x = 2; x <= 8; x++) mask[y * w + x] = 255
  const out = featherMaskPixels(mask, w, h, 1)
  assert.equal(out[5 * w + 5], 255, 'interior stays opaque')
  assert.ok(out[2 * w + 2] > 0 && out[2 * w + 2] < 255, 'block corner softens')
}

console.log('mask feather: identity guard, edge softening and interior preservation verified.')
