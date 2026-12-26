// Headless validation of growDiskRegion in src/editor/tools/dab-utils.ts — the
// Measure tool's tolerance+disk flood fill. It only reads img.width/height/data,
// so a mock ImageData suffices. Returns {x,y,w,h,data:mask} with 255 per pixel.
import assert from 'node:assert/strict'
import { growDiskRegion } from '../src/editor/tools/dab-utils'

const img = (w: number, h: number, px: number[]) => ({ width: w, height: h, data: new Uint8ClampedArray(px) }) as unknown as ImageData
const red = (n: number) => { const a = new Array(n * n * 4).fill(0); for (let i = 0; i < n * n; i++) { a[i * 4] = 255; a[i * 4 + 3] = 255 } return a }
const count = (m: Uint8ClampedArray) => Array.from(m).filter(v => v === 255).length

// A uniform red 3x3 with a generous disk includes every pixel.
{
  const r = growDiskRegion(img(3, 3, red(3)), 1, 1, 1, null, 0)
  assert.strictEqual(r.w, 3, 'region width')
  assert.strictEqual(r.h, 3, 'region height')
  assert.strictEqual(count(r.data), 9, 'all 3x3 pixels are inside the disk and match')
}

// The disk radius constrains the fill: a small radius clips corners, a large one keeps all.
{
  const small = growDiskRegion(img(5, 5, red(5)), 2, 2, 1, null, 0)
  assert.strictEqual(count(small.data), 13, 'radius 1 (disk r=2) covers 13 of 25 pixels')
  const large = growDiskRegion(img(5, 5, red(5)), 2, 2, 4, null, 0)
  assert.strictEqual(count(large.data), 25, 'radius 4 covers all 25 pixels')
}

// A color reference filters out non-matching pixels (only the red center survives).
{
  const px = new Array(3 * 3 * 4).fill(0)
  px[4 * 4] = 255 // center pixel (index 4) red
  px[4 * 4 + 3] = 255
  const r = growDiskRegion(img(3, 3, px), 1, 1, 1, [255, 0, 0], 0)
  assert.strictEqual(count(r.data), 1, 'only the red center matches the reference')
}

// Tolerance admits near-matching colors (red and near-red across the top row).
{
  const px = new Array(3 * 3 * 4).fill(0)
  px[0] = 255; px[3] = 255 // pixel (0,0) red
  px[4] = 250; px[7] = 255 // pixel (1,0) near-red
  px[8] = 255; px[11] = 255 // pixel (2,0) red
  const r = growDiskRegion(img(3, 3, px), 0, 0, 2, [255, 0, 0], 10)
  assert.strictEqual(count(r.data), 3, 'tolerance admits the near-red pixel')
}

console.log('disk-region: growDiskRegion disk-radius constraint (13 vs 25), color-reference filtering, and tolerance admission verified.')