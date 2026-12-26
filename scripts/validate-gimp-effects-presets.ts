// Headless validation of the GIMP effect preset tables in
// src/editor/plugins/gimp-expressionist.ts, gimp-lighting-effects.ts and
// gimp-lens-flare.ts: the preset keys and the option ranges stay inside the
// documented interfaces.
import assert from 'node:assert/strict'
import { EXPRESSIONIST_PRESETS } from '../src/editor/plugins/gimp-expressionist'
import { LIGHT_PRESETS, MATERIAL_PRESETS } from '../src/editor/plugins/gimp-lighting-effects'
import { LENS_FLARE_PRESETS } from '../src/editor/plugins/gimp-lens-flare'

const hex = /^#[0-9a-f]{6}$/i
// Expressionist brushes: media settings stay inside their documented ranges.
assert.strictEqual(Object.keys(EXPRESSIONIST_PRESETS).length, 17, 'seventeen expressionist brushes')
const brushTypes = new Set(['oil','watercolor','charcoal','pastel','pencil','acrylic','ink','airbrush','marker','crayon'])
const textures = new Set(['none','fine','medium','coarse','canvas','watercolor'])
for (const [key, brush] of Object.entries(EXPRESSIONIST_PRESETS)) {
  assert.ok(brush.name, key + ' has a name')
  assert.ok(brushTypes.has(brush.type), key + ' has a valid brush type')
  const s = brush.settings
  assert.ok(s.size > 0 && s.aspectRatio > 0 && s.spacing >= 0, key + ' geometry is valid')
  assert.ok(s.pigmentDensity >= 0 && s.pigmentDensity <= 1, key + ' pigmentDensity is 0-1')
  assert.ok(s.binderStrength >= 0 && s.binderStrength <= 1, key + ' binderStrength is 0-1')
  assert.ok(s.waterContent >= 0 && s.waterContent <= 1, key + ' waterContent is 0-1')
  assert.ok(s.bristleCount >= 1, key + ' bristleCount is at least 1')
  assert.ok(s.bristleLength >= 0 && s.bristleLength <= 1, key + ' bristleLength is 0-1')
  assert.ok(s.bristleStiffness >= 0 && s.bristleStiffness <= 1, key + ' bristleStiffness is 0-1')
  assert.ok(textures.has(s.canvasTexture), key + ' canvasTexture is valid')
  assert.ok(s.textureDepth >= 0 && s.textureDepth <= 1, key + ' textureDepth is 0-1')
  assert.ok(s.colorJitter >= 0 && s.colorJitter <= 1, key + ' colorJitter is 0-1')
  assert.ok(s.smudgeLength >= 0, key + ' smudgeLength is non-negative')
}

// Light presets: every preset is a non-empty list of well-formed sources.
assert.strictEqual(Object.keys(LIGHT_PRESETS).length, 6, 'six light presets')
const lightTypes = new Set(['point','directional','spot','area','ambient','hemisphere'])
for (const [key, lights] of Object.entries(LIGHT_PRESETS)) {
  assert.ok(lights.length >= 1, key + ' has at least one light')
  for (const light of lights) {
    assert.ok(light.id, key + ' light has an id')
    assert.ok(lightTypes.has(light.type), key + ' light type is valid')
    assert.ok(Number.isFinite(light.position.x) && Number.isFinite(light.position.y) && Number.isFinite(light.position.z), key + ' light position is finite')
    assert.match(light.color, hex, key + ' light color is a hex triplet')
    assert.ok(light.intensity >= 0 && light.intensity <= 100, key + ' light intensity is 0-100')
    assert.ok(light.penumbra >= 0 && light.penumbra <= 1, key + ' light penumbra is 0-1')
    assert.ok(Number.isFinite(light.attenuation.constant) && Number.isFinite(light.attenuation.linear) && Number.isFinite(light.attenuation.quadratic), key + ' attenuation is finite')
    assert.strictEqual(typeof light.castShadow, 'boolean', key + ' castShadow is a boolean')
  }
}

// Material presets: PBR-style fields stay inside their documented ranges.
assert.strictEqual(Object.keys(MATERIAL_PRESETS).length, 11, 'eleven material presets')
for (const [key, material] of Object.entries(MATERIAL_PRESETS)) {
  for (const field of ['diffuse', 'specular', 'ambient', 'emissive', 'sheen'] as const) {
    assert.match(material[field], hex, key + ' ' + field + ' is a hex triplet')
  }
  assert.ok(material.shininess >= 0 && material.shininess <= 1000, key + ' shininess is 0-1000')
  assert.ok(material.roughness >= 0 && material.roughness <= 1, key + ' roughness is 0-1')
  assert.ok(material.metallic >= 0 && material.metallic <= 1, key + ' metallic is 0-1')
  assert.ok(material.opacity >= 0 && material.opacity <= 1, key + ' opacity is 0-1')
  assert.ok(material.refractiveIndex >= 1, key + ' refractiveIndex is at least 1')
  assert.ok(material.clearcoat >= 0 && material.clearcoat <= 1, key + ' clearcoat is 0-1')
  assert.ok(material.transmission >= 0 && material.transmission <= 1, key + ' transmission is 0-1')
}

// Lens flare presets: elements stay inside the flare-axis and opacity ranges.
assert.strictEqual(Object.keys(LENS_FLARE_PRESETS).length, 8, 'eight lens flare presets')
const flareTypes = new Set(['ring','disk','polygon','star','streak','glow','ring-sequence','anamorphic'])
for (const [key, preset] of Object.entries(LENS_FLARE_PRESETS)) {
  assert.ok(preset.name, key + ' has a name')
  assert.ok(preset.apertureBlades >= 0, key + ' aperture blade count is non-negative')
  if (preset.lensType === 'anamorphic') assert.strictEqual(preset.apertureBlades, 0, key + ' anamorphic apertures have no blades')
  else assert.ok(preset.apertureBlades >= 3, key + ' round apertures have at least three blades')
  assert.ok(preset.elements.length >= 1, key + ' has at least one element')
  for (const element of preset.elements) {
    assert.ok(flareTypes.has(element.type), key + ' element type is valid')
    assert.ok(element.position >= 0 && element.position <= 1, key + ' element position is 0-1')
    assert.ok(element.size > 0, key + ' element size is positive')
    assert.match(element.color, hex, key + ' element color is a hex triplet')
    assert.ok(element.opacity >= 0 && element.opacity <= 1, key + ' element opacity is 0-1')
    assert.ok(element.scale > 0, key + ' element scale is positive')
  }
}

// Signature pinning: oil-thick is a 40px oil brush; the studio rig opens
// with a spot key; the default material is shininess 30 / non-metallic;
// the 50mm prime flare uses an 8-blade aperture.
const oil = EXPRESSIONIST_PRESETS['oil-thick']
assert.strictEqual(oil.name, 'Oil Paint - Thick', 'oil-thick keeps its name')
assert.strictEqual(oil.type, 'oil', 'oil-thick is an oil brush')
assert.strictEqual(oil.settings.size, 40, 'oil-thick brushes at 40px')
const studio = LIGHT_PRESETS['studio-three-point']
assert.strictEqual(studio[0].id, 'key', 'the studio rig opens with the key light')
assert.strictEqual(studio[0].type, 'spot', 'the key light is a spot')
assert.strictEqual(MATERIAL_PRESETS['default'].shininess, 30, 'the default material is shininess 30')
assert.strictEqual(MATERIAL_PRESETS['default'].metallic, 0, 'the default material is non-metallic')
const prime = LENS_FLARE_PRESETS['50mm-prime']
assert.strictEqual(prime.lensType, 'prime', 'the 50mm preset is a prime lens')
assert.strictEqual(prime.apertureBlades, 8, 'the 50mm flare uses 8 blades')

console.log('gimp-effects-presets: expressionist brushes, light sources, materials, lens flare elements and signature pinning verified.')