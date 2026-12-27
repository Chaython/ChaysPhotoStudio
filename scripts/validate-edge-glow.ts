import assert from 'node:assert'
import { sobelEdgeMagnitude, boxBlurMask, applyEdgeGlow } from '../src/editor/image-ops/edge-glow'

// 5x5 dark image with a bright 3x3 square in the middle.
const w = 5, h = 5
const pixels = new Float32Array(w * h * 4)
for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) {
  const i = (y * w + x) * 4
  pixels[i] = 1; pixels[i + 1] = 1; pixels[i + 2] = 1; pixels[i + 3] = 1
}
// Sobel: interior of the square is flat (zero), the border rings glow.
{
  const mag = sobelEdgeMagnitude(pixels, w, h)
  assert.strictEqual(mag[2 * w + 2], 0, 'square interior flat')
  assert.ok(mag[1 * w + 1] > 0, 'square corner edges glow')
  assert.ok(mag[0] > 0, 'corner adjacent to the square also glows')
}
// Box blur radius 0 is identity; radius 1 spreads the mask.
{
  const mask = sobelEdgeMagnitude(pixels, w, h)
  assert.deepStrictEqual(Array.from(boxBlurMask(mask, w, h, 0)), Array.from(mask), 'radius 0 identity')
  const blurred = boxBlurMask(mask, w, h, 1)
  assert.ok(blurred[2 * w + 2] > 0, 'radius 1 spreads glow inward')
}
// Glow: strength 0 is a copy; strength > 0 brightens near edges, alpha kept.
{
  const zero = applyEdgeGlow(pixels, w, h, { strength: 0, radius: 1 })
  assert.deepStrictEqual(Array.from(zero), Array.from(pixels), 'zero strength copy')
  const glow = applyEdgeGlow(pixels, w, h, { strength: 0.5, radius: 1 })
  assert.ok(glow[2 * w + 2] > pixels[2 * w + 2], 'interior brightens via blurred glow')
  assert.ok(glow[0] >= pixels[0], 'dark pixel never darkens')
  assert.strictEqual(glow[(2 * w + 2) * 4 + 3], 1, 'alpha untouched')
}
// Guards: non-positive dimensions yield empty buffers.
assert.strictEqual(sobelEdgeMagnitude(pixels, 0, 5).length, 0, 'zero width sobel')
assert.strictEqual(boxBlurMask(pixels, 5, 0, 1).length, 0, 'zero height blur')
assert.strictEqual(applyEdgeGlow(pixels, 0, 0, { strength: 1 }).length, 0, 'zero dims glow')
console.log('edge glow: sobel magnitudes, box blur spread, glow application and guards verified.')
