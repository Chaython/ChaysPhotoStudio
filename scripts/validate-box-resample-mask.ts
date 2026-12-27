// Headless validation of boxResampleMask — the box-average single-channel mask
// resampler used by Content-Aware Scale's working-resolution cap and dialog
// previews (src/editor/image-ops/seam-carve.ts). Pure function, deterministic.
import assert from 'node:assert/strict'
import { boxResampleMask } from '../src/editor/image-ops/seam-carve'

// Identity: same dimensions returns the input mask by reference (no copy).
{
  const m = new Uint8Array([1, 2, 3, 4])
  assert.strictEqual(boxResampleMask(m, 2, 2, 2, 2), m, 'identity resample returns the same reference')
}

// Downscale 2x2 -> 1x1: the single output is the average of all four cells.
{
  const m = new Uint8Array([10, 20, 30, 40])
  const out = boxResampleMask(m, 2, 2, 1, 1)
  assert.strictEqual(out.length, 1, 'downscale yields one cell')
  assert.strictEqual(out[0], 25, 'downscale averages the four cells ((10+20+30+40)/4)')
}

// Downscale with rounding: average 127.5 rounds to 128.
{
  const m = new Uint8Array([0, 85, 170, 255])
  const out = boxResampleMask(m, 2, 2, 1, 1)
  assert.strictEqual(out[0], 128, 'average 127.5 rounds to 128')
}

// Upscale 1x1 -> 2x2: every output cell maps back to the single source cell.
{
  const m = new Uint8Array([100])
  const out = boxResampleMask(m, 1, 1, 2, 2)
  assert.strictEqual(out.length, 4, 'upscale yields four cells')
  assert.deepEqual(Array.from(out), [100, 100, 100, 100], 'every upscaled cell equals the source value')
}

// Non-square downscale 4x1 -> 2x1: each output averages two adjacent cells.
{
  const m = new Uint8Array([0, 100, 200, 255])
  const out = boxResampleMask(m, 4, 1, 2, 1)
  assert.deepEqual(Array.from(out), [50, 228], 'each output cell averages its two source cells')
}

// Non-integer upscale 2x2 -> 3x3: each output cell averages its source box (nearest-box mapping).
{
  const out = boxResampleMask(new Uint8Array([10, 20, 30, 40]), 2, 2, 3, 3)
  assert.deepEqual(Array.from(out), [10, 10, 20, 10, 10, 20, 30, 30, 40], 'a 2x2->3x3 upscale maps each cell to its source box')
}

// A full 3x3 -> 1x1 downscale averages all nine cells; axis-only resamples average their row/column.
{
  assert.strictEqual(boxResampleMask(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), 3, 3, 1, 1)[0], 5, 'a 3x3->1x1 downscale averages all nine cells')
  assert.strictEqual(boxResampleMask(new Uint8Array([0, 100, 200, 255]), 4, 1, 1, 1)[0], 139, 'a horizontal-only resample averages the row (138.75 -> 139)')
  assert.strictEqual(boxResampleMask(new Uint8Array([0, 10, 20, 30]), 1, 4, 1, 1)[0], 15, 'a vertical-only resample averages the column')
}

console.log('Box-resample mask: identity, downscale average/rounding, upscale, and non-square resample verified.')
