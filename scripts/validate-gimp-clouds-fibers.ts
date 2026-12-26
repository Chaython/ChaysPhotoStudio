// Headless validation of the clouds/fibers preset tables in
// src/editor/plugins/gimp-clouds-fibers.ts: the preset keys and the option
// ranges stay inside the documented interfaces.
import assert from 'node:assert/strict'
import { CLOUD_PRESETS, FIBER_PRESETS } from '../src/editor/plugins/gimp-clouds-fibers'

const cloudKeys = ['storm-clouds','fair-weather','cirrus','cumulus','stratus','plasma','turbulence','ridged','billow','solid-noise','cellular','worley']
assert.deepStrictEqual(Object.keys(CLOUD_PRESETS).sort(), [...cloudKeys].sort(), 'the cloud preset keys')
const cloudTypes = new Set(['clouds','difference-clouds','solid-noise','plasma','turbulence','ridge','billow','voronoi','cellular','worley'])
for (const [key, preset] of Object.entries(CLOUD_PRESETS)) {
  assert.ok(cloudTypes.has(preset.type!), key + ' has a valid cloud type')
  assert.ok(preset.size! >= 1 && preset.size! <= 100, key + ' size is 1-100')
  assert.ok(preset.detail! >= 1 && preset.detail! <= 10, key + ' detail is 1-10')
  if (preset.contrast !== undefined) assert.ok(preset.contrast >= 0 && preset.contrast <= 100, key + ' contrast is 0-100')
  if (preset.octaves !== undefined) assert.ok(preset.octaves >= 1, key + ' octaves is at least 1')
  if (preset.persistence !== undefined) assert.ok(preset.persistence >= 0 && preset.persistence <= 1, key + ' persistence is 0-1')
  if (preset.lacunarity !== undefined) assert.ok(preset.lacunarity >= 1, key + ' lacunarity is at least 1')
}
assert.strictEqual(CLOUD_PRESETS['ridged']!.ridged, true, 'the ridged preset flags ridged')
assert.strictEqual(CLOUD_PRESETS['billow']!.billow, true, 'the billow preset flags billow')

const fiberKeys = ['fine-hair','fur','grass','brushed-metal','brushed-vertical','scratches','crosshatch','fabric-weave','carbon-fiber']
assert.deepStrictEqual(Object.keys(FIBER_PRESETS).sort(), [...fiberKeys].sort(), 'the fiber preset keys')
const fiberTypes = new Set(['fibers','woven','brushed','scratches','hair','fur','grass','lines','grid','crosshatch'])
for (const [key, preset] of Object.entries(FIBER_PRESETS)) {
  assert.ok(fiberTypes.has(preset.type!), key + ' has a valid fiber type')
  assert.ok(preset.length! >= 1 && preset.length! <= 1000, key + ' length is 1-1000')
  assert.ok(preset.width! >= 0.1 && preset.width! <= 10, key + ' width is 0.1-10')
  assert.ok(preset.density! >= 1 && preset.density! <= 1000, key + ' density is 1-1000')
  assert.match(preset.color!, /^#[0-9a-f]{6}$/i, key + ' color is a hex triplet')
  assert.match(preset.backgroundColor!, /^#[0-9a-f]{6}$/i, key + ' background is a hex triplet')
}

// Signature pinning: storm-clouds is the big-contrast preset; cirrus stays
// fine; fine-hair is the longest hair; brushed-metal runs 500px.
assert.strictEqual(CLOUD_PRESETS['storm-clouds'].contrast, 80, 'storm-clouds carries contrast 80')
assert.strictEqual(CLOUD_PRESETS['storm-clouds'].octaves, 6, 'storm-clouds stacks 6 octaves')
assert.strictEqual(CLOUD_PRESETS['cirrus'].size, 20, 'cirrus stays fine at size 20')
assert.strictEqual(FIBER_PRESETS['fine-hair'].length, 200, 'fine-hair strands run 200px')
assert.strictEqual(FIBER_PRESETS['fine-hair'].type, 'hair', 'fine-hair is a hair type')
assert.strictEqual(FIBER_PRESETS['brushed-metal'].length, 500, 'brushed-metal runs 500px')

console.log('gimp-clouds-fibers: cloud/fiber preset keys, option ranges and signature pinning verified.')