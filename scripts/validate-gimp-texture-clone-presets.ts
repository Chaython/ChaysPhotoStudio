// Headless validation of the texture and perspective-clone preset tables in
// src/editor/plugins/gimp-texture-grain.ts and gimp-perspective-clone.ts.
import assert from 'node:assert/strict'
import { TEXTURE_PRESETS } from '../src/editor/plugins/gimp-texture-grain'
import { PERSPECTIVE_CLONE_PRESETS } from '../src/editor/plugins/gimp-perspective-clone'

// Texture presets: types and option ranges stay inside the documented unions.
assert.strictEqual(Object.keys(TEXTURE_PRESETS).length, 35, 'thirty-five texture presets')
const textureTypes = new Set(['grain','paper','canvas','fabric','wood','stone','metal','watercolor','pastel','chalk','custom'])
const grainTypes = new Set(['gaussian','poisson','uniform','film','kodak','fuji','ilford'])
const paperTypes = new Set(['fine','medium','rough','cold-press','hot-press','handmade','vellum','newsprint'])
const colorModes = new Set(['luminosity','color','multiply','overlay','soft-light','hard-light','color-dodge','color-burn'])
for (const [key, preset] of Object.entries(TEXTURE_PRESETS)) {
  assert.ok(textureTypes.has(preset.type!), key + ' has a valid texture type')
  if (preset.amount !== undefined) assert.ok(preset.amount >= 0 && preset.amount <= 100, key + ' amount is 0-100')
  if (preset.scale !== undefined) assert.ok(preset.scale >= 10 && preset.scale <= 500, key + ' scale is 10-500')
  if (preset.contrast !== undefined) assert.ok(preset.contrast >= 0 && preset.contrast <= 100, key + ' contrast is 0-100')
  if (preset.brightness !== undefined) assert.ok(preset.brightness >= -100 && preset.brightness <= 100, key + ' brightness is -100..100')
  if (preset.grainType !== undefined) assert.ok(grainTypes.has(preset.grainType), key + ' grainType is valid')
  if (preset.paperType !== undefined) assert.ok(paperTypes.has(preset.paperType), key + ' paperType is valid')
  if (preset.colorMode !== undefined) assert.ok(colorModes.has(preset.colorMode), key + ' colorMode is valid')
  if (preset.rotation !== undefined) assert.ok(preset.rotation >= 0 && preset.rotation <= 360, key + ' rotation is 0-360')
  if (preset.anisotropy !== undefined) assert.ok(preset.anisotropy >= 0 && preset.anisotropy <= 100, key + ' anisotropy is 0-100')
}

// Perspective-clone presets: named plans with boolean correction/healing flags.
assert.strictEqual(Object.keys(PERSPECTIVE_CLONE_PRESETS).length, 4, 'four perspective-clone presets')
for (const [key, preset] of Object.entries(PERSPECTIVE_CLONE_PRESETS)) {
  assert.ok(preset.name && preset.description, key + ' has name/description')
  assert.ok(typeof preset.alignment === 'string' && preset.alignment, key + ' has an alignment')
  if (preset.perspectiveCorrection !== undefined) assert.strictEqual(typeof preset.perspectiveCorrection, 'boolean', key + ' perspectiveCorrection is a boolean')
  if (preset.healing !== undefined) assert.strictEqual(typeof preset.healing, 'boolean', key + ' healing is a boolean')
}

// Signature pinning: push-process is a strong film grain; newsprint uses
// the newsprint paper type; the clone presets split plane/free alignment.
assert.strictEqual(TEXTURE_PRESETS['push-process'].amount, 80, 'push-process pushes grain to 80')
assert.strictEqual(TEXTURE_PRESETS['push-process'].scale, 200, 'push-process scales grain to 200')
assert.strictEqual(TEXTURE_PRESETS['newsprint'].paperType, 'newsprint', 'newsprint uses the newsprint paper type')
assert.strictEqual(PERSPECTIVE_CLONE_PRESETS['floor-clone'].alignment, 'plane', 'floor-clone aligns to a plane')
assert.strictEqual(PERSPECTIVE_CLONE_PRESETS['free-clone'].alignment, 'free', 'free-clone aligns freely')
assert.strictEqual(PERSPECTIVE_CLONE_PRESETS['healing-plane'].healing, true, 'healing-plane enables healing')

console.log('gimp-texture-clone-presets: texture option ranges, perspective-clone preset shapes and signature pinning verified.')