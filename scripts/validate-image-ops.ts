// Headless validation of the pure image-processing helpers in
// src/editor/image-ops/core.ts (otsuThreshold, convolve3x3, computeHistogram).
import assert from 'node:assert/strict'
import { otsuThreshold, convolve3x3, computeHistogram } from '../src/editor/image-ops/core'
import type { PixelImage } from '../src/editor/image-ops/pixel-data'
import { histBin, isFloatPixelImage, isSceneLinearHdr, pixelChannelCeiling } from '../src/editor/image-ops/pixel-data'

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
// A single-bin histogram breaks at wF === 0 before any update, so the default 128
// is returned regardless of which bin holds the mass.
{
  const low = new Uint32Array(256); low[0] = 100
  assert.strictEqual(otsuThreshold(low, 100), 128, 'a single bin at 0 falls through to the default')
  const high = new Uint32Array(256); high[255] = 100
  assert.strictEqual(otsuThreshold(high, 100), 128, 'a single bin at 255 falls through to the default')
}

// A trimodal histogram (peaks at 20/128/240) maximises the between-class
// variance at the middle mode.
{
  const tri = new Uint32Array(256); tri[20] = 60; tri[128] = 60; tri[240] = 60
  assert.strictEqual(otsuThreshold(tri, 180), 128, 'a trimodal histogram thresholds at the middle mode')
}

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

// convolve3x3 applies the offset after dividing, clamped to 0..255.
{
  const img = mk(1, 1, new Uint8ClampedArray([100, 100, 100, 255]))
  convolve3x3(img, [0, 0, 0, 0, 1, 0, 0, 0, 0], 1, 10)
  assert.strictEqual(img.data[0], 110, 'the offset shifts the identity kernel result up')
  const img2 = mk(1, 1, new Uint8ClampedArray([250, 250, 250, 255]))
  convolve3x3(img2, [0, 0, 0, 0, 1, 0, 0, 0, 0], 1, 10)
  assert.strictEqual(img2.data[0], 255, 'the offset clamps above white')
}

// computeHistogram counts per-channel bins and total visible pixels.
{
  const img = mk(2, 2, new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]))
  const h = computeHistogram(img)
  assert.strictEqual(h.total, 4, 'four visible pixels')
  assert.strictEqual(h.r[255], 2, 'red and white both hit the r=255 bin')
  assert.strictEqual(h.g[255], 2, 'green and white both hit the g=255 bin')
}

// computeHistogram skips near-transparent pixels (alpha < 8) entirely.
{
  const h = computeHistogram(mk(1, 2, new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 3])))
  assert.strictEqual(h.total, 1, 'a near-transparent pixel is not counted')
  assert.strictEqual(h.r[255], 1, 'the visible red pixel is counted')
  assert.strictEqual(h.g[255], 0, 'the transparent green pixel is skipped')
}

// histBin clamps a fractional 0..255 sample to an integer bin.
assert.strictEqual(histBin(0), 0, 'histBin(0)')
assert.strictEqual(histBin(255), 255, 'histBin(255)')
assert.strictEqual(histBin(-5), 0, 'histBin clamps low')
assert.strictEqual(histBin(300), 255, 'histBin clamps high')
assert.strictEqual(histBin(127.6), 128, 'histBin rounds')

// Precision predicates distinguish float buffers and scene-linear HDR.
assert.strictEqual(isFloatPixelImage(mk(1, 1, new Uint8ClampedArray(4))), false, 'byte buffer is not float')
assert.strictEqual(isFloatPixelImage({ width: 1, height: 1, data: new Float32Array(4), precision: 'float32' } as PixelImage), true, 'float buffer is float')
const sceneLinear = { width: 1, height: 1, data: new Float32Array(4), precision: 'float32', dynamicRange: 'scene-linear' } as PixelImage
const sdr = { width: 1, height: 1, data: new Float32Array(4), precision: 'float32', dynamicRange: 'sdr' } as PixelImage
assert.strictEqual(isSceneLinearHdr(sceneLinear), true, 'scene-linear float is HDR')
assert.strictEqual(isSceneLinearHdr(sdr), false, 'sdr float is not HDR')
assert.strictEqual(isSceneLinearHdr(mk(1, 1, new Uint8ClampedArray(4))), false, 'byte buffer is not HDR')

// pixelChannelCeiling lifts the bound above SDR white only for scene-linear HDR.
assert.strictEqual(pixelChannelCeiling(sceneLinear), Number.POSITIVE_INFINITY, 'scene-linear ceiling is infinite')
assert.strictEqual(pixelChannelCeiling(sdr), 255, 'sdr ceiling is 255')
assert.strictEqual(pixelChannelCeiling(mk(1, 1, new Uint8ClampedArray(4))), 255, 'byte ceiling is 255')

console.log('image-ops: otsuThreshold (bimodal + empty default), convolve3x3 (box blur spread, identity no-op), computeHistogram (channel bins + total), histBin, isFloatPixelImage, isSceneLinearHdr, pixelChannelCeiling verified.')