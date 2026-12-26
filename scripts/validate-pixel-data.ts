// Headless validation of two pure helpers in src/editor/image-ops/
// pixel-data.ts (self-contained, no imports): sampleLut256 (clamped linear
// interpolation across a 256-entry LUT) and histBin (round-and-clamp a
// fractional 0..255 sample to a histogram bin).
import assert from 'node:assert/strict'
import { sampleLut256, histBin, createPixelImage, createPixelImageLike, clonePixelImage, isFloatPixelImage } from '../src/editor/image-ops/pixel-data'

// sampleLut256: an identity LUT reproduces the input at integers and
// interpolates between entries for fractional inputs.
const identity = Array.from({ length: 256 }, (_, i) => i)
assert.strictEqual(sampleLut256(identity, 100), 100, 'an integer sample hits the exact entry')
assert.strictEqual(sampleLut256(identity, 100.5), 100.5, 'a fractional sample interpolates')
assert.strictEqual(sampleLut256(identity, -10), 0, 'a negative sample clamps to the first entry')
assert.strictEqual(sampleLut256(identity, 300), 255, 'an over-range sample clamps to the last entry')

// A doubling LUT: entry i holds 2i, so sampling interpolates 2x.
const doubled = Array.from({ length: 256 }, (_, i) => i * 2)
assert.strictEqual(sampleLut256(doubled, 10), 20, 'integer sample reads the doubled entry')
assert.strictEqual(sampleLut256(doubled, 10.5), 21, 'fractional sample interpolates the doubled LUT')

// histBin: round to the nearest bin and clamp to 0..255.
assert.strictEqual(histBin(0), 0, 'zero stays zero')
assert.strictEqual(histBin(255), 255, '255 stays 255')
assert.strictEqual(histBin(-5), 0, 'a negative sample clamps to 0')
assert.strictEqual(histBin(300), 255, 'an over-range sample clamps to 255')
assert.strictEqual(histBin(12.6), 13, 'a fractional sample rounds up')
assert.strictEqual(histBin(12.4), 12, 'a fractional sample rounds down')

// Float32 pixel-image construction, same-shape recreation and deep cloning.
{
  const f = createPixelImage(2, 3, true)
  assert.strictEqual(f.width, 2, 'float width')
  assert.strictEqual(f.height, 3, 'float height')
  assert.ok(f.data instanceof Float32Array && f.data.length === 24, 'float data is a 2x3x4 Float32Array')
  assert.strictEqual((f as { precision: string }).precision, 'float32', 'float precision tag')
  assert.ok(isFloatPixelImage(f), 'the new image is float')
  const c = clonePixelImage(f)
  assert.notStrictEqual(c.data, f.data, 'clone allocates a new buffer')
  assert.strictEqual(c.data[0], f.data[0], 'clone preserves values')
  const like = createPixelImageLike(f)
  assert.strictEqual(like.width, 2, 'like keeps width')
  assert.ok(isFloatPixelImage(like), 'like preserves the float format')
}

console.log('pixel data: sampleLut256 clamped interpolation, histBin rounding/clamping, and float pixel-image create/clone verified.')
