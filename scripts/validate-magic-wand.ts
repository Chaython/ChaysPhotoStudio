import assert from 'node:assert/strict'
import {
  perceptualWandMask, suggestPerceptualWandTolerances,
  getWandLabCacheStats, resetWandLabCache,
} from '../src/editor/image-ops/wand'
import { deltaE2000 } from '../src/editor/image-ops/color'
import { refineMask } from '../src/editor/image-ops/selection'
import { TOOL_DEFS } from '../src/editor/constants/tools'
import type { PointerInfo, PsDocument } from '../src/editor/types'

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

// Published CIEDE2000 reference pairs catch hue-wrap, achromatic and
// rotation-term regressions that ordinary image fixtures can miss.
const ciede2000Cases: Array<[number[], number[], number]> = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
  [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
  [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
  [[50, 0, 0], [50, -1, 2], 2.3669],
  [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
]
for (const [left, right, expected] of ciede2000Cases) {
  const actual = deltaE2000(left[0], left[1], left[2], right[0], right[1], right[2])
  assert.ok(Math.abs(actual - expected) < 0.0001,
    `CIEDE2000 reference pair expected ${expected}, received ${actual}`)
  const reverse = deltaE2000(right[0], right[1], right[2], left[0], left[1], left[2])
  assert.ok(Math.abs(actual - reverse) < 1e-10, 'CIEDE2000 distance is symmetric')
}
assert.equal(deltaE2000(42, -3, 7, 42, -3, 7), 0,
  'identical Lab colours have zero perceptual distance')

// Fully transparent pixels carry no visible RGB colour. A transparent seed
// selects transparent pixels regardless of their hidden RGB, while an opaque
// seed cannot cross transparent padding even with maximum tolerance.
const transparentFixture = makeImage(5, 1, x =>
  x === 0 ? [250, 0, 250, 0]
    : x === 1 ? [0, 255, 0, 0]
      : x === 2 ? [200, 30, 30, 255]
        : x === 3 ? [255, 0, 255, 0]
          : [200, 30, 30, 255])
const transparentSelection = perceptualWandMask(transparentFixture, 0, 0, {
  tolerance: 0, contiguous: false, sampleRadius: 0, edgeDetection: 'none',
})
assert.equal(transparentSelection[0], 255, 'transparent seed selects its own pixel')
assert.equal(transparentSelection[1], 255, 'transparent seed ignores arbitrary hidden RGB')
assert.equal(transparentSelection[2], 0, 'transparent seed does not select visible pixels')
assert.equal(transparentSelection[3], 255, 'transparent seed selects other transparent pixels')

// Edge protection must ignore arbitrary RGB stored beneath fully transparent
// pixels. Otherwise a contiguous transparency selection can stop at an
// invisible matte-colour transition even though every pixel is equally clear.
const transparentMatteEdge = makeImage(5, 1, x =>
  x < 2 ? [255, 0, 255, 0] : x < 4 ? [0, 255, 0, 0] : [0, 0, 255, 0])
const protectedTransparentSelection = perceptualWandMask(transparentMatteEdge, 0, 0, {
  tolerance: 0, contiguous: true, sampleRadius: 0,
  edgeAware: 100, edgeSnap: true, edgeDetection: 'detach',
})
assert.ok(protectedTransparentSelection.every(value => value === 255),
  'contiguous edge-protected transparency selection ignores invisible RGB matte transitions')
const opaqueSelection = perceptualWandMask(transparentFixture, 2, 0, {
  tolerance: 100, contiguous: false, sampleRadius: 0, edgeDetection: 'none',
})
assert.equal(opaqueSelection[0], 0, 'opaque seed excludes transparent matte pixels at max tolerance')
assert.equal(opaqueSelection[1], 0, 'opaque seed excludes transparent pixels with unrelated hidden RGB')
assert.equal(opaqueSelection[2], 255, 'opaque seed still selects matching visible pixels')
assert.equal(opaqueSelection[3], 0, 'opaque seed cannot leak through transparent padding')

// A transparent click remains a transparency sample with the default 3x3
// neighbourhood, even when an opaque pixel touches the sample radius. This
// must hold for every seed aggregation method.
const transparentEdge = makeImage(3, 3, (x, y) =>
  x === 2 && y === 1 ? [220, 40, 40, 255]
    : [(x * 71 + y * 29) % 256, (x * 31 + y * 83) % 256, (x * 97 + y * 13) % 256, 0])
for (const sampleMethod of ['mean', 'median', 'weighted'] as const) {
  const selection = perceptualWandMask(transparentEdge, 1, 1, {
    tolerance: 0, contiguous: false, sampleRadius: 1,
    sampleMethod, edgeDetection: 'none',
  })
  assert.equal(selection[4], 255, `transparent seed remains selected with ${sampleMethod} sampling`)
  assert.equal(selection[5], 0, `adjacent visible pixel is excluded with ${sampleMethod} sampling`)
  assert.equal(selection.filter((value, index) => index !== 5 && value >= 128).length, 8,
    `all transparent pixels remain selected with ${sampleMethod} sampling`)
}

// Low-opacity but visible samples must retain their actual RGB colour.
// A denominator floor would incorrectly pull their Lab colour toward black.
const lowAlphaSample = makeImage(3, 1, x => [180, 55, 35, x === 1 ? 8 : 8])
const opaqueSample = makeImage(3, 1, () => [180, 55, 35, 255])
const lowAlphaMask = perceptualWandMask(lowAlphaSample, 1, 0, {
  tolerance: 0, contiguous: false, sampleRadius: 0, edgeDetection: 'none',
})
const opaqueSampleMask = perceptualWandMask(opaqueSample, 1, 0, {
  tolerance: 0, contiguous: false, sampleRadius: 0, edgeDetection: 'none',
})
assert.deepEqual([...lowAlphaMask], [...opaqueSampleMask],
  'visible low-opacity seed keeps the same colour match as its opaque RGB equivalent')

// A visible click whose sample disc mostly contains transparent padding must
// stay a visible-colour seed rather than averaging below the transparency
// threshold and selecting the empty surrounding pixels instead.
const paddedLowAlpha = makeImage(3, 3, (x, y) =>
  x === 1 && y === 1 ? [180, 55, 35, 10] : [0, 0, 0, 0])
for (const sampleMethod of ['mean', 'weighted', 'median'] as const) {
  const paddedSelection = perceptualWandMask(paddedLowAlpha, 1, 1, {
    tolerance: 0, contiguous: false, sampleRadius: 1,
    sampleMethod, edgeDetection: 'none',
  })
  assert.equal(paddedSelection[4], 255,
    `visible clicked seed stays selected with ${sampleMethod} sampling over transparent padding`)
  assert.equal(paddedSelection.filter((value, index) => index !== 4 && value >= 128).length, 0,
    `transparent sample padding is not selected as a transparency match with ${sampleMethod} sampling`)
}

// Hidden RGB under invisible pixels must never influence an opaque seed's
// mean or weighted colour sample. Only the alpha estimate may include them.
const makeMatteVariant = (matte: number[]) => makeImage(5, 1, x =>
  x === 1 || x === 3 ? [...matte, 0] : [200, 40, 40, 255])
for (const sampleMethod of ['mean', 'weighted'] as const) {
  const magentaMatte = perceptualWandMask(makeMatteVariant([255, 0, 255]), 2, 0, {
    tolerance: 0, contiguous: false, sampleRadius: 1,
    sampleMethod, edgeDetection: 'none',
  })
  const greenMatte = perceptualWandMask(makeMatteVariant([0, 255, 0]), 2, 0, {
    tolerance: 0, contiguous: false, sampleRadius: 1,
    sampleMethod, edgeDetection: 'none',
  })
  assert.deepEqual([...magentaMatte], [...greenMatte],
    `invisible matte RGB cannot change an opaque ${sampleMethod} seed sample`)
}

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

// Lasso boundary pixels whose alpha is at least 128 are selected by the
// engine. They must consume the shared maximum-region budget, not bypass it.
const lassoCapFixture = makeImage(7, 7, (x, y) => {
  const distance = Math.max(Math.abs(x - 3), Math.abs(y - 3))
  return distance <= 1 ? [210, 45, 35] : distance === 2 ? [20, 30, 220] : [8, 8, 8]
})
for (const pixelCap of [1, 2, 4]) {
  const cappedLasso = perceptualWandMask(lassoCapFixture, 3, 3, {
    tolerance: 0, contiguous: true, sampleRadius: 0, adaptive: false,
    antiAlias: true, edgeAware: 100, edgeSnap: true,
    edgeDetection: 'lasso', preserveThinFeatures: false,
    maxRegionPixels: pixelCap,
  })
  assert.equal(cappedLasso[3 * 7 + 3], 255,
    `lasso cap ${pixelCap} keeps the clicked seed solid`)
  assert.equal(cappedLasso.filter(value => value >= 128).length, pixelCap,
    `lasso boundary pixels share the ${pixelCap}-pixel solid budget`)
}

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

// Along a two-pixel diagonal strip the edge tangent itself is diagonal.
// Projecting signed Sobel gradients onto the travel direction cancels the
// perpendicular barrier, so the feature remains connected instead of only
// retaining its clicked pixel.
const diagonalStrip = makeImage(15, 15, (x, y) =>
  (y === x || y === x + 1) && x >= 2 && x <= 12 ? [210, 45, 35] : [8, 8, 8])
const diagonalStripMask = perceptualWandMask(diagonalStrip, 2, 2, {
  tolerance: 0, contiguous: true, sampleRadius: 0,
  adaptive: false, antiAlias: false, edgeAware: 100,
  edgeSnap: true, preserveThinFeatures: false,
  edgeDetection: 'detach', diagonal: true,
})
for (let i = 2; i <= 11; i++) {
  assert.equal(diagonalStripMask[i * 15 + i], 255,
    `diagonal feature pixel ${i} stays reachable along its tangent`)
}
assert.equal(diagonalStripMask[7 * 15 + 8], 0,
  'diagonal edge projection still blocks crossing into the background')

// A candidate first encountered across a strong directional edge must remain
// eligible for a later approach along the edge's tangent. Marking it visited
// before testing the barrier incorrectly prevented that alternate route.
const edgeDetour = makeImage(5, 3, (x, y) =>
  ((y === 0 && x <= 1) || (y >= 1 && x <= 3))
    ? [210, 45, 35] : [8, 8, 8])
const detourMask = perceptualWandMask(edgeDetour, 2, 2, {
  tolerance: 25, contiguous: true, sampleRadius: 0,
  adaptive: false, antiAlias: false, edgeAware: 50,
  edgeSnap: true, preserveThinFeatures: false,
  edgeDetection: 'detach',
})
assert.equal(detourMask[1 * 5 + 2], 255,
  'edge candidate remains reachable by an alternate direction after initial edge rejection')
assert.equal(detourMask[1 * 5 + 3], 0,
  'alternate edge traversal does not leak into the background')

// Lasso mode first leaves a soft edge fringe when the candidate is approached
// across the barrier. A later safe approach must promote it to a solid pixel.
const lassoDetourMask = perceptualWandMask(edgeDetour, 2, 2, {
  tolerance: 25, contiguous: true, sampleRadius: 0,
  adaptive: false, antiAlias: true, edgeAware: 50,
  edgeSnap: true, preserveThinFeatures: false,
  edgeDetection: 'lasso',
})
assert.equal(lassoDetourMask[1 * 5 + 2], 255,
  'lasso alternate path promotes a previously soft edge pixel to a solid selection')
assert.ok(lassoDetourMask[1 * 5 + 4] < 128,
  'lasso alternate traversal does not select the far-side background')

// Multi-click sampling unions independent colour regions instead of averaging
// them into an intermediate hue; Ctrl-click exclusion removes only that colour.
const colourBands = makeImage(9, 1, x =>
  x < 3 ? [210, 35, 35] : x < 6 ? [35, 190, 45] : [35, 55, 215])
const sampledUnion = perceptualWandMask(colourBands, 1, 0, {
  tolerance: 0, contiguous: false, sampleRadius: 0, edgeDetection: 'none',
  samplePoints: [{ x: 1, y: 0 }, { x: 7, y: 0 }],
  excludeSamples: [{ x: 7, y: 0 }],
})
assert.equal(sampledUnion[1], 255, 'multi-sample union keeps the first sampled colour')
assert.equal(sampledUnion[7], 0, 'excluded sample colour is removed from the union')
assert.equal(sampledUnion[4], 0, 'un-sampled intermediate colour remains excluded')

// The region cap is global across independent Shift-click samples, not a
// fresh allowance for every colour region.
const cappedBands = makeImage(6, 1, x =>
  x < 2 ? [220, 35, 35] : x < 4 ? [35, 190, 45] : [35, 55, 220])
const cappedMultiSample = perceptualWandMask(cappedBands, 0, 0, {
  tolerance: 0, contiguous: true, sampleRadius: 0, edgeDetection: 'none',
  samplePoints: [{ x: 0, y: 0 }, { x: 4, y: 0 }],
  maxRegionPixels: 3,
})
assert.equal(cappedMultiSample.filter(value => value >= 128).length, 3,
  'multi-sample regions share one global maximum-pixel budget')
assert.equal(cappedMultiSample[2], 0, 'un-sampled colour remains outside the capped union')

// Every distinct Shift-click seed is reserved before the first region spends
// the shared budget, so later sampled colours cannot be starved by a large
// earlier region.
const reservedSeedBands = makeImage(8, 1, x =>
  x < 4 ? [220, 35, 35] : [35, 55, 220])
const reservedSeedSelection = perceptualWandMask(reservedSeedBands, 0, 0, {
  tolerance: 0, contiguous: true, sampleRadius: 0, edgeDetection: 'none',
  samplePoints: [{ x: 0, y: 0 }, { x: 7, y: 0 }],
  maxRegionPixels: 2,
})
assert.equal(reservedSeedSelection[0], 255, 'first Shift-click seed is retained under the shared cap')
assert.equal(reservedSeedSelection[7], 255, 'later Shift-click seed is reserved before the first region consumes the cap')
assert.equal(reservedSeedSelection.filter(value => value >= 128).length, 2,
  'reserving multiple Shift-click seeds never exceeds the shared pixel budget')

// Non-contiguous selection with a safety cap must retain the closest colour
// matches, not whichever pixels happen to occur first in raster order.
const rankedColours = makeImage(5, 1, x =>
  x === 0 ? [120, 0, 0] : x === 1 ? [180, 0, 0] : x === 2 ? [20, 0, 0]
    : x === 3 ? [200, 0, 0] : [220, 0, 0])
const rankedSelection = perceptualWandMask(rankedColours, 4, 0, {
  tolerance: 100, contiguous: false, sampleRadius: 0,
  antiAlias: false, edgeDetection: 'none', maxRegionPixels: 2,
})
assert.equal(rankedSelection[4], 255, 'non-contiguous cap always retains the clicked seed')
assert.equal(rankedSelection[3], 255, 'non-contiguous cap prefers the closest additional colour')
assert.equal(rankedSelection[0], 0, 'non-contiguous cap excludes an earlier but less similar pixel')
assert.equal(rankedSelection[2], 0, 'non-contiguous cap excludes the least similar pixel')

// When equally good matches exceed the cap, the clicked seed must win its
// tie-break rather than losing to an earlier pixel in raster order.
const tiedColours = makeImage(5, 1, () => [140, 40, 40])
const tiedSeedSelection = perceptualWandMask(tiedColours, 4, 0, {
  tolerance: 0, contiguous: false, sampleRadius: 0,
  antiAlias: false, edgeDetection: 'none', maxRegionPixels: 1,
})
assert.equal(tiedSeedSelection[4], 255,
  'non-contiguous cap always retains the clicked seed when matches tie')
assert.equal(tiedSeedSelection.filter(value => value >= 128).length, 1,
  'clicked-seed priority does not exceed the configured solid-pixel budget')

// Colour and luminance tolerances are independent axes: one can accept a
// chroma shift while rejecting a brightness shift, and vice versa.
const toleranceFixture = makeImage(3, 1, x =>
  x === 0 ? [200, 40, 40] : x === 1 ? [160, 32, 32] : [200, 40, 70])
const chromaOnly = perceptualWandMask(toleranceFixture, 0, 0, {
  tolerance: 32, colorTolerance: 100, luminanceTolerance: 0,
  contiguous: false, sampleRadius: 0, edgeDetection: 'none',
})
assert.equal(chromaOnly[1], 0, 'strict luminance tolerance rejects a darker shade')
assert.equal(chromaOnly[2], 255, 'loose colour tolerance accepts a near-equal-luminance hue shift')
const luminanceFixture = makeImage(3, 1, x =>
  x === 0 ? [100, 100, 100] : x === 1 ? [130, 130, 130] : [130, 90, 90])
const luminanceOnly = perceptualWandMask(luminanceFixture, 0, 0, {
  tolerance: 32, colorTolerance: 0, luminanceTolerance: 100,
  contiguous: false, sampleRadius: 0, edgeDetection: 'none',
})
assert.equal(luminanceOnly[1], 255, 'loose luminance tolerance accepts a neutral brightness shift')
assert.equal(luminanceOnly[2], 0, 'strict colour tolerance rejects a chroma shift')

// Fine-detail preservation should restore a narrow mask strand that normal
// smoothing would soften, but only when the source image supplies strong local
// edge evidence for that detail.
const strandMask = new Uint8ClampedArray(9 * 9)
for (let y = 2; y <= 6; y++) strandMask[y * 9 + 4] = 255
const strandGuide = makeImage(9, 9, x =>
  x === 4 ? [240, 240, 240] : [12, 12, 12])
const softenedStrand = refineMask(strandMask, 9, 9, { radius: 1.2, smooth: 1 })
const protectedStrand = refineMask(strandMask, 9, 9, {
  radius: 1.2, smooth: 1, detailPreserve: 100, guide: strandGuide,
})
assert.ok(protectedStrand[4 * 9 + 4] > softenedStrand[4 * 9 + 4],
  'guided fine-detail refinement retains narrow high-contrast strand detail')

// Lock Reference Colour must hold the seed model fixed even when adaptive
// region matching is otherwise enabled.
const gradualGradient = makeImage(32, 1, x => {
  const value = 70 + x * 2
  return [value, value, value]
})
const referenceLocked = perceptualWandMask(gradualGradient, 0, 0, {
  tolerance: 10, contiguous: true, sampleRadius: 0,
  adaptive: true, lockReference: true, edgeDetection: 'none',
})
const fixedSeed = perceptualWandMask(gradualGradient, 0, 0, {
  tolerance: 10, contiguous: true, sampleRadius: 0,
  adaptive: false, edgeDetection: 'none',
})
assert.deepEqual([...referenceLocked], [...fixedSeed],
  'Lock Reference Colour disables adaptive region drift')

// Automatic tolerance suggestions are bounded and confidence-tagged; a flat
// neighborhood should recommend conservative starting values rather than a
// broad selection threshold.
const flatSuggestion = suggestPerceptualWandTolerances(makeImage(5, 5, () => [120, 120, 120]), 2, 2, 2)
assert.ok(flatSuggestion.colorTolerance >= 2 && flatSuggestion.colorTolerance <= 100)
assert.ok(flatSuggestion.luminanceTolerance >= 2 && flatSuggestion.luminanceTolerance <= 100)
assert.equal(flatSuggestion.confidence, 'high', 'a fully sampled neighbourhood reports high confidence')
// A zero-sized image falls back to a conservative default suggestion.
assert.deepEqual(suggestPerceptualWandTolerances({ width: 0, height: 0, data: new Uint8ClampedArray(0) } as ImageData, 0, 0),
  { colorTolerance: 24, luminanceTolerance: 24, confidence: 'low' }, 'a zero-sized image returns the default suggestion')
// A small fully-opaque neighbourhood lands in the medium-confidence band.
assert.equal(suggestPerceptualWandTolerances(makeImage(3, 3, () => [120, 120, 120]), 1, 1, 2).confidence, 'medium', 'a small neighbourhood reports medium confidence')
// An opaque click surrounded only by transparent pixels has no visible
// comparison samples, so the percentile falls back to 0 (conservative).
{
  const surrounded = makeImage(3, 3, (x, y) => x === 1 && y === 1 ? [120, 120, 120, 255] : [0, 0, 0, 0])
  const suggestion = suggestPerceptualWandTolerances(surrounded, 1, 1, 2)
  assert.equal(suggestion.colorTolerance, 2, 'transparent neighbours fall back to the minimum colour tolerance')
  assert.equal(suggestion.confidence, 'low', 'no visible comparison samples report low confidence')
}

// A transparent click has no visible colour of its own. Hidden matte RGB and
// nearby opaque pixels must not fabricate a broad high-confidence tolerance
// suggestion for the transparency class.
const transparentSuggestionFixture = makeImage(5, 5, (x, y) =>
  x === 2 && y === 2 ? [255, 0, 255, 0]
    : (x === 1 && y === 2) || (x === 3 && y === 2) ? [220, 30, 30, 255]
      : [255, 0, 255, 0])
const transparentSuggestion = suggestPerceptualWandTolerances(transparentSuggestionFixture, 2, 2, 2)
assert.equal(transparentSuggestion.colorTolerance, 2,
  'transparent seed suggestion keeps colour tolerance conservative')
assert.equal(transparentSuggestion.luminanceTolerance, 2,
  'transparent seed suggestion keeps luminance tolerance conservative')
assert.equal(transparentSuggestion.confidence, 'low',
  'transparent seed suggestion reports low confidence')

// The maximum-region guard must apply even when adaptive region matching is
// disabled; exactly the configured number of pixels can be accepted.
const flat = makeImage(8, 1, () => [120, 120, 120])
const capped = perceptualWandMask(flat, 3, 0, {
  tolerance: 100, contiguous: true, sampleRadius: 0,
  adaptive: false, antiAlias: false, edgeDetection: 'none',
  maxRegionPixels: 3,
})
assert.equal(capped.filter(value => value >= 128).length, 3,
  'maximum region cap stops a contiguous flood at the configured pixel count')

// ---- Background / Include Enclosed Holes region mode ----------------
// Clicking the outer paper of a wordmark fills matching counters inside the
// glyph rings, while an unrelated matching paper region on the far side of a
// border-to-border divider (which touches the document edge) stays out.
const paper = [238, 238, 232]
const solidInk = [22, 22, 26]
const bgFixture = makeImage(22, 12, (x, y) => {
  const inRing = (x1: number, x2: number, y1: number, y2: number) =>
    x >= x1 && x <= x2 && y >= y1 && y <= y2 &&
    (x === x1 || x === x2 || y === y1 || y === y2)
  if (x === 14) return solidInk // divider; x=15..21 is a separate border-touching paper region
  if (inRing(2, 6, 2, 8) || inRing(8, 12, 3, 7)) return solidInk
  return paper
})
const crispWand = {
  tolerance: 0, sampleRadius: 0, adaptive: false, antiAlias: false,
  edgeDetection: 'none' as const, edgeAware: 0,
}
const solidCount = (mask: Uint8ClampedArray) =>
  mask.reduce((count, value) => count + (value >= 128 ? 1 : 0), 0)
const bgAt = (mask: Uint8ClampedArray, x: number, y: number) => mask[y * 22 + x]
const connectedPaper = perceptualWandMask(bgFixture, 0, 0, {
  ...crispWand, contiguous: true,
})
const globalPaper = perceptualWandMask(bgFixture, 0, 0, {
  ...crispWand, contiguous: false,
})
const backgroundPaper = perceptualWandMask(bgFixture, 0, 0, {
  ...crispWand, contiguous: true, selectionMode: 'background',
})
assert.equal(solidCount(connectedPaper), 108,
  'Connected mode selects only the clicked outer paper component')
assert.equal(solidCount(globalPaper), 216,
  'All Similar mode selects every matching paper pixel')
assert.equal(solidCount(backgroundPaper), 132,
  'Background mode selects the clicked component plus both enclosed counters only')
assert.equal(bgAt(backgroundPaper, 4, 5), 255,
  'Background mode fills the first enclosed counter')
assert.equal(bgAt(backgroundPaper, 10, 5), 255,
  'Background mode fills every enclosed matching counter')
assert.equal(bgAt(connectedPaper, 4, 5), 0,
  'Connected mode keeps the enclosed counter unselected')
assert.equal(bgAt(backgroundPaper, 5, 2), 0,
  'Background mode never selects the enclosing glyph ink')
assert.equal(bgAt(backgroundPaper, 18, 5), 0,
  'Background mode excludes matching regions that touch the document border')
assert.equal(bgAt(globalPaper, 18, 5), 255,
  'All Similar mode includes the border-touching matching region')
for (const diagonal of [false, true]) {
  const diagonalBackground = perceptualWandMask(bgFixture, 0, 0, {
    ...crispWand, contiguous: true, selectionMode: 'background', diagonal,
  })
  assert.equal(solidCount(diagonalBackground), 132,
    `Background mode keeps enclosed counters with diagonal=${diagonal}`)
}
const cappedBackground = perceptualWandMask(bgFixture, 0, 0, {
  ...crispWand, contiguous: true, selectionMode: 'background', maxRegionPixels: 112,
})
assert.equal(solidCount(cappedBackground), 112,
  'enclosed-counter fill shares the maximum-region budget with the clicked component')
assert.equal(bgAt(cappedBackground, 10, 5), 0,
  'later enclosed counters are not filled after the shared cap is spent')

// Explicit selectionMode supersedes the legacy contiguous boolean, both ways.
assert.equal(solidCount(perceptualWandMask(bgFixture, 0, 0, {
  ...crispWand, contiguous: false, selectionMode: 'contiguous',
})), 108, 'selectionMode=contiguous overrides legacy contiguous:false')
assert.equal(solidCount(perceptualWandMask(bgFixture, 0, 0, {
  ...crispWand, contiguous: true, selectionMode: 'global',
})), 216, 'selectionMode=global overrides legacy contiguous:true')
assert.equal(solidCount(perceptualWandMask(bgFixture, 0, 0, {
  ...crispWand, contiguous: false, selectionMode: 'background',
})), 132, 'selectionMode=background overrides legacy contiguous:false')

// Anti-aliased counter boundaries: the enclosed core is filled and the soft
// transition around it is preserved, without counting fringe as solid pixels.
const aaPaper = [240, 240, 240]
const aaSoft = [212, 212, 212]
const aaInk = [24, 24, 24]
const aaFixture = makeImage(11, 11, (x, y) => {
  const onRing = (x1: number, x2: number, y1: number, y2: number) =>
    x >= x1 && x <= x2 && y >= y1 && y <= y2 &&
    (x === x1 || x === x2 || y === y1 || y === y2)
  if (onRing(2, 8, 2, 8)) return aaInk
  if (onRing(3, 7, 3, 7)) return aaSoft
  return aaPaper
})
const aaOptions = {
  tolerance: 10, sampleRadius: 0, adaptive: false, antiAlias: true,
  edgeDetection: 'none' as const, contiguous: true,
}
const aaConnected = perceptualWandMask(aaFixture, 0, 0, aaOptions)
const aaBackground = perceptualWandMask(aaFixture, 0, 0, {
  ...aaOptions, selectionMode: 'background', diagonal: true,
})
assert.equal(solidCount(aaConnected), 72,
  'Connected mode selects only the outer anti-aliased-safe paper')
assert.equal(solidCount(aaBackground), 81,
  'Background mode adds only the solid counter core, not the soft fringe, to the solid count')
assert.equal(aaBackground[5 * 11 + 5], 255,
  'Background mode fills the enclosed anti-aliased counter core')
assert.ok(aaBackground[3 * 11 + 4] > 0 && aaBackground[3 * 11 + 4] < 128,
  'Background mode preserves the anti-aliased transition around an enclosed counter')
assert.equal(aaConnected[3 * 11 + 4], 0,
  'Connected mode does not select the enclosed counter fringe')

// The Magic Wand tool definition exposes the three-way region selector.
const wandDef = TOOL_DEFS.find(def => def.id === 'magic-wand')
assert.equal(wandDef?.defaults?.selectionMode, 'contiguous',
  'Magic Wand defaults to the Connected region mode')
const regionControl = wandDef?.options?.find(control => control.key === 'selectionMode')
assert.equal(regionControl?.type, 'select')
assert.deepEqual(regionControl?.options?.map(option => option.value),
  ['contiguous', 'global', 'background'],
  'Magic Wand exposes Connected, All Similar and Background region modes')

// Repeated clicks against an unchanged source reuse a bounded, lazily
// populated Lab analysis. A changed revision key replaces the cached source.
const cacheFixture = makeImage(600, 600, (x, y) =>
  x >= 298 && x <= 302 && y >= 298 && y <= 302 ? [220, 40, 40] : [8, 8, 8])
resetWandLabCache()
const cacheOptions = {
  tolerance: 0, contiguous: true, sampleRadius: 0, adaptive: false,
  edgeDetection: 'none' as const, analysisKey: 'wand-cache-source-a',
}
perceptualWandMask(cacheFixture, 300, 300, cacheOptions)
const firstCache = getWandLabCacheStats()
perceptualWandMask(cacheFixture, 301, 301, cacheOptions)
const reusedCache = getWandLabCacheStats()
assert.equal(firstCache.misses, 1, 'first unchanged source creates one Lab cache entry')
assert.equal(reusedCache.hits, 1, 'second click reuses the source Lab analysis')
perceptualWandMask(cacheFixture, 301, 301, { ...cacheOptions, analysisKey: 'wand-cache-source-b' })
assert.equal(getWandLabCacheStats().misses, 2, 'source revision change replaces the cached Lab analysis')
resetWandLabCache()

// Photographic tonal transitions should produce a stable, monotonic
// anti-aliased boundary rather than alternating hard/soft pixels or halos.
const photoRamp = makeImage(7, 1, x => {
  const value = 100 + x * 12
  return [value, value, value]
})
const photoRampMask = perceptualWandMask(photoRamp, 0, 0, {
  tolerance: 20, contiguous: false, sampleRadius: 0,
  antiAlias: true, edgeDetection: 'none',
})
for (let x = 1; x < photoRampMask.length; x++) {
  assert.ok(photoRampMask[x] <= photoRampMask[x - 1],
    `photographic ramp boundary remains monotonic at pixel ${x}`)
}
assert.ok(photoRampMask.some(value => value > 0 && value < 255),
  'photographic ramp produces at least one partially covered anti-aliased pixel')
const hardPhotoRampMask = perceptualWandMask(photoRamp, 0, 0, {
  tolerance: 20, contiguous: false, sampleRadius: 0,
  antiAlias: false, edgeDetection: 'none',
})
assert.ok(hardPhotoRampMask.every(value => value === 0 || value === 255),
  'anti-aliasing disabled produces a hard binary photographic boundary')

// A low-contrast subject interior may drift gently, but a distinct background
// transition must remain excluded when the flood reaches the subject edge.
const photoBoundary = makeImage(12, 3, (x, y) => {
  if (x < 7) {
    const value = 112 + x * 2 + y
    return [value, value, value]
  }
  const value = 164 + y
  return [value, value, value]
})
const photoSubject = perceptualWandMask(photoBoundary, 1, 1, {
  tolerance: 24, contiguous: true, sampleRadius: 0,
  adaptive: true, edgeAware: 75, edgeSnap: true,
  preserveThinFeatures: true, edgeDetection: 'detach', antiAlias: true,
})
for (let y = 0; y < 3; y++) {
  assert.ok(photoSubject[y * 12 + 6] > 0,
    'low-contrast photographic subject edge remains represented')
  assert.equal(photoSubject[y * 12 + 7], 0,
    'distinct photographic background remains outside the subject selection')
}

// A non-contiguous pixel cap must preserve anti-aliased fringe pixels
// attached to the retained solid selection, rather than rebuilding a jagged
// binary edge when the cap is reached.
const cappedPhotoRamp = makeImage(7, 1, x => {
  const value = 100 + x * 3
  return [value, value, value]
})
const uncappedPhotoRampMask = perceptualWandMask(cappedPhotoRamp, 0, 0, {
  tolerance: 0, contiguous: false, sampleRadius: 0,
  antiAlias: true, edgeDetection: 'none',
})
const cappedPhotoRampMask = perceptualWandMask(cappedPhotoRamp, 0, 0, {
  tolerance: 0, contiguous: false, sampleRadius: 0,
  antiAlias: true, edgeDetection: 'none', maxRegionPixels: 3,
})
const softRampPixel = uncappedPhotoRampMask.findIndex(value => value > 0 && value < 128)
assert.ok(softRampPixel >= 0, 'uncapped photographic ramp has an anti-aliased fringe')
assert.ok(cappedPhotoRampMask[softRampPixel] > 0 && cappedPhotoRampMask[softRampPixel] < 128,
  'pixel cap preserves the anti-aliased fringe beside the retained solid core')

// Magic Wand interaction layer: switching documents while the tool remains
// active must discard the old document's samples, pending preview timer and
// tinted overlay before any option change or click in the new document.
{
  const { engine } = await import('../src/editor/engine/engine')
  const { useEditorStore } = await import('../src/editor/store')
  const { magicWandTool } = await import('../src/editor/tools/wand')
  const savedEngine = {
    magicWand: engine.magicWand,
    computeWandMask: engine.computeWandMask,
    suggestWandTolerances: engine.suggestWandTolerances,
    pokeOverlay: engine.pokeOverlay,
    docs: engine.docs,
    activeId: (engine as unknown as { _activeId: string | null })._activeId,
  }
  const store = useEditorStore.getState()
  const savedStore = {
    activeDocId: store.activeDocId,
    activeTool: store.activeTool,
    magicWandOptions: store.toolOptions['magic-wand'],
  }
  try {
    const docs = [
      { id: 'wand-doc-a', width: 4, height: 4, layers: [] },
      { id: 'wand-doc-b', width: 4, height: 4, layers: [] },
    ] as unknown as PsDocument[]
    engine.docs = docs
    ;(engine as unknown as { _activeId: string | null })._activeId = 'wand-doc-a'
    useEditorStore.setState(state => ({
      activeDocId: 'wand-doc-a',
      activeTool: 'magic-wand',
      toolOptions: {
        ...state.toolOptions,
        'magic-wand': {
          ...state.toolOptions['magic-wand'],
          tolerance: 32,
          autoTolerance: false,
        },
      },
    }))
    const committed: { x: number; y: number; opts: Record<string, any> }[] = []
    const previews: { x: number; y: number; opts: Record<string, any> }[] = []
    let pokes = 0
    engine.magicWand = async (x, y, opts) => {
      committed.push({ x, y, opts: opts as unknown as Record<string, any> })
    }
    engine.computeWandMask = async (x, y, opts) => {
      previews.push({ x, y, opts: opts as unknown as Record<string, any> })
      return new Uint8ClampedArray(16).fill(255)
    }
    engine.suggestWandTolerances = () => ({
      colorTolerance: 32, luminanceTolerance: 32, confidence: 'high',
    })
    engine.pokeOverlay = () => { pokes++ }
    const pointer = (docX: number, docY: number, overrides: Partial<PointerInfo> = {}): PointerInfo => ({
      docX, docY, rawX: docX, rawY: docY,
      shift: false, alt: false, ctrl: false, meta: false,
      pressure: 1, tiltX: 0, tiltY: 0, twist: 0,
      button: 0, pointerType: 'mouse',
      isStart: true, isEnd: false,
      ...overrides,
    })
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

    // Region selection keeps the legacy contiguous boolean synchronized for
    // older presets and secondary wand consumers.
    const wandStore = useEditorStore.getState()
    wandStore.setToolOption('magic-wand', 'selectionMode', 'background')
    assert.equal(useEditorStore.getState().toolOptions['magic-wand'].selectionMode, 'background')
    assert.equal(useEditorStore.getState().toolOptions['magic-wand'].contiguous, true,
      'Background mode keeps the legacy contiguous flag true')
    wandStore.setToolOption('magic-wand', 'contiguous', false)
    assert.equal(useEditorStore.getState().toolOptions['magic-wand'].selectionMode, 'global',
      'legacy contiguous:false maps to All Similar')
    wandStore.setToolOption('magic-wand', 'selectionMode', 'background')
    assert.equal(useEditorStore.getState().toolOptions['magic-wand'].contiguous, true,
      'selecting Background clears the legacy non-contiguous flag')
    wandStore.setToolOption('magic-wand', 'selectionMode', 'contiguous')

    magicWandTool.onPointerDown!(pointer(1, 1))
    magicWandTool.onPointerDown!(pointer(2, 2, { shift: true }))
    assert.equal(committed.length, 2, 'both clicks commit a Magic Wand selection')
    assert.equal(committed[1].opts.samplePoints?.length, 2,
      'Shift-click adds a second sample point in the original document')
    await wait(160)
    assert.equal(previews.length, 1, 'settled multi-sample click renders a preview')
    const pokesBeforeSwitch = pokes

    ;(engine as unknown as { _activeId: string | null })._activeId = 'wand-doc-b'
    useEditorStore.setState({ activeDocId: 'wand-doc-b' })
    assert.ok(pokes > pokesBeforeSwitch, 'document switch clears the preview and repaints the overlay')
    assert.doesNotThrow(() => {
      magicWandTool.renderOverlay!(
        {} as unknown as CanvasRenderingContext2D,
        { zoom: 1, panX: 0, panY: 0, autoFit: true } as never,
        4, 4, null,
      )
    }, 'old document preview mask is discarded after switching documents')

    useEditorStore.getState().setToolOption('magic-wand', 'tolerance', 45)
    await wait(160)
    assert.equal(previews.length, 1,
      'option changes in the new document do not re-run the old document seed')

    magicWandTool.onPointerDown!(pointer(3, 3, { ctrl: true }))
    assert.equal(committed.length, 3, 'click in the new document commits a fresh selection')
    assert.equal(committed[2].opts.samplePoints?.length, 1,
      'document switch clears Shift-click sample points from the old document')
    assert.deepEqual(committed[2].opts.samplePoints?.[0], { x: 3, y: 3 },
      'new document click samples its own location')
    assert.equal(committed[2].opts.excludeSamples?.length, 0,
      'Ctrl-click in a new document starts fresh instead of excluding an old sample')

    useEditorStore.getState().setToolOption('magic-wand', 'selectionMode', 'background')
    await wait(160)
    assert.equal(previews.length, 2,
      'changing Region to Background refreshes the live preview')
    const backgroundPreview = previews[previews.length - 1]
    assert.equal(backgroundPreview.opts.selectionMode, 'background',
      'Background preview asks the engine for background region mode')
    assert.equal(backgroundPreview.opts.contiguous, true,
      'Background preview keeps the legacy contiguous flag true')
    magicWandTool.onPointerDown!(pointer(1, 2))
    const backgroundCommit = committed[committed.length - 1]
    assert.equal(backgroundCommit.opts.selectionMode, 'background',
      'Background click commits selectionMode=background')
    assert.equal(backgroundCommit.opts.contiguous, true,
      'Background click keeps the legacy contiguous flag true')

    // A persisted legacy option record with only contiguous:false still maps
    // to All Similar when selectionMode is absent.
    const currentWandOptions = useEditorStore.getState().toolOptions['magic-wand']
    useEditorStore.setState(state => ({
      toolOptions: {
        ...state.toolOptions,
        'magic-wand': {
          ...currentWandOptions, selectionMode: undefined, contiguous: false,
          tolerance: 40, autoTolerance: false,
        },
      },
    }))
    await wait(160)
    const legacyPreview = previews[previews.length - 1]
    assert.equal(legacyPreview.opts.selectionMode, 'global',
      'legacy contiguous:false preview maps to All Similar')
    assert.equal(legacyPreview.opts.contiguous, false,
      'legacy contiguous:false preview keeps the legacy flag false')
    magicWandTool.onPointerDown!(pointer(2, 1))
    const legacyCommit = committed[committed.length - 1]
    assert.equal(legacyCommit.opts.selectionMode, 'global',
      'legacy contiguous:false click maps to All Similar')
    assert.equal(legacyCommit.opts.contiguous, false,
      'legacy contiguous:false click keeps the legacy flag false')
  } finally {
    magicWandTool.onDeactivate?.()
    engine.magicWand = savedEngine.magicWand
    engine.computeWandMask = savedEngine.computeWandMask
    engine.suggestWandTolerances = savedEngine.suggestWandTolerances
    engine.pokeOverlay = savedEngine.pokeOverlay
    engine.docs = savedEngine.docs
    ;(engine as unknown as { _activeId: string | null })._activeId = savedEngine.activeId
    useEditorStore.setState({
      activeDocId: savedStore.activeDocId,
      activeTool: savedStore.activeTool,
      toolOptions: {
        ...useEditorStore.getState().toolOptions,
        'magic-wand': savedStore.magicWandOptions,
      },
    })
  }
}

// A uniform image selects entirely at tolerance 0, and a 1x1 image
// selects its only pixel.
{
  const steady = () => [10, 20, 30, 255]
  const uniform = makeImage(4, 4, steady)
  const uniformMask = perceptualWandMask(uniform, 0, 0, {
    tolerance: 0, contiguous: false, sampleRadius: 0, edgeDetection: 'none',
  })
  for (const value of uniformMask) assert.equal(value, 255, 'a uniform image selects entirely at tolerance 0')
  const violet = () => [7, 8, 9, 255]
  const single = makeImage(1, 1, violet)
  const singleMask = perceptualWandMask(single, 0, 0, {
    tolerance: 0, contiguous: false, sampleRadius: 0, edgeDetection: 'none',
  })
  assert.equal(singleMask[0], 255, 'a 1x1 image selects its only pixel')
}

console.log('Magic Wand: sampling, split tolerance, guided detail, enclosed-hole background mode and cached Lab analysis passed')
