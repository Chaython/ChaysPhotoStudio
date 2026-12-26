// Headless validation of the gradient-preset registry in
// src/editor/plugins/gradient-presets.ts. persist()/notify() are try/catch
// guarded (localStorage quota / SSR store), so the full add/remove lifecycle runs
// headlessly. addGradient ids use Date.now()+random, so assert by structure.
import assert from 'node:assert/strict'
import { getVersion, list, getById, addGradient, removeGradient, gradientMapParams, onChange, importGimpGradientFile } from '../src/editor/plugins/gradient-presets'

{
  let notified = 0
  const off = onChange(() => { notified++ })
  const v0 = getVersion()

  // addGradient stores a copy of the stops under a grad- id and bumps the version.
  const preset = addGradient({ name: 'Test Grad', stops: [{ pos: 0, r: 0, g: 0, b: 0, a: 1 }, { pos: 1, r: 1, g: 1, b: 1, a: 1 }] })
  assert.strictEqual(preset.name, 'Test Grad', 'preset name')
  assert.strictEqual(preset.stops.length, 2, 'stops copied')
  assert.ok(preset.id.startsWith('grad-'), 'id is grad- prefixed')
  assert.strictEqual(getVersion(), v0 + 1, 'version bumps on add')
  assert.strictEqual(notified, 1, 'listener fired on add')

  // getById / list see it; gradientMapParams maps a present gradient.
  assert.strictEqual(getById(preset.id)?.name, 'Test Grad', 'getById finds it')
  assert.ok(list().some(g => g.id === preset.id), 'list includes it')
  const params = gradientMapParams(preset.id)
  assert.ok(params && Array.isArray(params.stops) && params.stops.length === 2, 'gradientMapParams returns stops')
  assert.strictEqual(gradientMapParams('nope'), null, 'gradientMapParams null for missing')

  // removeGradient drops it and bumps the version again.
  removeGradient(preset.id)
  assert.strictEqual(getVersion(), v0 + 2, 'version bumps on remove')
  assert.strictEqual(getById(preset.id), null, 'removed preset is gone')
  assert.ok(!list().some(g => g.id === preset.id), 'list excludes removed')

  off()
}

// The file-picker import needs a document; headlessly it rejects.
await assert.rejects(() => importGimpGradientFile(), /document is not defined/, 'the file picker needs a browser document')

console.log('gradient-presets: add/getById/list/gradientMapParams/remove lifecycle, version bump and the document-guarded file-picker import verified.')