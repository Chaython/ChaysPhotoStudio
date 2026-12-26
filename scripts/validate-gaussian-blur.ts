// Headless validation of the gaussian blur helpers in
// src/editor/image-ops/core.ts (gaussianBlurChannel, gaussianBlurImage).
// Pure Float32Array/pixel-buffer math; validate-gaussian.ts covers the
// separate gaussianMaker sampler in interp.ts.
import assert from 'node:assert/strict'
import { gaussianBlurChannel, gaussianBlurImage } from '../src/editor/image-ops/core'

// A uniform buffer is a fixed point of the blur.
assert.deepStrictEqual(Array.from(gaussianBlurChannel(new Float32Array(9).fill(100), 3, 3, 2)), new Array(9).fill(100), 'uniform buffer is a fixed point')

// A radius below 0.5 is the identity (same array returned).
{
  const b = Float32Array.from([1, 2, 3])
  assert.strictEqual(gaussianBlurChannel(b, 3, 1, 0.4), b, 'radius < 0.5 returns the input array')
}

// A single spike spreads across the buffer and conserves total energy.
{
  const s = new Float32Array(9)
  s[4] = 255
  const blurred = gaussianBlurChannel(s, 3, 3, 1)
  const sum = Array.from(blurred).reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(sum - 255) < 1e-3, 'blur conserves the spike energy')
  assert.ok(blurred[4] < 255, 'the center is damped below the original spike')
  assert.ok(blurred[0] > 0, 'energy spreads to the corners')
}

// gaussianBlurImage blurs RGB in place and preserves alpha; radius < 0.5 is a no-op.
{
  const px = new Uint8ClampedArray(16)
  for (let i = 0; i < 4; i++) { px[i * 4] = 255; px[i * 4 + 3] = 255 }
  const img = { width: 2, height: 2, data: px } as unknown as import('../src/editor/image-ops/pixel-data').PixelImage
  gaussianBlurImage(img, 1)
  assert.strictEqual(px[3], 255, 'alpha is preserved')
}
{
  const px2 = Uint8ClampedArray.from([10, 10, 10, 255, 20, 20, 20, 255, 30, 30, 30, 255, 40, 40, 40, 255])
  const img2 = { width: 2, height: 2, data: px2 } as unknown as import('../src/editor/image-ops/pixel-data').PixelImage
  gaussianBlurImage(img2, 0.4)
  assert.deepStrictEqual(Array.from(px2), [10, 10, 10, 255, 20, 20, 20, 255, 30, 30, 30, 255, 40, 40, 40, 255], 'radius < 0.5 leaves the image untouched')
}

console.log('image-ops: gaussianBlurChannel fixed point/identity/energy-conserving spread and gaussianBlurImage alpha preservation + no-op verified.')