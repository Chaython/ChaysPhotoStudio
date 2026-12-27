import assert from 'node:assert'
import { shadowHighlightPixels } from '../src/editor/image-ops/shadow-highlight'

// Amounts 0 reproduce the source.',
assert.deepStrictEqual(Array.from(shadowHighlightPixels(new Uint8ClampedArray([100, 100, 100, 255]), 0, 0)!), [100, 100, 100, 255], 'zero identity')
// A black pixel with full shadow brightens to white.',
assert.deepStrictEqual(Array.from(shadowHighlightPixels(new Uint8ClampedArray([0, 0, 0, 255]), 1, 0)!), [255, 255, 255, 255], 'shadow lift')
// A white pixel with full highlight darkens to black.',
assert.deepStrictEqual(Array.from(shadowHighlightPixels(new Uint8ClampedArray([255, 255, 255, 255]), 0, 1)!), [0, 0, 0, 255], 'highlight darken')
// Alpha is preserved.',
assert.strictEqual(shadowHighlightPixels(new Uint8ClampedArray([100, 100, 100, 100]), 1, 1)![3], 100, 'alpha preserved')
// Guards: empty, bad length.',
assert.strictEqual(shadowHighlightPixels(new Uint8ClampedArray(), 1, 1), null, 'empty')
assert.strictEqual(shadowHighlightPixels(new Uint8ClampedArray([1, 2, 3]), 1, 1), null, 'bad length')
console.log('shadow highlight: zero identity, shadow lift, highlight darken, alpha and guards verified.')
