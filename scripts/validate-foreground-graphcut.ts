import assert from 'node:assert/strict'
import { segmentForegroundGraphCut } from '../src/editor/image-ops/foreground-graphcut'

const width = 64
const height = 48
const imageData = new Uint8ClampedArray(width * height * 4)
const region = new Uint8ClampedArray(width * height).fill(255)
const foregroundSeeds = new Uint8Array(width * height)
const backgroundSeeds = new Uint8Array(width * height)
const expected = new Uint8Array(width * height)

const foregroundColor = (x: number, y: number): [number, number, number] => [
  175 + Math.round((x - 15) * 1.2),
  42 + Math.round((y - 10) * 0.35),
  28 + ((x + y) % 5),
]
const backgroundColor: [number, number, number] = [20, 76, 188]

for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = y * width + x
    const p = i * 4
    const inside = x >= 15 && x <= 49 && y >= 10 && y <= 37
    expected[i] = inside ? 1 : 0
    let color: [number, number, number] = inside
      ? foregroundColor(x, y)
      : backgroundColor

    // A half-covered edge pixel simulates a partially transparent boundary.
    if (x === 14 && y >= 17 && y <= 30) {
      const fg = foregroundColor(15, y)
      color = [
        Math.round((fg[0] + backgroundColor[0]) / 2),
        Math.round((fg[1] + backgroundColor[1]) / 2),
        Math.round((fg[2] + backgroundColor[2]) / 2),
      ]
    }

    imageData[p] = color[0]
    imageData[p + 1] = color[1]
    imageData[p + 2] = color[2]
    imageData[p + 3] = 255

    if (x >= 25 && x <= 37 && y >= 18 && y <= 29) foregroundSeeds[i] = 1
    if (x <= 8 || x >= 56 || y <= 4 || y >= 43) backgroundSeeds[i] = 1
  }
}

const image = { width, height, data: imageData } as ImageData
const mask = segmentForegroundGraphCut(image, region, foregroundSeeds, backgroundSeeds)
assert.ok(mask, 'graph cut should return a mask for valid foreground/background scribbles')

let intersection = 0
let union = 0
let truePositive = 0
let falsePositive = 0
let falseNegative = 0
for (let i = 0; i < mask.length; i++) {
  const predicted = mask[i] >= 128
  const actual = expected[i] === 1
  if (predicted && actual) { intersection++; truePositive++ }
  if (predicted || actual) union++
  if (predicted && !actual) falsePositive++
  if (!predicted && actual) falseNegative++
}
const iou = intersection / Math.max(1, union)
const precision = truePositive / Math.max(1, truePositive + falsePositive)
const recall = truePositive / Math.max(1, truePositive + falseNegative)
assert.ok(iou > 0.96, 'graph cut should closely recover the marked foreground rectangle')
assert.ok(precision > 0.97, 'background leakage should remain low')
assert.ok(recall > 0.97, 'the foreground model should retain the marked object')

for (let y = 18; y <= 29; y++) {
  for (let x = 25; x <= 37; x++) {
    assert.equal(mask[y * width + x], 255, 'foreground scribbles must remain fully selected')
  }
}
for (let y = 0; y < height; y++) {
  for (let x = 0; x <= 8; x++) {
    assert.equal(mask[y * width + x], 0, 'background scribbles must remain unselected')
  }
}

const edgeAlphas = Array.from({ length: 14 }, (_, offset) => mask[(18 + offset) * width + 14])
  .filter(alpha => alpha > 12 && alpha < 243)
assert.ok(edgeAlphas.length > 0, 'local colour-line reconstruction should produce partially transparent edge pixels')

const noForeground = segmentForegroundGraphCut(
  image,
  region,
  new Uint8Array(width * height),
  backgroundSeeds,
)
assert.equal(noForeground, null, 'missing foreground marks must not produce a fabricated subject mask')

console.log(JSON.stringify({
  iou: Number(iou.toFixed(4)),
  precision: Number(precision.toFixed(4)),
  recall: Number(recall.toFixed(4)),
  softEdgePixels: edgeAlphas.length,
  foregroundSeedPixels: foregroundSeeds.reduce((sum, value) => sum + value, 0),
  backgroundSeedPixels: backgroundSeeds.reduce((sum, value) => sum + value, 0),
}))


// More difficult benchmark: a large object with a multi-colour gradient and
// a detached background patch that deliberately resembles one part of it.
const hardWidth = 84
const hardHeight = 64
const hardData = new Uint8ClampedArray(hardWidth * hardHeight * 4)
const hardRegion = new Uint8ClampedArray(hardWidth * hardHeight).fill(255)
const hardForeground = new Uint8Array(hardWidth * hardHeight)
const hardBackground = new Uint8Array(hardWidth * hardHeight)
const hardExpected = new Uint8Array(hardWidth * hardHeight)
const ellipse = (x: number, y: number) =>
  ((x - 42) * (x - 42)) / (29 * 29) + ((y - 32) * (y - 32)) / (22 * 22) <= 1

for (let y = 0; y < hardHeight; y++) {
  for (let x = 0; x < hardWidth; x++) {
    const i = y * hardWidth + x
    const p = i * 4
    const inside = ellipse(x, y)
    hardExpected[i] = inside ? 1 : 0
    let color: [number, number, number] = inside
      ? [170 + Math.round(x * 0.9), 35 + Math.round(x * 1.45), 28 + Math.round(y * 0.08)]
      : [24, 78, 178]

    // Background clutter patch resembles the warm left edge of the object.
    if (x >= 9 && x <= 17 && y >= 24 && y <= 39) color = [184, 56, 31]

    hardData[p] = color[0]
    hardData[p + 1] = color[1]
    hardData[p + 2] = color[2]
    hardData[p + 3] = 255

    if (inside && ((x >= 35 && x <= 48 && y >= 28 && y <= 36) ||
        (x >= 26 && x <= 30 && y >= 29 && y <= 34))) hardForeground[i] = 1
    if (x <= 3 || x >= hardWidth - 4 || y <= 3 || y >= hardHeight - 4) hardBackground[i] = 1
    if (x >= 11 && x <= 15 && y >= 28 && y <= 35) hardBackground[i] = 1
  }
}

const hardImage = { width: hardWidth, height: hardHeight, data: hardData } as ImageData
const onePass = segmentForegroundGraphCut(
  hardImage, hardRegion, hardForeground, hardBackground, 1,
)
const twoPass = segmentForegroundGraphCut(
  hardImage, hardRegion, hardForeground, hardBackground, 2,
)
const iterative = segmentForegroundGraphCut(
  hardImage, hardRegion, hardForeground, hardBackground, 4,
)
assert.ok(onePass && twoPass && iterative, 'single-pass and iterative graph cuts should return masks')

function measureMask(mask: Uint8ClampedArray, expectedMask: Uint8Array) {
  let intersection = 0
  let union = 0
  for (let i = 0; i < mask.length; i++) {
    const predicted = mask[i] >= 128
    const actual = expectedMask[i] === 1
    if (predicted && actual) intersection++
    if (predicted || actual) union++
  }
  return intersection / Math.max(1, union)
}

const singlePassIou = measureMask(onePass, hardExpected)
const twoPassIou = measureMask(twoPass, hardExpected)
const iterativeIou = measureMask(iterative, hardExpected)
console.log(JSON.stringify({
  benchmark: 'gradient object plus similar-colour background clutter',
  onePassIoU: Number(singlePassIou.toFixed(4)),
  twoPassIoU: Number(twoPassIou.toFixed(4)),
  iterativeIoU: Number(iterativeIou.toFixed(4)),
  twoPassDelta: Number((twoPassIou - singlePassIou).toFixed(4)),
  fourPassDelta: Number((iterativeIou - singlePassIou).toFixed(4)),
}))
assert.ok(iterativeIou > 0.88,
  'iterative model refinement should recover the gradient object despite similar-colour background clutter')
assert.ok(twoPassIou >= singlePassIou - 0.005,
  'two-pass model refinement must remain within 0.5 IoU points of the single-pass result')
assert.ok(iterativeIou >= singlePassIou - 0.005,
  'four-pass model refinement must remain within 0.5 IoU points of the single-pass result')

for (let i = 0; i < hardForeground.length; i++) {
  if (hardForeground[i]) assert.equal(iterative[i], 255, 'iterative passes must preserve foreground constraints')
  if (hardBackground[i]) assert.equal(iterative[i], 0, 'iterative passes must preserve background constraints')
}

