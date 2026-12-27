// Headless validation of defringe (src/editor/image-ops/matting.ts) — the PS
// Defringe op that replaces anti-aliased fringe RGB with colors propagated
// outward from opaque interior pixels (alpha is never changed). Deterministic;
// uses FloatPixelImage (DOM-free). Complements validate-remove-matte.ts.
import assert from 'node:assert/strict'
import { defringe } from '../src/editor/image-ops/matting'
import type { FloatPixelImage } from '../src/editor/image-ops/pixel-data'

function fimg(w: number, h: number, px: number[]): FloatPixelImage {
  const data = new Float32Array(w * h * 4)
  for (let p = 0; p < px.length; p++) data[p] = px[p]
  return { width: w, height: h, data, precision: 'float32', dynamicRange: 'sdr' }
}
function rgba(img: FloatPixelImage, i: number): number[] {
  const o = i * 4
  return [img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]]
}
function near(a: number[], b: number[]): boolean {
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-6)
}

// A fringe pixel between two opaque interiors is repainted with the interior
// color; its alpha is preserved.
{
  const img = fimg(3, 1, [200, 100, 50, 255, 0, 0, 0, 100, 200, 100, 50, 255])
  defringe(img, 1)
  assert.ok(near(rgba(img, 1), [200, 100, 50, 100]), 'fringe repainted from interior, alpha preserved')
}

// Width 1 fills only fringe pixels adjacent to an interior; the middle fringe
// pixel (no known neighbor yet) stays contaminated.
{
  const img = fimg(5, 1, [
    200, 100, 50, 255,
    0, 0, 0, 100,
    0, 0, 0, 100,
    0, 0, 0, 100,
    200, 100, 50, 255,
  ])
  defringe(img, 1)
  assert.ok(near(rgba(img, 1), [200, 100, 50, 100]), 'width 1 fills the first fringe')
  assert.ok(near(rgba(img, 2), [0, 0, 0, 100]), 'width 1 leaves the isolated middle fringe')
  assert.ok(near(rgba(img, 3), [200, 100, 50, 100]), 'width 1 fills the last fringe')
}

// Width 2 propagates one more ring inward, filling the middle fringe pixel.
{
  const img = fimg(5, 1, [
    200, 100, 50, 255,
    0, 0, 0, 100,
    0, 0, 0, 100,
    0, 0, 0, 100,
    200, 100, 50, 255,
  ])
  defringe(img, 2)
  assert.ok(near(rgba(img, 2), [200, 100, 50, 100]), 'width 2 propagates into the middle fringe')
}

// A selection weight of 0 excludes a fringe pixel from the correction.
{
  const img = fimg(3, 1, [200, 100, 50, 255, 0, 0, 0, 100, 200, 100, 50, 255])
  defringe(img, 1, new Uint8ClampedArray([255, 0, 255]))
  assert.ok(near(rgba(img, 1), [0, 0, 0, 100]), 'a zero selection weight skips the fringe pixel')
}

// An isolated fringe pixel with no known neighbor is left untouched.
{
  const img = fimg(1, 1, [0, 0, 0, 100])
  defringe(img, 4)
  assert.ok(near(rgba(img, 0), [0, 0, 0, 100]), 'an isolated fringe pixel is unchanged')
}

// A partial selection weight blends the propagated color (weight 128/255).
{
  const img = fimg(3, 1, [200, 100, 50, 255, 0, 0, 0, 100, 200, 100, 50, 255])
  defringe(img, 1, new Uint8ClampedArray([255, 128, 255]))
  assert.ok(Math.abs(rgba(img, 1)[0] - 200 * 128 / 255) < 1e-3, 'a partial selection weight blends the propagated color')
  assert.equal(rgba(img, 1)[3], 100, 'the partial weight never changes alpha')
}

// A fringe pixel between two differently-colored interiors takes their mean.
{
  const img = fimg(3, 1, [100, 0, 0, 255, 0, 0, 0, 100, 0, 0, 100, 255])
  defringe(img, 1)
  assert.ok(near(rgba(img, 1), [50, 0, 50, 100]), 'a fringe pixel averages differently-colored neighbors')
}

// A zero width is floored to the one-pixel radius (behaves like width 1).
{
  const img = fimg(3, 1, [200, 100, 50, 255, 0, 0, 0, 100, 200, 100, 50, 255])
  defringe(img, 0)
  assert.ok(near(rgba(img, 1), [200, 100, 50, 100]), 'a zero width behaves like width 1')
}

// The width is rounded before the clamp, so a fractional width behaves like its
// rounded integer: 1.5 acts as width 2 (fills the middle fringe) while 0.4 acts
// as width 1 (leaves it). A negative width floors to 1 via Math.max(1, ...).
{
  const px = [200, 100, 50, 255, 0, 0, 0, 100, 0, 0, 0, 100, 0, 0, 0, 100, 200, 100, 50, 255]
  const rounded = fimg(5, 1, px)
  defringe(rounded, 1.5)
  assert.ok(near(rgba(rounded, 2), [200, 100, 50, 100]), 'a fractional width rounds up to the next integer radius')
  const low = fimg(5, 1, px)
  defringe(low, 0.4)
  assert.ok(near(rgba(low, 2), [0, 0, 0, 100]), 'a fractional width below 0.5 rounds down to width 1')
  const neg = fimg(5, 1, px)
  defringe(neg, -3)
  assert.ok(near(rgba(neg, 2), [0, 0, 0, 100]), 'a negative width floors to the one-pixel radius')
}

console.log('defringe: interior repaint + alpha preservation, width-1 vs width-2 propagation, selection exclusion, isolated skip verified.')
