import assert from 'node:assert'
import { weightedLuminance, desaturatePixel, REC709_WEIGHTS } from '../src/editor/image-ops/desaturate-weights'

// Rec.709 luminance of pure red and of grey.
assert.ok(Math.abs(weightedLuminance(255, 0, 0) - 0.2126 * 255) < 1e-9, 'rec709 red luminance')
assert.ok(Math.abs(weightedLuminance(128, 128, 128) - 128) < 1e-9, 'rec709 grey luminance')
// Custom weights: red-only set keeps red, zeroes the others.
assert.strictEqual(weightedLuminance(200, 100, 50, [1, 0, 0]), 200, 'red-only weights')
assert.strictEqual(weightedLuminance(200, 100, 50, [0, 0, 0]), 0, 'zero-sum weights')
// Full desaturate of pure red via Rec.709 -> grey 54.21 in every channel.
const full = desaturatePixel(255, 0, 0, 1)
assert.ok(Math.abs(full[0] - 0.2126 * 255) < 1e-9, 'full desaturate red')
assert.ok(Math.abs(full[1] - full[0]) < 1e-9 && Math.abs(full[2] - full[0]) < 1e-9, 'full desaturate grey')
// Half amount sits midway between the pixel and its luminance.
const half = desaturatePixel(255, 0, 0, 0.5)
assert.ok(Math.abs(half[0] - (255 + 0.2126 * 255) / 2) < 1e-9, 'half desaturate')
// Amount 0 is identity; out-of-range amounts clamp.
assert.deepStrictEqual(desaturatePixel(10, 20, 30, 0), [10, 20, 30], 'zero amount identity')
assert.deepStrictEqual(desaturatePixel(10, 20, 30, 2), desaturatePixel(10, 20, 30, 1), 'amount clamps high')
assert.deepStrictEqual(desaturatePixel(10, 20, 30, -1), desaturatePixel(10, 20, 30, 0), 'amount clamps low')
console.log('desaturate weights: weighted luminance, per-channel weights, blending and clamps verified.')
