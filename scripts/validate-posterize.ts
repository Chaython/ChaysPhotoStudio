import assert from 'node:assert'
import { posterizeChannel, posterizePixels } from '../src/editor/image-ops/posterize'

// Channel quantization: 2 levels snap to 0/255; 4 levels give 0/85/170/255.
assert.strictEqual(posterizeChannel(100, 2), 0, 'below midpoint -> 0')
assert.strictEqual(posterizeChannel(200, 2), 255, 'above midpoint -> 255')
assert.strictEqual(posterizeChannel(128, 4), 170, '128 -> level 2 of 4')
assert.strictEqual(posterizeChannel(0, 4), 0, 'zero stays zero')
assert.strictEqual(posterizeChannel(255, 4), 255, 'max stays max')
// Buffer posterization preserves alpha and quantizes RGB.
{
  const buf = Uint8ClampedArray.from([100, 200, 100, 250])
  const out = posterizePixels(buf, 2)
  assert.deepStrictEqual(Array.from(out), [0, 255, 0, 250], 'RGB quantized, alpha kept')
  assert.strictEqual(buf[0], 100, 'source buffer untouched')
}
// Level clamping: <2 clamps to 2, >255 clamps to 255.
assert.strictEqual(posterizeChannel(100, 1), 0, 'levels<2 clamps to 2')
assert.strictEqual(posterizeChannel(100, 999), 100, 'levels>255 clamps to 255 (identity-ish)')
console.log('posterize: channel quantization, alpha preservation, source immutability and level clamping verified.')
