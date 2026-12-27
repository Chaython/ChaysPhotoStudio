// Headless validation of the foundational pure helpers in
// src/editor/image-ops/core.ts: computeHistogram (per-channel + luma bins,
// alpha<8 skipped), sampleImage (bilinear), and downsampleImage (box average).
// Uses FloatPixelImage buffers to stay DOM-free.
import assert from 'node:assert/strict'
import { computeHistogram, sampleImage, downsampleImage } from '../src/editor/image-ops/core'
import type { FloatPixelImage } from '../src/editor/image-ops/pixel-data'

function fimg(w: number, h: number, px: number[]): FloatPixelImage {
  const data = new Float32Array(w * h * 4)
  for (let p = 0; p < px.length; p++) data[p] = px[p]
  return { width: w, height: h, data, precision: 'float32', dynamicRange: 'sdr' }
}

// computeHistogram bins opaque pixels per channel and by luma; alpha<8 skipped.
{
  const img = fimg(1, 3, [
    255, 0, 0, 255,
    0, 255, 0, 255,
    0, 0, 0, 4,
  ])
  const h = computeHistogram(img)
  assert.strictEqual(h.total, 2, 'only the two opaque pixels count')
  assert.strictEqual(h.r[255], 1, 'red bin 255 counted once')
  assert.strictEqual(h.g[255], 1, 'green bin 255 counted once')
  assert.strictEqual(h.b[0], 2, 'blue bin 0 counted twice')
  assert.strictEqual(h.l[76], 1, 'luma of pure red bins at 76')
  assert.strictEqual(h.l[150], 1, 'luma of pure green bins at 150')
}

// sampleImage bilinear: integer corners are exact; midpoints interpolate.
{
  const img = fimg(2, 2, [100, 100, 100, 255, 200, 200, 200, 255, 50, 50, 50, 255, 150, 150, 150, 255])
  const c00 = sampleImage(img, 0, 0)
  assert.strictEqual(c00[0], 100, 'sample at (0,0) is the top-left pixel')
  const c11 = sampleImage(img, 1, 1)
  assert.strictEqual(c11[0], 150, 'sample at (1,1) is the bottom-right pixel')
  const midX = sampleImage(img, 0.5, 0)
  assert.strictEqual(midX[0], 150, 'sample at (0.5,0) averages the top row to 150')
  const mid = sampleImage(img, 0.5, 0.5)
  assert.strictEqual(mid[0], 125, 'sample at (0.5,0.5) averages all four to 125')
  assert.strictEqual(mid[3], 255, 'alpha interpolates to 255')
}

// downsampleImage box-averages: a 4x4 horizontal gradient halves to 2x2 averages.
{
  const px: number[] = []
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) px.push(x * 50, 0, 0, 255)
  const img = fimg(4, 4, px)
  const out = downsampleImage(img, 2)
  assert.strictEqual(out.width, 2, 'downsample to maxDim 2 gives width 2')
  assert.strictEqual(out.height, 2, 'downsample to maxDim 2 gives height 2')
  assert.strictEqual(out.data[0], 25, 'top-left box averages columns 0-1 to 25')
  assert.strictEqual(out.data[4], 125, 'top-right box averages columns 2-3 to 125')
}

// A uniform image downsamples to itself (box average of equal values).
{
  const px: number[] = []
  for (let i = 0; i < 16; i++) px.push(100, 100, 100, 255)
  const img = fimg(4, 4, px)
  const out = downsampleImage(img, 2)
  assert.strictEqual(out.data[0], 100, 'a uniform image box-averages to the same value')
}

// sampleImage clamps out-of-range coordinates into the image: beyond the
// bottom-right corner samples the last pixel, negatives sample the first.
{
  const img = fimg(2, 2, [100, 100, 100, 255, 200, 200, 200, 255, 50, 50, 50, 255, 150, 150, 150, 255])
  assert.strictEqual(sampleImage(img, 5, 5)[0], 150, 'a sample past the corner clamps to the last pixel')
  assert.strictEqual(sampleImage(img, -1, -1)[0], 100, 'a negative sample clamps to the first pixel')
}

// downsampleImage with maxDim >= the larger dimension has scale >= 1 and returns
// the input image unchanged (same reference, no resample).
{
  const px: number[] = []
  for (let i = 0; i < 16; i++) px.push(100, 100, 100, 255)
  const img = fimg(4, 4, px)
  assert.strictEqual(downsampleImage(img, 10), img, 'a maxDim above the image returns the input unchanged')
}

console.log('Core sampling: computeHistogram bins + alpha skip, sampleImage bilinear, and downsampleImage box average verified.')
