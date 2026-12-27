// Headless validation of the PS Image-menu auto corrections in
// src/editor/image-ops/auto.ts (autoTone / autoContrast / autoColor). Each
// mutates a PixelImage in place; deterministic inputs pin the histogram-clip
// remap math. Uses FloatPixelImage buffers to stay DOM-free.
import assert from 'node:assert/strict'
import { autoTone, autoContrast, autoColor, matchColor } from '../src/editor/image-ops/auto'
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

// matchColor: a flat target matched to itself is unchanged (Reinhard transfer
// with identical stats is the identity).
{
  const img = fimg(1, 1, [80, 90, 100, 255])
  matchColor(img, img, { luminance: 100, fade: 0, neutralize: false, intensity: 100 })
  assert.deepEqual(px(img, 0), [80, 90, 100], 'matchColor onto itself is a no-op')
}

// matchColor with fade 100 mixes nothing back (mix <= 0 early return).
{
  const img = fimg(1, 1, [50, 50, 50, 255])
  const src = fimg(1, 1, [200, 200, 200, 255])
  matchColor(img, src, { luminance: 100, fade: 100, neutralize: false, intensity: 100 })
  assert.deepEqual(px(img, 0), [50, 50, 50], 'fade 100 leaves the target untouched')
}

// matchColor luminance transfer: a flat gray target matched to a brighter gray
// source with intensity 0 shifts every channel by the luma difference only.
{
  const img = fimg(1, 1, [50, 50, 50, 255])
  const src = fimg(1, 1, [150, 150, 150, 255])
  matchColor(img, src, { luminance: 100, fade: 0, neutralize: false, intensity: 0 })
  assert.deepEqual(px(img, 0), [150, 150, 150], 'intensity 0 transfers only the luminance (+100)')
}

// matchColor chroma transfer: a flat gray target matched to a colored source at
// full luminance/intensity reproduces the source's per-channel mean.
{
  const img = fimg(1, 1, [50, 50, 50, 255])
  const src = fimg(1, 1, [100, 50, 50, 255])
  matchColor(img, src, { luminance: 100, fade: 0, neutralize: false, intensity: 100 })
  assert.deepEqual(px(img, 0), [100, 50, 50], 'full-strength match reproduces the source mean')
}

// autoContrast leaves near-transparent pixels (alpha < 8) untouched while the
// visible pixels stretch across the clip bounds.
{
  const img = fimg(1, 3, [50, 50, 50, 255, 150, 150, 150, 255, 100, 100, 100, 3])
  autoContrast(img)
  assert.deepEqual(px(img, 0), [0, 0, 0], 'autoContrast stretches the visible low end')
  assert.deepEqual(px(img, 1), [255, 255, 255], 'autoContrast stretches the visible high end')
  assert.deepEqual(px(img, 2), [100, 100, 100], 'autoContrast skips a near-transparent pixel')
  assert.equal(img.data[11], 3, 'the skipped pixel keeps its alpha')
}

// autoTone remaps each colour channel with its own LUT: a stretching R channel
// is remapped while flat G/B channels are left untouched.
{
  const img = fimg(1, 2, [50, 100, 100, 255, 150, 100, 100, 255])
  autoTone(img)
  assert.deepEqual(px(img, 0), [0, 100, 100], 'autoTone remaps R independently of flat G/B')
  assert.deepEqual(px(img, 1), [255, 100, 100], 'autoTone remaps R independently of flat G/B (2)')
}

// matchColor skips near-transparent target pixels (alpha <= 8) in the transfer.
{
  const img = fimg(1, 2, [50, 50, 50, 255, 50, 50, 50, 3])
  const src = fimg(1, 1, [150, 150, 150, 255])
  matchColor(img, src, { luminance: 100, fade: 0, neutralize: false, intensity: 0 })
  assert.deepEqual(px(img, 0), [150, 150, 150], 'the visible pixel takes the source luminance')
  assert.deepEqual(px(img, 1), [50, 50, 50], 'a near-transparent pixel is skipped by the transfer')
  assert.equal(img.data[7], 3, 'the skipped pixel keeps its alpha')
}

// matchColor scales contrast by the per-channel std ratio when the target is not
// flat: a [0,100] target (std 50) matched to a [0,200] source (std 100) doubles.
{
  const img = fimg(1, 2, [0, 0, 0, 255, 100, 100, 100, 255])
  const src = fimg(1, 2, [0, 0, 0, 255, 200, 200, 200, 255])
  matchColor(img, src, { luminance: 100, fade: 0, neutralize: false, intensity: 100 })
  assert.deepEqual(px(img, 0), [0, 0, 0], 'the std-ratio transfer keeps the low end')
  assert.deepEqual(px(img, 1), [200, 200, 200], 'the std-ratio transfer expands the high end')
}

console.log('Auto corrections: autoTone/Contrast/Color and matchColor (self/fade/luminance/chroma) verified.')
