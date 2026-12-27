import assert from 'node:assert'
import { duotonePixels } from '../src/editor/image-ops/duotone'

// Black maps to shadow, white to highlight; a grey blend sits between.',
{
  const buf = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255])
  const out = duotonePixels(buf, [255, 0, 0], [0, 0, 255])!
  assert.deepStrictEqual(Array.from(out.slice(0, 4)), [255, 0, 0, 255], 'black -> shadow')
  assert.deepStrictEqual(Array.from(out.slice(4, 8)), [0, 0, 255, 255], 'white -> highlight')
  assert.deepStrictEqual(Array.from(out.slice(8, 12)), [127, 0, 128, 255], 'grey blends')
}
// A black-to-white duotone reproduces grayscale; alpha preserved.',
assert.deepStrictEqual(Array.from(duotonePixels(new Uint8ClampedArray([100, 100, 100, 128]), [0, 0, 0], [255, 255, 255])!), [100, 100, 100, 128], 'greyscale identity')
// Guards: empty and non-multiple-of-4.',
assert.strictEqual(duotonePixels(new Uint8ClampedArray(), [0, 0, 0], [1, 1, 1]), null, 'empty')
assert.strictEqual(duotonePixels(new Uint8ClampedArray([1, 2, 3]), [0, 0, 0], [1, 1, 1]), null, 'bad length')
console.log('duotone: shadow/highlight mapping, grey blend, greyscale identity, alpha and guards verified.')
