// Headless validation of smoothMask in src/editor/image-ops/core.ts — it
// gaussian-blurs an alpha mask then thresholds it at 128 ((v-96)*255/63 clamped).
// Pure array math over Uint8ClampedArray.
import assert from 'node:assert/strict'
import { smoothMask } from '../src/editor/image-ops/core'

// A fully opaque mask stays fully opaque after blur + threshold.
assert.deepStrictEqual(Array.from(smoothMask(new Uint8ClampedArray(9).fill(255), 3, 3, 1)), new Array(9).fill(255), 'all-255 mask stays 255')

// A fully transparent mask stays fully transparent.
assert.deepStrictEqual(Array.from(smoothMask(new Uint8ClampedArray(9), 3, 3, 1)), new Array(9).fill(0), 'all-0 mask stays 0')

// A single isolated pixel blurs below the threshold and disappears.
{
  const m = new Uint8ClampedArray(9)
  m[4] = 255
  const out = smoothMask(m, 3, 3, 1)
  assert.strictEqual(Array.from(out).filter(v => v === 255).length, 0, 'an isolated pixel blurs away')
}

// A radius below 0.5 skips the blur, so the threshold still applies to the raw mask.
{
  const m = new Uint8ClampedArray([255, 0, 0, 0, 0, 0, 0, 0, 0])
  assert.strictEqual(smoothMask(m, 3, 3, 0.4)[0], 255, 'radius < 0.5 thresholds the unblurred mask')
}

console.log('image-ops: smoothMask blur+threshold (opaque/transparent fixed points, isolated-pixel removal, sub-0.5 radius raw threshold) verified.')