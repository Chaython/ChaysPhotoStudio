// Headless validation of the export persona/preset managers in
// src/editor/plugins/gimp-export-personas.ts — synchronous CRUD only (the
// async exportFiles/applyPreset paths need File/canvas and are out of scope):
// built-in loading, category filters, custom add/update/delete with built-in
// protection, duplicate copy semantics, preset create/delete, and notify.
// Pure in-memory Map state, fully headless.
import assert from 'node:assert/strict'
import {
  ExportPersonaManager, ExportPresetManager, BUILT_IN_EXPORT_PERSONAS,
  type ExportPersona, type ExportPreset,
} from '../src/editor/plugins/gimp-export-personas'

// ---------- ExportPersonaManager ----------
const pm = new ExportPersonaManager()
assert.ok(pm.getPersona('web-standard'), 'built-in persona resolves by id')
assert.strictEqual(pm.getPersona('nope'), undefined, 'unknown persona is undefined')
assert.strictEqual(pm.getAllPersonas().length, BUILT_IN_EXPORT_PERSONAS.length, 'built-ins loaded')

const web = pm.getPersonasByCategory('web')
assert.ok(web.length >= 3 && web.every(p => p.category === 'web'), 'web category filter')
assert.ok(pm.getPersonasByCategory('social').every(p => p.category === 'social'), 'social category filter')
const builtinCustom = BUILT_IN_EXPORT_PERSONAS.filter(p => p.category === 'custom').length
assert.strictEqual(pm.getPersonasByCategory('custom').length, builtinCustom, 'custom category matches built-ins initially')

const base = BUILT_IN_EXPORT_PERSONAS[0]!
const custom: ExportPersona = { ...base, id: 'custom-persona', name: 'Custom', category: 'custom' }
pm.addCustomPersona(custom)
assert.strictEqual(pm.getPersona('custom-persona')?.name, 'Custom', 'custom persona resolves')
assert.strictEqual(pm.getAllPersonas().length, BUILT_IN_EXPORT_PERSONAS.length + 1, 'custom persona counted')
assert.strictEqual(pm.getPersonasByCategory('custom').length, builtinCustom + 1, 'custom category gains the new persona')
assert.throws(() => pm.addCustomPersona({ ...base, id: 'custom-persona' }), /already exists/, 'duplicate persona id throws')
assert.throws(() => pm.addCustomPersona({ ...base, id: 'web-standard', name: 'x' }), /already exists/, 'built-in id collision throws')

assert.strictEqual(pm.updatePersona('custom-persona', { name: 'Renamed' }), true, 'updatePersona succeeds')
assert.strictEqual(pm.getPersona('custom-persona')?.name, 'Renamed', 'update applied')
assert.strictEqual(pm.updatePersona('nope', { name: 'x' }), false, 'updatePersona on missing is false')

assert.strictEqual(pm.deleteCustomPersona('web-standard'), false, 'built-in persona cannot be deleted')
assert.strictEqual(pm.deleteCustomPersona('custom-persona'), true, 'custom persona deleted')
assert.strictEqual(pm.getPersona('custom-persona'), undefined, 'deleted custom persona gone')
assert.strictEqual(pm.deleteCustomPersona('nope'), false, 'deleting a missing persona is false')

const dup = pm.duplicatePersona('web-standard', 'Standard Copy')
assert.ok(dup && dup.id !== 'web-standard', 'duplicate persona gets a new id')
assert.strictEqual(dup?.name, 'Standard Copy', 'duplicate carries the new name')
assert.strictEqual(pm.getAllPersonas().length, BUILT_IN_EXPORT_PERSONAS.length + 1, 'duplicate lands in the custom store')
assert.strictEqual(pm.duplicatePersona('nope', 'x'), null, 'duplicate of missing is null')

// ---------- ExportPresetManager ----------
const rm = new ExportPresetManager()
assert.ok(rm.getPreset('web-bundle'), 'built-in preset resolves')
assert.strictEqual(rm.getPreset('nope'), undefined, 'unknown preset is undefined')
assert.ok(rm.getAllPresets().length >= 6, 'built-in presets loaded')
const preset: ExportPreset = { id: 'custom-preset', name: 'Custom Bundle', description: 'test', personas: ['web-standard'] }
rm.createPreset(preset)
assert.strictEqual(rm.getPreset('custom-preset')?.name, 'Custom Bundle', 'created preset resolves')
assert.throws(() => rm.createPreset({ ...preset, name: 'dup' }), /already exists/, 'duplicate preset id throws')
assert.strictEqual(rm.deletePreset('custom-preset'), true, 'deletePreset removes')
assert.strictEqual(rm.getPreset('custom-preset'), undefined, 'deleted preset gone')
assert.strictEqual(rm.deletePreset('nope'), false, 'deleting a missing preset is false')

// ---------- subscribe/notify ----------
let pCount = 0
const unsub = pm.subscribe(() => { pCount++ })
pm.addCustomPersona({ ...base, id: 'notify-test', name: 'N' })
assert.ok(pCount > 0, 'addCustomPersona notifies')
const before = pCount
unsub()
pm.deleteCustomPersona('notify-test')
assert.strictEqual(pCount, before, 'unsubscribed listener is silent')

console.log('export persona/preset managers: built-in loading, category filters, custom add/update/delete with built-in protection, duplicate copy, preset create/delete and notify verified.')
