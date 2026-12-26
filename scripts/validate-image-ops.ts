// Headless validation of the pure image-processing helpers in
// src/editor/image-ops/core.ts (otsuThreshold, convolve3x3, computeHistogram).
import assert from 'node:assert/strict'
import { otsuThreshold, convolve3x3, computeHistogram } from '../src/editor/image-ops/core'
import type { PixelImage } from '../src/editor/image-ops/pixel-data'

const mk = (width: number, height: number, data: Uint8ClampedArray): PixelImage => ({ width, height, data }) as unknown as PixelImage

// otsuThreshold separates a bimodal histogram at the lower mode.
{
  const hist = new Uint32Array(256)
  hist[50] = 100
  hist[150] = 100
  assert.strictEqual(otsuThreshold(hist, 200), 50, 'otsu picks the lower mode of a bimodal histogram')
}

// A uniform histogram has no separation and returns the default 128.
assert.strictEqual(otsuThreshold(new Uint32Array(256), 0), 128, 'otsu on an empty histogram is 128')

// convolve3x3 with a 3x3 box kernel (divisor 9) spreads a single bright pixel.
{
  const img = mk(3, 3, new Uint8ClampedArray(36))
  ;(img.data as Uint8ClampedArray)[16] = 255 // centre pixel red
  convolve3x3(img, [1, 1, 1, 1, 1, 1, 1, 1, 1], 9)
  assert.strictEqual(img.data[16], 28, 'centre is 255/9 ~ 28 after box blur')
  assert.strictEqual(img.data[0], 28, 'corner also receives the spread')
}

// An identity kernel leaves the image unchanged.
{
  const img = mk(2, 2, new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]))
  const before = Array.from(img.data)
  convolve3x3(img, [0, 0, 0, 0, 1, 0, 0, 0, 0])
  assert.deepStrictEqual(Array.from(img.data), before, 'identity kernel is a no-op')
}

// computeHistogram counts per-channel bins and total visible pixels.
{
  const img = mk(2, 2, new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]))
  const h = computeHistogram(img)
  assert.strictEqual(h.total, 4, 'four visible pixels')
  assert.strictEqual(h.r[255], 2, 'red and white both hit the r=255 bin')
  assert.strictEqual(h.g[255], 2, 'green and white both hit the g=255 bin')
}

console.log('image-ops: otsuThreshold (bimodal + empty default), convolve3x3 (box blur spread, identity no-op), computeHistogram (channel bins + total) verified.')