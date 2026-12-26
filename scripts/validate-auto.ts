// Headless validation of the PS Image-menu auto corrections in
// src/editor/image-ops/auto.ts (autoTone / autoContrast / autoColor). Each
// mutates a PixelImage in place; deterministic inputs pin the histogram-clip
// remap math. Uses FloatPixelImage buffers to stay DOM-free.
import assert from 'node:assert/strict'
import { autoTone, autoContrast, autoColor } from '../src/editor/image-ops/auto'
import type { FloatPixelImage } from '../src/editor/image-ops/pixel-data'

function fimg(w: number, h: number, px: number[]): FloatPixelImage {
  const data = new Float32Array(w * h * 4)
  for (let p = 0; p < px.length; p++) data[p] = px[p]
  return { width: w, height: h, data, precision: 'float32', dynamicRange: 'sdr' }
}
function px(img: FloatPixelImage, i: number): number[] {
  const o = i * 4
  return [img.data[o], img.data[o + 1], img.data[o + 2]]
}

// autoTone stretches a partial-range grayscale pair across the full 0..255.
// Two pixels at 50 and 150 -> clip bounds [50,150] -> remap to [0,255].
{
  const img = fimg(1, 2, [50, 50, 50, 255, 150, 150, 150, 255])
  autoTone(img)
  assert.deepEqual(px(img, 0), [0, 0, 0], 'autoTone maps the low end to 0')
  assert.deepEqual(px(img, 1), [255, 255, 255], 'autoTone maps the high end to 255')
}

// autoTone is a no-op on a flat image (clip bounds collapse, remapLUT null).
{
  const img = fimg(1, 2, [100, 100, 100, 255, 100, 100, 100, 255])
  autoTone(img)
  assert.deepEqual(px(img, 0), [100, 100, 100], 'autoTone leaves a flat image unchanged')
  assert.deepEqual(px(img, 1), [100, 100, 100], 'autoTone leaves a flat image unchanged (2)')
}

// autoContrast uses the composite-luma histogram but applies one remap to all
// channels; on a grayscale pair it matches the autoTone stretch.
{
  const img = fimg(1, 2, [50, 50, 50, 255, 150, 150, 150, 255])
  autoContrast(img)
  assert.deepEqual(px(img, 0), [0, 0, 0], 'autoContrast maps the low end to 0')
  assert.deepEqual(px(img, 1), [255, 255, 255], 'autoContrast maps the high end to 255')
}

// autoColor's gray-world step is neutral for an already-gray image (per-channel
// means equal the luma mean -> scale 1 -> blended 1), so only the trailing
// autoContrast clip changes it: the grayscale pair still stretches to 0..255.
{
  const img = fimg(1, 2, [50, 50, 50, 255, 150, 150, 150, 255])
  autoColor(img)
  assert.deepEqual(px(img, 0), [0, 0, 0], 'autoColor on gray: low end to 0')
  assert.deepEqual(px(img, 1), [255, 255, 255], 'autoColor on gray: high end to 255')
}

console.log('Auto corrections: autoTone stretch + flat no-op, autoContrast stretch, autoColor gray-neutral verified.')
