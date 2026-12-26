// Headless validation of the workspace, neural-filter and measurement preset
// tables in src/editor/plugins/gimp-workspace.ts, gimp-neural-filters.ts and
// gimp-measurement-tools.ts.
import assert from 'node:assert/strict'
import { WORKSPACE_PRESETS } from '../src/editor/plugins/gimp-workspace'
import { NEURAL_FILTERS } from '../src/editor/plugins/gimp-neural-filters'
import { MEASUREMENT_PRESETS } from '../src/editor/plugins/gimp-measurement-tools'

// Workspaces: panel groups and the toolbox layout stay well-formed.
assert.strictEqual(Object.keys(WORKSPACE_PRESETS).length, 6, 'six workspaces')
const groupTypes = new Set(['tabbed','stacked','accordion'])
for (const [key, workspace] of Object.entries(WORKSPACE_PRESETS)) {
  assert.strictEqual(workspace.id, key, key + ' keeps its key as the id')
  assert.ok(workspace.name && workspace.description && workspace.icon, key + ' has name/description/icon')
  for (const side of ['left','right','top','bottom'] as const) {
    assert.ok(Array.isArray(workspace.panels[side]), key + ' panels.' + side + ' is an array')
    for (const group of workspace.panels[side]) {
      assert.ok(group.id, key + ' panel group has an id')
      assert.ok(groupTypes.has(group.type), key + ' panel group type is valid')
      assert.ok(group.panels.every(p => typeof p === 'string' && p), key + ' panel group panels are strings')
      assert.ok(group.activeTab >= 0, key + ' activeTab is non-negative')
      assert.strictEqual(typeof group.collapsed, 'boolean', key + ' collapsed is a boolean')
    }
  }
  assert.ok(['rail','grid'].includes(workspace.toolbox.mode), key + ' toolbox mode is valid')
  assert.ok(workspace.toolbox.columns >= 1 && workspace.toolbox.rows >= 1, key + ' toolbox grid is at least 1x1')
  assert.ok(Array.isArray(workspace.toolbox.sections), key + ' toolbox sections are an array')
  assert.ok(workspace.toolOptions && workspace.shortcuts && workspace.menus && workspace.theme, key + ' has toolOptions/shortcuts/menus/theme')
  assert.ok(Array.isArray(workspace.docks), key + ' docks are an array')
}

// Neural filters: shapes, parameters and requirements stay well-formed.
assert.strictEqual(Object.keys(NEURAL_FILTERS).length, 21, 'twenty-one neural filters')
const categories = new Set(['portrait','landscape','creative','restoration','utility'])
const paramTypes = new Set(['slider','number','select','toggle','color','image'])
const computes = new Set(['low','medium','high'])
for (const [key, filter] of Object.entries(NEURAL_FILTERS)) {
  assert.strictEqual(filter.id, key, key + ' keeps its key as the id')
  assert.ok(filter.name && filter.description, key + ' has name/description')
  assert.ok(categories.has(filter.category), key + ' has a valid category')
  assert.ok(filter.modelUrl, key + ' has a model url')
  assert.ok(filter.inputShape.length >= 2 && filter.outputShape.length >= 2, key + ' shapes have at least two axes')
  assert.ok(filter.inputShape.every(n => n === null || typeof n === 'number'), key + ' input shape axes are number|null')
  assert.ok(filter.parameters.length >= 0, key + ' parameters are an array')
  for (const param of filter.parameters) {
    assert.ok(param.key && param.label, key + ' parameter has key/label')
    assert.ok(paramTypes.has(param.type), key + ' parameter type is valid')
    if (param.type === 'slider' && param.min !== undefined && param.max !== undefined) {
      assert.ok(param.min <= param.max, key + ' slider min <= max')
      assert.ok(param.step! > 0, key + ' slider step is positive')
    }
  }
  assert.strictEqual(typeof filter.requirements.webgpu, 'boolean', key + ' webgpu is a boolean')
  assert.ok(filter.requirements.memory >= 0, key + ' memory is non-negative')
  assert.ok(computes.has(filter.requirements.compute), key + ' compute level is valid')
  assert.ok(filter.tags.every(t => typeof t === 'string' && t), key + ' tags are strings')
}

// Measurement presets: units, dpi and decimals stay inside their ranges.
assert.strictEqual(Object.keys(MEASUREMENT_PRESETS).length, 5, 'five measurement presets')
const units = new Set(['mm','cm','in','px'])
for (const [key, preset] of Object.entries(MEASUREMENT_PRESETS)) {
  assert.ok(units.has(preset.unit!), key + ' has a valid unit')
  assert.ok(preset.dpi! > 0, key + ' dpi is positive')
  assert.ok(Number.isInteger(preset.decimals!) && preset.decimals! >= 0 && preset.decimals! <= 6, key + ' decimals is 0-6')
}

// Signature pinning: essentials keeps its bolt icon; smart-portrait is a
// portrait-category 512px model; print measures in mm at 300dpi and web
// in px at 72dpi.
const essentials = WORKSPACE_PRESETS.essentials
assert.strictEqual(essentials.id, 'essentials', 'the essentials workspace keeps its id')
assert.strictEqual(essentials.name, 'Essentials', 'the essentials workspace keeps its name')
assert.strictEqual(essentials.icon, '⚡', 'the essentials workspace keeps its bolt icon')
const portrait = NEURAL_FILTERS['smart-portrait']
assert.strictEqual(portrait.category, 'portrait', 'smart-portrait is a portrait filter')
assert.deepStrictEqual(portrait.inputShape, [1, 3, 512, 512], 'smart-portrait takes 512px inputs')
assert.strictEqual(MEASUREMENT_PRESETS['print'].unit, 'mm', 'print measures in millimetres')
assert.strictEqual(MEASUREMENT_PRESETS['print'].dpi, 300, 'print measures at 300dpi')
assert.strictEqual(MEASUREMENT_PRESETS['web'].unit, 'px', 'web measures in pixels')
assert.strictEqual(MEASUREMENT_PRESETS['web'].dpi, 72, 'web measures at 72dpi')

// The workspace registry holds six layouts; graphic_design keeps its
// underscore key and photography is the photo-editing layout.
assert.strictEqual(Object.keys(WORKSPACE_PRESETS).length, 6, 'six workspace layouts')
assert.ok(WORKSPACE_PRESETS.graphic_design, 'graphic_design keeps its underscore key')
assert.strictEqual(WORKSPACE_PRESETS.photography.name, 'Photography', 'photography keeps its name')

console.log('gimp-workspace-neural-measure: workspace panels/toolbox, neural filter shapes/params/requirements, measurement units and signature pinning verified.')