// Headless validation of AdjustmentLayerManager in
// src/editor/plugins/gimp-adjustment-layers.ts — the non-destructive
// adjustment/filter stack. Covers the per-layer ORDER (moveLayer), VISIBILITY
// (setLayerVisible/setLayerEnabled/getVisibleLayers) and mutation fixtures
// (opacity clamp, params merge, duplicate, delete, clip) that the parity matrix
// lists as the remaining acceptance evidence. A minimal document/canvas shim
// supplies the createElement('canvas') the manager needs for default masks.
import assert from 'node:assert/strict'
import { AdjustmentLayerManager } from '../src/editor/plugins/gimp-adjustment-layers'

// ---- canvas/document shim (hoisted form: inline-cast assignment targets break
// under --experimental-strip-types when runtime imports exist) ----
const g = globalThis as Record<string, unknown>
const fakeCtx = () => ({ fillRect: () => {}, drawImage: () => {}, clearRect: () => {} })
g.document = {
  createElement: (_tag: string) => {
    const c: Record<string, unknown> = { width: 0, height: 0 }
    c.getContext = () => fakeCtx()
    return c
  },
}

const mgr = new AdjustmentLayerManager()
mgr.setCanvasSize(64, 48)

// --- create: defaults and order insertion ---
const a = mgr.createLayer('levels', 'A')
const b = mgr.createLayer('curves', 'B')
const c = mgr.createLayer('invert', 'C')
assert.strictEqual(a.enabled, true, 'new layer enabled')
assert.strictEqual(a.visible, true, 'new layer visible')
assert.strictEqual(a.opacity, 100, 'new layer opacity 100')
assert.strictEqual(a.blendMode, 'normal', 'new layer blend normal')
assert.strictEqual(a.name, 'A', 'named layer keeps its name')
assert.ok(a.mask, 'new layer gets a default mask')
assert.deepStrictEqual(mgr.getLayers().map(l => l.name), ['A','B','C'], 'creation order is bottom-first')

// --- ORDER: moveLayer repositions within the stack ---
assert.strictEqual(mgr.moveLayer(c.id, 0), true, 'moveLayer returns true')
assert.deepStrictEqual(mgr.getLayers().map(l => l.name), ['C','A','B'], 'move C to front')
assert.strictEqual(mgr.moveLayer(b.id, 99), true, 'move beyond end clamps')
assert.deepStrictEqual(mgr.getLayers().map(l => l.name), ['C','A','B'], 'move beyond end is a no-op at the tail')
assert.strictEqual(mgr.moveLayer(a.id, -5), true, 'move before start clamps')
assert.deepStrictEqual(mgr.getLayers().map(l => l.name), ['A','C','B'], 'move before start lands at index 0')
assert.strictEqual(mgr.moveLayer('nope', 0), false, 'moveLayer on missing id is false')

// --- VISIBILITY: per-layer toggle and the visible projection ---
assert.strictEqual(mgr.setLayerVisible(a.id, false), true, 'setLayerVisible returns true')
assert.strictEqual(mgr.getLayer(a.id)!.visible, false, 'A is hidden')
assert.deepStrictEqual(mgr.getVisibleLayers().map(l => l.name), ['C','B'], 'hidden layer excluded from visible projection')
assert.strictEqual(mgr.setLayerVisible(a.id, true), true, 're-show A')
assert.deepStrictEqual(mgr.getVisibleLayers().map(l => l.name), ['A','C','B'], 'visible again')
assert.strictEqual(mgr.setLayerEnabled(b.id, false), true, 'setLayerEnabled returns true')
assert.deepStrictEqual(mgr.getVisibleLayers().map(l => l.name), ['A','C'], 'disabled layer also excluded')
assert.strictEqual(mgr.setLayerVisible('nope', true), false, 'setLayerVisible on missing id is false')
assert.strictEqual(mgr.setLayerEnabled('nope', true), false, 'setLayerEnabled on missing id is false')

// --- opacity clamp and params merge ---
assert.strictEqual(mgr.setLayerOpacity(a.id, 150), true, 'setLayerOpacity returns true')
assert.strictEqual(mgr.getLayer(a.id)!.opacity, 100, 'opacity clamps to 100')
mgr.setLayerOpacity(a.id, -20)
assert.strictEqual(mgr.getLayer(a.id)!.opacity, 0, 'opacity clamps to 0')
mgr.setLayerOpacity(a.id, 42)
assert.strictEqual(mgr.setLayerParams(a.id, { gamma: 1.4 }), true, 'setLayerParams returns true')
assert.strictEqual(mgr.getLayer(a.id)!.params.gamma, 1.4, 'param merged')
assert.strictEqual(mgr.getLayer(a.id)!.params.channel, 'rgb', 'merge keeps existing levels default (channel)')
assert.strictEqual(mgr.setLayerOpacity('nope', 50), false, 'setLayerOpacity on missing id is false')

// --- clip, duplicate, delete ---
assert.strictEqual(mgr.setLayerClipped(a.id, true), true, 'setLayerClipped returns true')
assert.strictEqual(mgr.getLayer(a.id)!.clipped, true, 'A is clipped')
const dup = mgr.duplicateLayer(c.id)
assert.ok(dup, 'duplicateLayer returns the copy')
assert.strictEqual(dup!.name, 'C copy', 'duplicate name suffix')
assert.strictEqual(dup!.opacity, mgr.getLayer(c.id)!.opacity, 'duplicate copies opacity')
assert.strictEqual(dup!.clipped, mgr.getLayer(c.id)!.clipped, 'duplicate copies clip')
assert.notStrictEqual(dup!.id, c.id, 'duplicate gets a fresh id')
assert.strictEqual(mgr.duplicateLayer('nope'), null, 'duplicateLayer on missing id is null')
const before = mgr.getLayers().length
assert.strictEqual(mgr.deleteLayer(b.id), true, 'deleteLayer returns true')
assert.strictEqual(mgr.getLayers().length, before - 1, 'delete removes one layer')
assert.ok(!mgr.getLayers().some(l => l.name === 'B'), 'B gone from order')
assert.strictEqual(mgr.deleteLayer('nope'), false, 'deleteLayer on missing id is false')

console.log('adjustment layer stack: order (moveLayer clamp), visibility/enabled projection, opacity clamp, params merge, clip, duplicate and delete verified.')
