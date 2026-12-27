import assert from 'node:assert'
import { imageStatistics } from '../src/editor/image-ops/image-stats'

// Four opaque pixels with known red values; one transparent pixel excluded.
{
  const buf = Uint8ClampedArray.from([
    10, 0, 0, 255,
    20, 0, 0, 255,
    30, 0, 0, 255,
    40, 0, 0, 255,
    99, 0, 0, 0, // transparent (alpha 0) — excluded
  ])
  const st = imageStatistics(buf)!
  assert.strictEqual(st.opaquePixels, 4, 'transparent pixel excluded')
  assert.strictEqual(st.red.min, 10, 'min')
  assert.strictEqual(st.red.max, 40, 'max')
  assert.strictEqual(st.red.mean, 25, 'mean')
  assert.strictEqual(st.red.median, 25, 'median of even count')
  assert.strictEqual(st.red.p05, 10, 'p05 nearest-rank')
  assert.strictEqual(st.red.p95, 30, 'p95 nearest-rank')
}
// Odd-count median is the middle element.
{
  const buf = Uint8ClampedArray.from([5, 0, 0, 255, 15, 0, 0, 255, 25, 0, 0, 255])
  const st = imageStatistics(buf)!
  assert.strictEqual(st.red.median, 15, 'odd-count median')
}
// Guards: empty buffer and all-transparent buffer return null.
assert.strictEqual(imageStatistics(new Uint8ClampedArray(0)), null, 'empty buffer')
assert.strictEqual(imageStatistics(Uint8ClampedArray.from([1, 2, 3, 0])), null, 'no opaque pixels')
console.log('image stats: per-channel min/max/mean/median/percentiles, opacity filter and guards verified.')
