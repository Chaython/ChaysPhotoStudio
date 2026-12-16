import assert from 'node:assert/strict'
import { perceptualWandMask } from '../src/editor/image-ops/wand'

function makeImage(width: number, height: number, color: (x: number, y: number) => number[]): ImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4
    const c = color(x, y)
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]
    data[i + 3] = c[3] ?? 255
  }
  return { width, height, data } as ImageData
}

const red = [200, 30, 30]
const blue = [20, 30, 220]

// Median sampling must ignore a lone noisy pixel in the sample area.
const noisy = makeImage(5, 3, () => red)
noisy.data.set([...blue, 255], (0 * 5 + 1) * 4)
const median = perceptualWandMask(noisy, 2, 1, {
  tolerance: 0, contiguous: false, sampleRadius: 1,
  sampleMethod: 'median', edgeDetection: 'none',
})
assert.equal(median[1 * 5 + 4], 255, 'median sampling retains the dominant sampled colour')
assert.equal(median[1], 0, 'median sampling rejects an isolated colour outlier')

// Weighted sampling should favour the clicked pixel over a surrounding colour
// transition instead of letting the neighbourhood average pull the sample away.
const gradient = makeImage(5, 3, () => [160, 40, 40])
gradient.data.set([220, 40, 40, 255], (1 * 5 + 2) * 4)
gradient.data.set([220, 40, 40, 255], (1 * 5 + 4) * 4)
const weighted = perceptualWandMask(gradient, 2, 1, {
  tolerance: 2, contiguous: false, sampleRadius: 1,
  sampleMethod: 'weighted', edgeDetection: 'none',
})
const average = perceptualWandMask(gradient, 2, 1, {
  tolerance: 2, contiguous: false, sampleRadius: 1,
  sampleMethod: 'mean', edgeDetection: 'none',
})
assert.equal(weighted[1 * 5 + 4], 255, 'weighted sampling follows the clicked colour')
assert.equal(average[1 * 5 + 4], 0, 'uniform averaging does not overpower a strong local colour transition')

// Lasso mode must actually write a soft boundary pixel. Previously this path
// used min(0, alpha), leaving a zero-valued mask pixel despite computing alpha.
const edge = makeImage(4, 1, x =>
  x === 0 ? [230, 40, 40] : x === 1 ? [220, 40, 40] : [0, 0, 220])
const lasso = perceptualWandMask(edge, 0, 0, {
  tolerance: 0, contiguous: true, sampleRadius: 0,
  adaptive: false, edgeAware: 100, edgeSnap: true,
  edgeDetection: 'lasso', antiAlias: true,
})
assert.ok(lasso[1] > 0 && lasso[1] < 255,
  'lasso writes a partial-alpha boundary pixel instead of dropping it')

// Directional gradients must not block travel along a one-pixel feature.
const thinLine = makeImage(8, 3, (x, y) =>
  y === 1 && x >= 1 && x <= 6 ? [210, 45, 35] : [8, 8, 8])
const thin = perceptualWandMask(thinLine, 1, 1, {
  tolerance: 0, contiguous: true, sampleRadius: 0,
  adaptive: false, antiAlias: false, edgeAware: 100,
  edgeSnap: true, preserveThinFeatures: true,
  edgeDetection: 'detach',
})
for (let x = 1; x <= 6; x++) {
  assert.equal(thin[1 * 8 + x], 255, `thin feature pixel ${x} remains selected`)
}
assert.equal(thin[0 * 8 + 3], 0, 'gradient protection keeps the adjacent background out')

console.log('Magic Wand: median/weighted sampling, soft edges and thin-feature protection passed')
