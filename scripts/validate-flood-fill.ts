// Headless validation of floodFillMask in src/editor/image-ops/core.ts — the
// Magic Wand / Paint Bucket core. It only reads img.width/height/data, so a
// mock PixelImage suffices. Returns a w*h mask (255 = selected).
import assert from 'node:assert/strict'
import { floodFillMask } from '../src/editor/image-ops/core'

const img = (w: number, h: number, px: number[]) => ({ width: w, height: h, data: new Uint8ClampedArray(px) }) as unknown as import('../src/editor/image-ops/pixel-data').PixelImage
const count = (m: Uint8ClampedArray) => Array.from(m).filter(v => v === 255).length

// A 3x3 with a red left column (x=0) and blue elsewhere.
const columnPx: number[] = []
for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
  const i = (y * 3 + x) * 4
  columnPx[i] = x === 0 ? 255 : 0
  columnPx[i + 3] = 255
}

// Tolerance 0 is an exact color match: the red column is selected.
assert.strictEqual(count(floodFillMask(img(3, 3, columnPx), 0, 0, { tolerance: 0, contiguous: false })), 3, 'exact match fills the red column')

// A large tolerance selects everything.
assert.strictEqual(count(floodFillMask(img(3, 3, columnPx), 0, 0, { tolerance: 255, contiguous: false })), 9, 'tolerance 255 fills all')

// Bounds restrict the region: excluding the red column selects nothing.
assert.strictEqual(count(floodFillMask(img(3, 3, columnPx), 0, 0, { tolerance: 0, contiguous: false }, { x: 1, y: 0, w: 2, h: 3 })), 0, 'bounds exclude the seed color')

// A seed outside the bounds yields an empty mask.
assert.strictEqual(count(floodFillMask(img(3, 3, columnPx), 2, 0, { tolerance: 0, contiguous: false }, { x: 0, y: 0, w: 1, h: 3 })), 0, 'seed outside bounds -> empty')

// Contiguous vs non-contiguous on a disconnected pair: red at (0,0) and (2,2).
{
  const px: number[] = []
  for (let i = 0; i < 36; i += 4) px[i + 3] = 255
  px[0] = 255
  px[(2 * 3 + 2) * 4] = 255
  // Non-contiguous fills both matching pixels regardless of connectivity.
  assert.strictEqual(count(floodFillMask(img(3, 3, px), 0, 0, { tolerance: 0, contiguous: false })), 2, 'non-contiguous fills all matches')
  // Contiguous fills only the seed's 4-connected component.
  assert.strictEqual(count(floodFillMask(img(3, 3, px), 0, 0, { tolerance: 0, contiguous: true })), 1, 'contiguous fills only the connected component')
  // Diagonal connectivity does not bridge a two-pixel gap.
  assert.strictEqual(count(floodFillMask(img(3, 3, px), 0, 0, { tolerance: 0, contiguous: true, diagonal: true })), 1, 'diagonal does not bridge the gap')
}

console.log('image-ops: floodFillMask exact-match tolerance, bounds restriction, seed-outside, and contiguous vs non-contiguous connectivity verified.')