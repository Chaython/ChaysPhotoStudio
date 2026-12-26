// Headless validation of stretchScientific in src/editor/formats/scientific-fits.ts.
// Pure: samples finite values, stretches by explicit low/high (or 0.5%/99.5%
// percentiles), and writes grayscale RGBA; invert flips the ramp.
import assert from 'node:assert/strict'
import { stretchScientific } from '../src/editor/formats/scientific-fits'

// Explicit low/high stretch a 3-sample ramp to 0/128/255 grayscale.
{
  const out = stretchScientific(new Float64Array([0, 127.5, 255]), false, 0, 255)
  assert.strictEqual(out.length, 12, 'three RGBA pixels')
  assert.deepStrictEqual([out[0], out[1], out[2], out[3]], [0, 0, 0, 255], 'low sample is black')
  assert.strictEqual(out[4], 128, 'mid sample is 128')
  assert.strictEqual(out[8], 255, 'high sample is white')
}

// invert flips the ramp end to end.
{
  const out = stretchScientific(new Float64Array([0, 127.5, 255]), true, 0, 255)
  assert.strictEqual(out[0], 255, 'inverted low is white')
  assert.strictEqual(out[8], 0, 'inverted high is black')
}

// All-non-finite input throws; an all-finite input stretches across the range.
assert.throws(() => stretchScientific(new Float64Array([NaN, NaN])), /No finite image samples/, 'no finite samples throws')
{
  const out = stretchScientific(new Float64Array([0, 50, 100, 150, 200, 250]))
  assert.strictEqual(out[0], 0, 'auto low maps to 0')
  assert.strictEqual(out[20], 255, 'auto high maps to 255')
}

console.log('scientific-fits: stretchScientific percentile stretch, invert, and no-finite throw verified.')