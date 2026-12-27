import assert from 'node:assert'
import { premultiplyPixels, unpremultiplyPixels } from '../src/editor/image-ops/premultiply'

// Opaque pixels are unchanged by premultiplication.',
assert.deepStrictEqual(Array.from(premultiplyPixels(new Uint8ClampedArray([200, 100, 50, 255]))!), [200, 100, 50, 255], 'opaque identity')
// Semi-transparent premultiply scales RGB by alpha/255.',
assert.deepStrictEqual(Array.from(premultiplyPixels(new Uint8ClampedArray([200, 100, 50, 128]))!), [100, 50, 25, 128], 'semi premultiply')
// Unpremultiply recovers straight alpha for a known premultiplied value.',
assert.deepStrictEqual(Array.from(unpremultiplyPixels(new Uint8ClampedArray([100, 50, 25, 128]))!), [199, 100, 50, 128], 'unpremultiply')
// Fully transparent keeps its RGB.',
assert.deepStrictEqual(Array.from(unpremultiplyPixels(new Uint8ClampedArray([200, 100, 50, 0]))!), [200, 100, 50, 0], 'transparent keeps RGB')
// Guards: empty, bad length.',
assert.strictEqual(premultiplyPixels(new Uint8ClampedArray()), null, 'empty')
assert.strictEqual(unpremultiplyPixels(new Uint8ClampedArray([1, 2, 3])), null, 'bad length')
console.log('premultiply: opaque identity, semi scaling, unpremultiply recovery, transparent and guards verified.')
