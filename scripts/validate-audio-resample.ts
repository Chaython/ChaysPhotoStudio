import assert from 'node:assert'
import { resampleAudio } from '../src/editor/engine/audio-resample'

// Upsample 2x: [0,10] at half rate -> [0,5,10,10].
{
  const out = resampleAudio([0, 10], 1, 2)
  assert.strictEqual(out.length, 4, 'doubled length')
  assert.deepStrictEqual(out, [0, 5, 10, 10], 'linear interpolation with tail clamp')
}
// Downsample: [0,5,10] at double rate -> 2 samples [0,10].
{
  const out = resampleAudio([0, 5, 10], 2, 1)
  assert.strictEqual(out.length, 2, 'halved length')
  assert.deepStrictEqual(out, [0, 10], 'endpoints preserved')
}
// Equal rates return a copy; empty input and bad rates return empty.
assert.deepStrictEqual(resampleAudio([1, 2, 3], 44100, 44100), [1, 2, 3], 'equal rates copy')
assert.deepStrictEqual(resampleAudio([], 44100, 48000), [], 'empty input')
assert.deepStrictEqual(resampleAudio([1], 0, 48000), [], 'zero from-rate')
assert.deepStrictEqual(resampleAudio([1], 44100, -1), [], 'negative to-rate')
// Single-sample buffer stretches to the target length.
assert.deepStrictEqual(resampleAudio([7], 1, 3), [7, 7, 7], 'single sample stretched')
console.log('audio resample: up/down sampling, interpolation, tail clamp, equal-rate copy and guards verified.')
