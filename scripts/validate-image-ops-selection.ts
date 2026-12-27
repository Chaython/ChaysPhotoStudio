// Headless validation of the pure selection algorithms in
// src/editor/image-ops/selection.ts (the module declares itself DOM-free):
// subject/object/quick/color-range selection, focus area, mask refinement
// and color decontamination over synthetic RGBA images.
import assert from 'node:assert/strict'
import {
  selectSubject, objectSelect, quickSelectRegion, colorRange,
  focusArea, refineMask, decontaminateColors,
} from '../src/editor/image-ops/selection'

interface FakeImg { width: number; height: number; data: Uint8ClampedArray }
const makeImg = (bg: [number, number, number], fg: [number, number, number], fgBox: [number, number, number, number]): FakeImg => {
  const w = 48, h = 48
  const data = new Uint8ClampedArray(w * h * 4)
  for (let p = 0; p < w * h; p++) {
    const x = p % w, y = (p / w) | 0
    const inBox = x >= fgBox[0] && x < fgBox[0] + fgBox[2] && y >= fgBox[1] && y < fgBox[1] + fgBox[3]
    const c = inBox ? fg : bg
    data[p * 4] = c[0]; data[p * 4 + 1] = c[1]; data[p * 4 + 2] = c[2]; data[p * 4 + 3] = 255
  }
  return { width: w, height: h, data }
}
const asImg = (f: FakeImg) => f as unknown as ImageData
const RED: [number, number, number] = [220, 30, 30]
const GRAY: [number, number, number] = [40, 40, 40]
const WHITE: [number, number, number] = [250, 250, 250]
const img = makeImg(GRAY, RED, [14, 14, 20, 20])
const mean = (mask: Uint8ClampedArray, pred: (x: number, y: number) => boolean) => {
  let sum = 0, n = 0
  for (let p = 0; p < mask.length; p++) {
    const x = p % 48, y = (p / 48) | 0
    if (!pred(x, y)) continue
    sum += mask[p]; n++
  }
  return sum / n
}
const inSquare = (x: number, y: number) => x >= 16 && x < 32 && y >= 16 && y < 32

// ---- selectSubject: the red square is far from the border-ring color ----
{
  const mask = selectSubject(asImg(img))
  assert.equal(mask.length, 48 * 48, 'mask covers every pixel')
  assert.ok(mean(mask, inSquare) > mean(mask, (x, y) => !inSquare(x, y)) + 20, 'the subject square outscores the background')
  assert.deepEqual(selectSubject(asImg(img)), mask, 'selectSubject is deterministic')
}

// ---- objectSelect: region model selects inside the box; tiny boxes refuse ----
{
  const mask = objectSelect(asImg(img), 10, 10, 28, 28)
  assert.ok(mean(mask, inSquare) > mean(mask, (x, y) => !inSquare(x, y)), 'object selection favours the box content')
  const tiny = objectSelect(asImg(img), 10, 10, 4, 4)
  assert.ok(tiny.every(v => v === 0), 'boxes under 8px are refused')
}

// ---- quickSelectRegion: brush-limited BFS ----
{
  const uniform = makeImg(RED, RED, [0, 0, 0, 0])
  const mask = quickSelectRegion(asImg(uniform), 24, 24, 10, 5)
  assert.ok(mask[24 * 48 + 24] > 0, 'the seed pixel is selected on a uniform image')
  assert.equal(mask[2 * 48 + 2], 0, 'pixels outside the brush circle stay unselected')
}

// ---- colorRange luminance bands ----
{
  const bands = makeImg(WHITE, [20, 20, 20], [14, 14, 20, 20])
  const shadows = colorRange(asImg(bands), { range: 'shadows', fuzziness: 0 })
  assert.equal(shadows[24 * 48 + 24], 255, 'the dark square is fully selected as shadows')
  assert.equal(shadows[2 * 48 + 2], 0, 'the bright background is not')
  const oof = colorRange(asImg(bands), { range: 'out-of-focus', threshold: 6 })
  assert.deepEqual(oof, focusArea(asImg(bands), { threshold: 6 }), 'out-of-focus delegates to focusArea')
}

// ---- focusArea: sharp edges outscore flat interiors ----
{
  const mask = focusArea(asImg(img), { threshold: 20 })
  const edge = mean(mask, (x, y) => (x === 15 || x === 33 || y === 15 || y === 33) && x >= 14 && x < 34 && y >= 14 && y < 34)
  assert.ok(edge > mean(mask, inSquare) - 1, 'edge response is not below the interior')
}

// ---- refineMask: defaults are identity, feather changes values ----
{
  const seed = new Uint8ClampedArray(48 * 48)
  for (let y = 16; y < 32; y++) for (let x = 16; x < 32; x++) seed[y * 48 + x] = 255
  assert.deepEqual(refineMask(seed, 48, 48, {}), seed, 'no params is the identity')
  const feathered = refineMask(seed, 48, 48, { feather: 3 })
  assert.equal(feathered.length, seed.length, 'feather preserves length')
  assert.ok(feathered.some((v, i) => v !== seed[i]), 'feather actually smooths')
}

// ---- decontaminateColors: amount 0 is a no-op, positive amounts work ----
{
  const copy = makeImg(GRAY, RED, [14, 14, 20, 20])
  const before = Uint8ClampedArray.from(copy.data)
  const mask = new Uint8ClampedArray(48 * 48)
  for (let y = 12; y < 36; y++) for (let x = 12; x < 36; x++) mask[y * 48 + x] = 255
  decontaminateColors(asImg(copy), mask, 0)
  assert.deepEqual(copy.data, before, 'amount 0 changes nothing')
  decontaminateColors(asImg(copy), mask, 80)
  assert.ok(copy.data.some((v, i) => v !== before[i]), 'amount 80 pulls edge colors')
  for (let p = 0; p < 48 * 48; p++) assert.equal(copy.data[p * 4 + 3], 255, 'alpha is untouched')
}

console.log('image-ops-selection: subject/object/quick/color-range selection, focus area, mask refinement and decontamination verified on synthetic images.')