import assert from 'node:assert'
import { computeWaveformPeaks, waveformPolygonPoints } from '../src/editor/engine/audio-waveform'

// Peaks: 8 samples in 4 buckets -> per-bucket min/max.
{
  const samples = [1, -2, 3, -4, 5, -6, 7, -8]
  const peaks = computeWaveformPeaks(samples, 4)
  assert.strictEqual(peaks.length, 4, 'bucket count')
  assert.deepStrictEqual(peaks[0], { min: -2, max: 1 }, 'bucket 0')
  assert.deepStrictEqual(peaks[1], { min: -4, max: 3 }, 'bucket 1')
  assert.deepStrictEqual(peaks[2], { min: -6, max: 5 }, 'bucket 2')
  assert.deepStrictEqual(peaks[3], { min: -8, max: 7 }, 'bucket 3')
}
// Short final bucket: 5 samples in 2 buckets.
{
  const peaks = computeWaveformPeaks([1, 2, 3, 4, 5], 2)
  assert.strictEqual(peaks.length, 2, 'two buckets')
  assert.deepStrictEqual(peaks[0], { min: 1, max: 2 }, 'first bucket')
  assert.deepStrictEqual(peaks[1], { min: 3, max: 5 }, 'short final bucket')
}
// Empty input and zero buckets guard.
assert.deepStrictEqual(computeWaveformPeaks([], 4), [], 'empty samples')
assert.strictEqual(computeWaveformPeaks([1, 2], 0).length, 1, 'zero buckets clamps to 1')
// Polygon: symmetric waveform maps to a symmetric polygon around the centre.
{
  const peaks = [{ min: -1, max: 1 }, { min: -1, max: 1 }]
  const poly = waveformPolygonPoints(peaks, 10, 10)
  assert.strictEqual(poly.length, 4, 'top + bottom edges')
  // Global min -1 max 1 -> y(1)=0 (top), y(-1)=9 (bottom).
  assert.strictEqual(poly[0].y, 0, 'top edge at y=0')
  assert.strictEqual(poly[2].y, 9, 'bottom edge at y=9')
  assert.ok(poly[0].x < poly[1].x, 'top edge left to right')
  assert.ok(poly[3].x < poly[2].x, 'bottom edge right to left')
}
// Flat waveform (zero span) and non-positive dims yield empty polygons.
assert.deepStrictEqual(waveformPolygonPoints([{ min: 2, max: 2 }], 10, 10), [], 'flat waveform')
assert.deepStrictEqual(waveformPolygonPoints([{ min: -1, max: 1 }], 0, 10), [], 'zero width')
console.log('audio waveform: per-bucket peaks, short buckets, guards and polygon mapping verified.')
