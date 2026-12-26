// Headless validation of the gradient and pattern preset tables in
// src/editor/plugins/gimp-gradient-editor.ts and
// src/editor/plugins/gimp-pattern-maker.ts: the preset keys and the option
// ranges stay inside the documented interfaces.
import assert from 'node:assert/strict'
import { GRADIENT_PRESETS } from '../src/editor/plugins/gimp-gradient-editor'
import { PATTERN_PRESETS } from '../src/editor/plugins/gimp-pattern-maker'

const gradientKeys = ['black-white','rainbow','fire','ocean','sunset','metallic','gold','transparent-fade']
assert.deepStrictEqual(Object.keys(GRADIENT_PRESETS).sort(), [...gradientKeys].sort(), 'the gradient preset keys')
const segmentTypes = new Set(['linear','curved','sine','increasing','decreasing'])
const colorings = new Set(['rgb','hsv','hsl','lab','oklab'])
const gradientTypes = new Set(['linear','radial','angular','reflected','diamond','conical','spiral','square'])
for (const [key, gradient] of Object.entries(GRADIENT_PRESETS)) {
  assert.ok(typeof gradient.id === 'string' && gradient.id, key + ' has an id')
  assert.ok(typeof gradient.name === 'string' && gradient.name, key + ' has a name')
  assert.ok(gradientTypes.has(gradient.type), key + ' has a valid gradient type')
  assert.ok(gradient.segments.length >= 1, key + ' has at least one segment')
  for (const segment of gradient.segments) {
    assert.ok(segmentTypes.has(segment.type), key + ' segment type is valid')
    assert.ok(colorings.has(segment.coloring), key + ' segment coloring is valid')
    assert.ok(segment.leftStop.position >= 0 && segment.leftStop.position <= 1, key + ' left stop position is 0-1')
    assert.ok(segment.rightStop.position >= 0 && segment.rightStop.position <= 1, key + ' right stop position is 0-1')
    assert.ok(segment.leftStop.opacity >= 0 && segment.leftStop.opacity <= 100, key + ' left stop opacity is 0-100')
    assert.match(segment.leftStop.color, /^#[0-9a-f]{6}$/i, key + ' left stop color is a hex triplet')
    assert.match(segment.rightStop.color, /^#[0-9a-f]{6}$/i, key + ' right stop color is a hex triplet')
  }
}

const patternKeys = ['grid','grid-spaced','brick','brick-spaced','hex','hex-spaced','diamond','diamond-spaced','scatter','scatter-rotated','mirror-h','mirror-v','mirror-quad','kaleidoscope-4','kaleidoscope-6','kaleidoscope-8','kaleidoscope-12','spiral','spiral-tight','wave','fractal','fractal-deep']
assert.deepStrictEqual(Object.keys(PATTERN_PRESETS).sort(), [...patternKeys].sort(), 'the pattern preset keys')
const patternTypes = new Set(['grid','brick','hex','diamond','random','scatter','mirror','kaleidoscope','spiral','wave','fractal','custom'])
const symmetries = new Set(['none','horizontal','vertical','quad','radial','kaleidoscope'])
for (const [key, preset] of Object.entries(PATTERN_PRESETS)) {
  assert.ok(patternTypes.has(preset.type!), key + ' has a valid pattern type')
  if (preset.spacingX !== undefined) assert.ok(preset.spacingX >= 0, key + ' spacingX is non-negative')
  if (preset.spacingY !== undefined) assert.ok(preset.spacingY >= 0, key + ' spacingY is non-negative')
  if (preset.jitterX !== undefined) assert.ok(preset.jitterX >= 0, key + ' jitterX is non-negative')
  if (preset.jitterY !== undefined) assert.ok(preset.jitterY >= 0, key + ' jitterY is non-negative')
  if (preset.variation !== undefined) assert.ok(preset.variation >= 0 && preset.variation <= 100, key + ' variation is 0-100')
  if (preset.rotation !== undefined) assert.ok(preset.rotation >= 0 && preset.rotation <= 360, key + ' rotation is 0-360')
  if (preset.symmetry !== undefined) assert.ok(symmetries.has(preset.symmetry), key + ' symmetry is valid')
  if (preset.symmetryOrder !== undefined) assert.ok(preset.symmetryOrder >= 2, key + ' symmetryOrder is at least 2')
  if (preset.depth !== undefined) assert.ok(preset.depth >= 1, key + ' depth is at least 1')
  if (preset.scaleFactor !== undefined) assert.ok(preset.scaleFactor > 0 && preset.scaleFactor <= 1, key + ' scaleFactor is 0-1')
}

// Signature pinning: the black-white gradient is a linear oklab ramp from
// #000000; grid patterns are unspaced and brick-spaced uses 5px spacing.
const bw = GRADIENT_PRESETS['black-white']
assert.strictEqual(bw.id, 'bw', 'the black-white gradient keeps id bw')
assert.strictEqual(bw.type, 'linear', 'the black-white gradient is linear')
assert.strictEqual(bw.colorSpace, 'oklab', 'the black-white gradient blends in oklab')
assert.strictEqual(bw.segments[0].leftStop.color, '#000000', 'the black-white ramp starts at #000000')
assert.strictEqual(PATTERN_PRESETS['grid'].spacingX, 0, 'the grid pattern is unspaced')
assert.strictEqual(PATTERN_PRESETS['brick-spaced'].spacingY, 5, 'brick-spaced uses 5px spacing')

console.log('gimp-gradient-pattern-presets: gradient segments, pattern option ranges and signature pinning verified.')