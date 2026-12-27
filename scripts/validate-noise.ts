import assert from 'node:assert'
import { noisePixels } from '../src/editor/image-ops/noise'

// Determinism: the same seed yields identical output.',
const a = noisePixels(8, 8, 42)!
const b = noisePixels(8, 8, 42)!
assert.deepStrictEqual(Array.from(a), Array.from(b), 'same seed deterministic')
// Grey pixels: R==G==B and alpha 255 everywhere.',
for (let i = 0; i < a.length; i += 4) {
  assert.strictEqual(a[i], a[i + 1], 'grey R==G')
  assert.strictEqual(a[i], a[i + 2], 'grey R==B')
  assert.strictEqual(a[i + 3], 255, 'opaque')
}
// A different seed differs somewhere.',
const c = noisePixels(8, 8, 7)!
assert.notDeepStrictEqual(Array.from(a), Array.from(c), 'different seed differs')
// Guards.',
assert.strictEqual(noisePixels(0, 8, 1), null, 'zero width')
assert.strictEqual(noisePixels(8, 0, 1), null, 'zero height')
console.log('noise: seed determinism, grey/opaque fields, seed variation and guards verified.')
