import assert from 'node:assert'
import { exposurePixels } from '../src/editor/image-ops/exposure'

// Zero stops is the identity.',
const src = new Uint8ClampedArray([100, 50, 24, 255])
assert.deepStrictEqual(Array.from(exposurePixels(src, 0)!), Array.from(src), 'identity at 0')
// +1 stop doubles every RGB channel; alpha preserved.',
assert.deepStrictEqual(Array.from(exposurePixels(new Uint8ClampedArray([100, 50, 25, 128]), 1)!), [200, 100, 50, 128], '+1 stop doubles')
// -1 stop halves; alpha untouched.',
assert.deepStrictEqual(Array.from(exposurePixels(new Uint8ClampedArray([100, 50, 24, 200]), -1)!), [50, 25, 12, 200], '-1 stop halves')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(exposurePixels(new Uint8ClampedArray(), 1), null, 'empty')
assert.strictEqual(exposurePixels(new Uint8ClampedArray([1, 2, 3]), 1), null, 'bad length')
console.log('exposure: identity, +1/-1 stop scaling, alpha preservation and guards verified.')
