// Headless validation of the brush-preset registry in
// src/editor/plugins/brush-presets.ts. save()/notify() are try/catch guarded
// (localStorage quota / SSR store), so the add/activate/remove lifecycle runs
// headlessly with a mock canvas (addBrushPreset calls canvas.toDataURL).
import assert from 'node:assert/strict'
import { list, getById, getActiveId, setActive, removePreset, addBrushPreset, onChange } from '../src/editor/plugins/brush-presets'

{
  const mockCanvas = { toDataURL: () => 'data:image/png;base64,AAA', width: 64, height: 64 } as never
  let notified = 0
  const off = onChange(() => { notified++ })

  // addBrushPreset stores under a gbr- id, activates it, and notifies.
  const preset = addBrushPreset({ name: 'Test Brush', spacing: 15, width: 64, height: 64, canvas: mockCanvas } as never)
  assert.strictEqual(preset.name, 'Test Brush', 'preset name')
  assert.strictEqual(preset.spacing, 15, 'spacing passes through')
  assert.ok(preset.id.startsWith('gbr-'), 'id is gbr- prefixed')
  assert.strictEqual(getActiveId(), preset.id, 'new preset becomes active')
  assert.strictEqual(notified, 1, 'listener fired on add')

  assert.strictEqual(getById(preset.id)?.name, 'Test Brush', 'getById finds it')
  assert.ok(list().some(b => b.id === preset.id), 'list includes it')

  // setActive(null) clears the active id.
  setActive(null)
  assert.strictEqual(getActiveId(), null, 'setActive null clears')

  // removePreset drops it and clears active when it was active.
  removePreset(preset.id)
  assert.strictEqual(getById(preset.id), null, 'removed preset is gone')
  assert.strictEqual(getActiveId(), null, 'active cleared on remove')
  assert.ok(!list().some(b => b.id === preset.id), 'list excludes removed')

  off()
}

console.log('brush-presets: add/activate/getById/list/remove lifecycle and active-id tracking verified.')