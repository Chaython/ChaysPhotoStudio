// Headless validation of removeMatte (src/editor/image-ops/matting.ts) — the
// PS Layer > Matting > Remove White/Black Matte un-premultiply. For a pixel
// with alpha a over matte m, the composite is c*a + m*(1-a); removeMatte
// inverts it to recover c. Deterministic; uses FloatPixelImage (DOM-free).
import assert from 'node:assert/strict'
import { removeMatte } from '../src/editor/image-ops/matting'
import type { FloatPixelImage } from '../src/editor/image-ops/pixel-data'

function fimg(w: number, h: number, px: number[]): FloatPixelImage {
  const data = new Float32Array(w * h * 4)
  for (let p = 0; p < px.length; p++) data[p] = px[p]
  return { width: w, height: h, data, precision: 'float32', dynamicRange: 'sdr' }
}
function rgb(img: FloatPixelImage, i: number): number[] {
  const o = i * 4
  return [img.data[o], img.data[o + 1], img.data[o + 2]]
}
function near(a: number[], b: number[]): boolean {
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-6)
}

// White matte: a color pre-multiplied over white is recovered exactly.
// c=(100,150,200), a=0.5 -> composite c*0.5 + 255*0.5 = (177.5,202.5,227.5).
{
  const img = fimg(1, 1, [177.5, 202.5, 227.5, 127.5])
  removeMatte(img, 'white')
  assert.ok(near(rgb(img, 0), [100, 150, 200]), 'white matte recovers the original color')
}

// Black matte: c*a + 0*(1-a) = c*0.5 = (50,75,100); recovery doubles it back.
{
  const img = fimg(1, 1, [50, 75, 100, 127.5])
  removeMatte(img, 'black')
  assert.ok(near(rgb(img, 0), [100, 150, 200]), 'black matte recovers the original color')
}

// A fully opaque pixel is left untouched (alpha >= ~1 skips the correction).
{
  const img = fimg(1, 1, [10, 20, 30, 255])
  removeMatte(img, 'white')
  assert.ok(near(rgb(img, 0), [10, 20, 30]), 'an opaque pixel is unchanged')
}

// A fully transparent pixel is left untouched (alpha <= 0 skips).
{
  const img = fimg(1, 1, [10, 20, 30, 0])
  removeMatte(img, 'white')
  assert.ok(near(rgb(img, 0), [10, 20, 30]), 'a transparent pixel is unchanged')
}

// A selection weight of 0 excludes the pixel from the correction.
{
  const img = fimg(1, 1, [177.5, 202.5, 227.5, 127.5])
  removeMatte(img, 'white', new Uint8ClampedArray([0]))
  assert.ok(near(rgb(img, 0), [177.5, 202.5, 227.5]), 'a zero selection weight skips the pixel')
}

// A partial selection weight blends the correction toward the recovered color.
{
  const img = fimg(1, 1, [177.5, 202.5, 227.5, 127.5])
  removeMatte(img, 'white', new Uint8ClampedArray([128]))
  assert.ok(Math.abs(rgb(img, 0)[0] - 138.598) < 1e-3, 'a partial selection weight blends the correction')
}

// clamp255 caps the recovered color at both ends.
{
  const high = fimg(1, 1, [100, 100, 100, 51])
  removeMatte(high, 'black')
  assert.ok(near(rgb(high, 0), [255, 255, 255]), 'an over-bright recovery clamps to 255')
  const low = fimg(1, 1, [10, 10, 10, 51])
  removeMatte(low, 'white')
  assert.ok(near(rgb(low, 0), [0, 0, 0]), 'an over-dark recovery clamps to 0')
}

// The opaque tolerance boundary: a pixel whose alpha is exactly 0.99999 is
// treated as opaque and skipped, while one just below it is still corrected.
{
  const atTol = fimg(1, 1, [100, 100, 100, 255 * 0.99999])
  removeMatte(atTol, 'white')
  assert.ok(near(rgb(atTol, 0), [100, 100, 100]), 'alpha at the 0.99999 tolerance is skipped')
  const belowTol = fimg(1, 1, [100, 100, 100, 254.99])
  removeMatte(belowTol, 'white')
  assert.ok(Math.abs(rgb(belowTol, 0)[0] - 99.9939) < 1e-3, 'alpha just below the tolerance is corrected')
}

// A full selection weight (255) applies the correction in full, matching the
// no-selection result.
{
  const img = fimg(1, 1, [177.5, 202.5, 227.5, 127.5])
  removeMatte(img, 'white', new Uint8ClampedArray([255]))
  assert.ok(near(rgb(img, 0), [100, 150, 200]), 'a full selection weight applies the full correction')
}

console.log('removeMatte: white/black un-premultiply recovery, opaque/transparent skip, and selection exclusion verified.')
