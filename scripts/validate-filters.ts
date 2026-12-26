// Headless validation of the production filter registry in
// src/editor/image-ops/filters.ts (FILTERS). The table's completeness is
// type-level enforced (index.ts _UncoveredFilters); this validator checks the
// deterministic apply() math on tiny crafted images (no DOM, no RNG filters).
import assert from 'node:assert/strict'
import { FILTERS } from '../src/editor/image-ops/filters'
import { FILTERS2 } from '../src/editor/image-ops/filters2'

function mkImage(w: number, h: number, fill: (x: number, y: number) => [number, number, number, number]): ImageData {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a] = fill(x, y)
    const i = (y * w + x) * 4
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a
  }
  return { width: w, height: h, data } as unknown as ImageData
}
function px(img: ImageData, x: number, y: number): number[] {
  const i = (y * img.width + x) * 4
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]
}
const uniform = (v: number) => mkImage(6, 6, () => [v, v, v, 255])

// Blurs leave a uniform image unchanged.
for (const id of ['gaussian-blur', 'box-blur'] as const) {
  const img = uniform(100)
  FILTERS[id]!.apply(img, { radius: 2 })
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
    const [r, g, b] = px(img, x, y)
    assert.ok(Math.abs(r - 100) <= 1 && Math.abs(g - 100) <= 1 && Math.abs(b - 100) <= 1, id + ' keeps a uniform image')
  }
}
// Box blur with radius < 1 is a no-op.
{
  const img = uniform(50)
  FILTERS['box-blur']!.apply(img, { radius: 0 })
  assert.strictEqual(px(img, 3, 3)[0], 50, 'box-blur radius 0 is a no-op')
}
// Median removes an isolated spike and keeps a uniform image.
{
  const img = uniform(0)
  img.data[(2 * 6 + 2) * 4] = 255
  FILTERS['median']!.apply(img, { radius: 1 })
  assert.ok(px(img, 2, 2)[0] < 10, 'median removes an isolated bright spike')
  const flat = uniform(120)
  FILTERS['median']!.apply(flat, { radius: 1 })
  assert.strictEqual(px(flat, 3, 3)[0], 120, 'median keeps a uniform image')
}
// Find Edges: uniform is black, a hard vertical edge lights up.
{
  const flat = uniform(90)
  FILTERS['find-edges']!.apply(flat, {})
  assert.strictEqual(px(flat, 3, 3)[0], 0, 'find-edges on a uniform image is black')
  const edge = mkImage(6, 6, (x) => (x < 3 ? [0, 0, 0, 255] : [255, 255, 255, 255]))
  FILTERS['find-edges']!.apply(edge, {})
  assert.ok(px(edge, 3, 3)[0] > 0, 'find-edges lights a hard vertical edge')
}
// Custom kernel: identity passes through; short kernel and scale 0 are no-ops.
{
  const identity = [0,0,0,0,0, 0,0,0,0,0, 0,0,1,0,0, 0,0,0,0,0, 0,0,0,0,0]
  const img = uniform(70)
  FILTERS['custom-kernel']!.apply(img, { kernel: identity, scale: 1, offset: 0 })
  assert.strictEqual(px(img, 3, 3)[0], 70, 'an identity kernel is a pass-through')
  const short = uniform(70)
  FILTERS['custom-kernel']!.apply(short, { kernel: [1], scale: 1 })
  assert.strictEqual(px(short, 3, 3)[0], 70, 'a short kernel is a no-op')
  const zeroScale = uniform(70)
  FILTERS['custom-kernel']!.apply(zeroScale, { kernel: identity, scale: 0 })
  assert.strictEqual(px(zeroScale, 3, 3)[0], 70, 'scale 0 is a no-op')
}
// Minimum/Maximum (square): uniform unchanged; a spike survives maximum, dies under minimum.
{
  const spike = () => { const img = uniform(0); img.data[(2 * 6 + 2) * 4] = 255; return img }
  const mx = spike()
  FILTERS['maximum']!.apply(mx, { radius: 1, shape: 'square' })
  assert.strictEqual(px(mx, 2, 2)[0], 255, 'maximum keeps the spike')
  const mn = spike()
  FILTERS['minimum']!.apply(mn, { radius: 1, shape: 'square' })
  assert.strictEqual(px(mn, 2, 2)[0], 0, 'minimum removes the spike')
  const flat = uniform(80)
  FILTERS['minimum']!.apply(flat, { radius: 1, shape: 'square' })
  assert.strictEqual(px(flat, 3, 3)[0], 80, 'minimum keeps a uniform image')
}
// Mosaic: uniform unchanged; a half/half image collapses to its mean.
{
  const flat = uniform(60)
  FILTERS['mosaic']!.apply(flat, { size: 3 })
  assert.strictEqual(px(flat, 1, 1)[0], 60, 'mosaic keeps a uniform image')
  const halves = mkImage(4, 4, (_x, y) => (y < 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
  FILTERS['mosaic']!.apply(halves, { size: 4 })
  const mean = px(halves, 0, 0)[0]
  assert.ok(mean >= 127 && mean <= 128, 'mosaic collapses to the block mean')
}
// High Pass: uniform gray becomes mid-gray (orig - blur + 128).
{
  const img = uniform(100)
  FILTERS['high-pass']!.apply(img, { radius: 2 })
  assert.strictEqual(px(img, 3, 3)[0], 128, 'high-pass maps a uniform image to 128')
}
// Vignette: amount 0 is a no-op.
{
  const img = uniform(140)
  FILTERS['vignette']!.apply(img, { amount: 0 })
  assert.strictEqual(px(img, 3, 3)[0], 140, 'vignette amount 0 is a no-op')
}

// ---------------------------------------------------------------- FILTERS2
// Average fills every pixel with the mean color (PS Average).
{
  const img = mkImage(2, 2, (x, y) => (x === 0 && y === 0 ? [0, 0, 0, 255] : x === 1 && y === 0 ? [255, 0, 0, 255] : x === 0 && y === 1 ? [0, 255, 0, 255] : [255, 255, 0, 255]))
  FILTERS2['average']!.apply(img, {})
  assert.deepStrictEqual(px(img, 0, 0), [128, 128, 0, 255], 'average fills with the mean color')
  assert.deepStrictEqual(px(img, 1, 1), [128, 128, 0, 255], 'average fills every pixel')
}
// Offset wraps content: a +1 horizontal shift moves a corner spike one pixel right.
{
  const img = mkImage(4, 4, (x, y) => (x === 0 && y === 0 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
  FILTERS2['offset']!.apply(img, { horizontal: 1, vertical: 0, edgeMode: 'wrap' })
  assert.strictEqual(px(img, 1, 0)[0], 255, 'offset wrap moves the spike right')
  assert.strictEqual(px(img, 0, 0)[0], 0, 'offset wrap empties the source cell')
}
// Distort/offset wrappers keep a uniform image uniform; lens-correction no-ops at defaults.
for (const [id, params] of [
  ['zigzag', { amount: 20, ridges: 8, style: 'pond' }],
  ['shear', { topShear: 0, bottomShear: 30 }],
  ['offset', { horizontal: 2, vertical: 1, edgeMode: 'wrap' }],
  ['lens-correction', { distortion: 0, vignette: 0, chromatic: 0, scale: 100 }],
] as const) {
  const img = uniform(100)
  FILTERS2[id]!.apply(img, params as Record<string, any>)
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
    const [r, g, b] = px(img, x, y)
    assert.ok(Math.abs(r - 100) <= 1 && Math.abs(g - 100) <= 1 && Math.abs(b - 100) <= 1, id + ' keeps a uniform image')
  }
}

console.log('filters: deterministic apply() math verified for blur/median/find-edges/custom-kernel/minimum/maximum/mosaic/high-pass/vignette and FILTERS2 average/offset/distort wrappers.')