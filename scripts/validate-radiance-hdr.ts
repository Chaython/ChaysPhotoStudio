// Headless validation of decodeRadianceHdr in src/editor/formats/decoders.ts.
// A flat (non-RLE) 2x2 RGBE fixture with E=136 gives f=2^0=1, so each channel is
// (byte + 0.5); alpha is forced to 1.
import assert from 'node:assert/strict'
import { decodeRadianceHdr } from '../src/editor/formats/decoders'

const headerText = '#?RADIANCE\nFORMAT=32-bit-rle\n\n-Y 2 +X 2\n'
const headerBytes = new TextEncoder().encode(headerText)
const pixels = new Uint8Array(16)
for (let i = 0; i < 4; i++) { pixels[i * 4] = 128; pixels[i * 4 + 1] = 128; pixels[i * 4 + 2] = 128; pixels[i * 4 + 3] = 136 }
const buf = new Uint8Array(headerBytes.length + 16)
buf.set(headerBytes, 0)
buf.set(pixels, headerBytes.length)

const img = decodeRadianceHdr(buf)
assert.strictEqual(img.width, 2, 'width')
assert.strictEqual(img.height, 2, 'height')
assert.strictEqual(img.sourceBitDepth, 32, 'bit depth')
assert.strictEqual(img.sourceColorSpace, 'linear-srgb', 'color space')
const fl = img.rgbaFloat!
assert.ok(Math.abs(fl[0] - 128.5) < 1e-6, 'R = (128 + 0.5) * 2^(136-136)')
assert.ok(Math.abs(fl[1] - 128.5) < 1e-6, 'G matches')
assert.strictEqual(fl[3], 1, 'alpha is forced to 1')

// A bad signature is rejected.
assert.throws(() => decodeRadianceHdr(new TextEncoder().encode('#?NOTHDR\n')), /Not a Radiance HDR file/, 'a bad signature throws')

console.log('radiance hdr: flat RGBE decode (E=136 -> byte+0.5), alpha=1, linear-srgb/32-bit metadata, and bad-signature rejection verified.')