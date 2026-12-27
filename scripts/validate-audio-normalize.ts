import assert from 'node:assert'
import { normalizeAudioPeak, applyAudioGainDb } from '../src/editor/engine/audio-normalize'

// Peak normalisation scales so the loudest sample hits the target.
{
  const out = normalizeAudioPeak([2, -4, 1], 0.5)
  assert.deepStrictEqual(out, [0.25, -0.5, 0.125], 'scaled to 0.5 peak')
  const max = Math.max(...out.map(Math.abs))
  assert.ok(Math.abs(max - 0.5) < 1e-9, 'peak equals target')
}
// Silent input and non-positive target return a copy unchanged.',
assert.deepStrictEqual(normalizeAudioPeak([0, 0], 0.5), [0, 0], 'silent unchanged')
assert.deepStrictEqual(normalizeAudioPeak([1, 2], 0), [1, 2], 'zero target unchanged')
// dB gain: 0 dB unchanged, +6 dB ~ x2, -6 dB ~ x0.5.',
assert.deepStrictEqual(applyAudioGainDb([1, -1], 0), [1, -1], '0 dB unchanged')
assert.ok(Math.abs(applyAudioGainDb([1], 6)[0] - 1.995) < 0.01, '+6 dB ~ x2')
assert.ok(Math.abs(applyAudioGainDb([1], -6)[0] - 0.501) < 0.01, '-6 dB ~ x0.5')
// Guards: empty input.',
assert.deepStrictEqual(normalizeAudioPeak([], 0.5), [], 'empty normalize')
assert.deepStrictEqual(applyAudioGainDb([], 6), [], 'empty gain')
console.log('audio normalize: peak scaling, silent/zero-target passthrough, dB gain and guards verified.')
