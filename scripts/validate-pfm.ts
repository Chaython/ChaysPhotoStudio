// Headless validation of decodePfm in src/editor/formats/decoders.ts (PFM float
// raster codec, no canvas). PF is 3-channel, Pf is 1-channel grayscale; the
// raster is stored bottom-up and the decoder flips it; alpha is forced to 1.
import assert from 'node:assert/strict'
import { decodePfm } from '../src/editor/formats/decoders'

// PF: 3 channels, 2x2, scale -1 (little-endian). File row 0 is the image bottom.
{
  const header = new TextEncoder().encode('PF\n2 2\n-1\n')
  // file row 0 (image bottom): two RGB pixels; file row 1 (image top): two RGB pixels
  const floats = [0.125, 0.375, 0.625, 0.875, 0.25, 0.0, 0.25, 0.5, 0.75, 1.0, 0.0, 0.5]
  const data = new Uint8Array(new Float32Array(floats).buffer)
  const buf = new Uint8Array(header.length + data.length)
  buf.set(header, 0)
  buf.set(data, header.length)
  const img = decodePfm(buf)
  assert.strictEqual(img.width, 2, 'width')
  assert.strictEqual(img.height, 2, 'height')
  assert.strictEqual(img.sourceColorSpace, 'linear-srgb', 'color space')
  assert.strictEqual(img.sourceBitDepth, 32, 'bit depth')
  const fl = img.rgbaFloat!
  // top row (image row 0) comes from file row 1
  assert.ok(Math.abs(fl[0] - 0.25) < 1e-6, 'top-left R')
  assert.ok(Math.abs(fl[1] - 0.5) < 1e-6, 'top-left G')
  assert.ok(Math.abs(fl[2] - 0.75) < 1e-6, 'top-left B')
  assert.strictEqual(fl[3], 1, 'alpha forced to 1')
  assert.ok(Math.abs(fl[4] - 1.0) < 1e-6, 'top-right R')
  // bottom row (image row 1) comes from file row 0
  assert.ok(Math.abs(fl[8] - 0.125) < 1e-6, 'bottom-left R')
  assert.ok(Math.abs(fl[12] - 0.875) < 1e-6, 'bottom-right R')
}

// Pf: 1 channel grayscale, 2x1, scale -1. Each value replicates across RGB.
{
  const header = new TextEncoder().encode('Pf\n2 1\n-1\n')
  const data = new Uint8Array(new Float32Array([0.25, 0.75]).buffer)
  const buf = new Uint8Array(header.length + data.length)
  buf.set(header, 0)
  buf.set(data, header.length)
  const img = decodePfm(buf)
  const fl = img.rgbaFloat!
  assert.strictEqual(fl.length, 8, 'grayscale 2x1 gives 8 floats')
  assert.ok(Math.abs(fl[0] - 0.25) < 1e-6 && Math.abs(fl[1] - 0.25) < 1e-6 && Math.abs(fl[2] - 0.25) < 1e-6, 'gray replicates to RGB')
  assert.ok(Math.abs(fl[4] - 0.75) < 1e-6, 'second gray pixel')
}

// Error guards.
assert.throws(() => decodePfm(new TextEncoder().encode('XX\n2 2\n-1\n')), /Not a PFM file/, 'a bad magic throws')
assert.throws(() => decodePfm(new TextEncoder().encode('PF\n2 2\n0\n')), /Invalid PFM scale/, 'a zero scale throws')

console.log('pfm: decodePfm PF (3-channel) and Pf (grayscale) bottom-up flip, alpha forced to 1, metadata, and magic/scale guards verified.')