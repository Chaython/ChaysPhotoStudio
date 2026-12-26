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

console.log('defringe: interior repaint + alpha preservation, width-1 vs width-2 propagation, selection exclusion, isolated skip verified.')
