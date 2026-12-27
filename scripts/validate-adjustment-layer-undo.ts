// Headless validation of AdjustmentLayerManager undo/redo in
// src/editor/plugins/gimp-adjustment-layers.ts — the per-channel undo acceptance
// for parity line 216. The history stack snapshots layer order + metadata on each
// mutator; undo/redo rebuild the stack. A minimal document/canvas shim supplies
// the createElement('canvas') the manager needs for default masks.
import assert from 'node:assert/strict'
import { AdjustmentLayerManager } from '../src/editor/plugins/gimp-adjustment-layers'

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

// --- initial: nothing to undo/redo ---
assert.strictEqual(mgr.canUndo(), false, 'nothing to undo initially')
assert.strictEqual(mgr.canRedo(), false, 'nothing to redo initially')
assert.strictEqual(mgr.undo(), false, 'undo on empty history is false')
assert.strictEqual(mgr.redo(), false, 'redo on empty history is false')

// --- create + undo/redo back to empty ---
const a = mgr.createLayer('levels', 'A')
assert.strictEqual(mgr.canUndo(), true, 'create is undoable')
assert.strictEqual(mgr.getLayers().length, 1, 'one layer after create')
assert.strictEqual(mgr.undo(), true, 'undo create')
assert.strictEqual(mgr.getLayers().length, 0, 'undo restores the empty stack')
assert.strictEqual(mgr.canRedo(), true, 'redo available after undo')
assert.strictEqual(mgr.redo(), true, 'redo create')
assert.strictEqual(mgr.getLayers().length, 1, 'redo restores the layer')
assert.strictEqual(mgr.getLayers()[0]!.name, 'A', 'redone layer keeps its name')

// --- property mutation undo/redo ---
mgr.setLayerOpacity(a.id, 40)
assert.strictEqual(mgr.getLayer(a.id)!.opacity, 40, 'opacity applied')
assert.strictEqual(mgr.undo(), true, 'undo opacity')
assert.strictEqual(mgr.getLayer(a.id)!.opacity, 100, 'opacity restored to default')
mgr.redo()
assert.strictEqual(mgr.getLayer(a.id)!.opacity, 40, 'opacity redone')

// --- moveLayer undo restores order ---
const b = mgr.createLayer('curves', 'B')
mgr.moveLayer(b.id, 0)
assert.deepStrictEqual(mgr.getLayers().map(l => l.name), ['B', 'A'], 'move B to front')
assert.strictEqual(mgr.undo(), true, 'undo move')
assert.deepStrictEqual(mgr.getLayers().map(l => l.name), ['A', 'B'], 'order restored')

// --- deleteLayer undo restores the layer ---
mgr.deleteLayer(b.id)
assert.strictEqual(mgr.getLayers().length, 1, 'one layer after delete')
assert.strictEqual(mgr.undo(), true, 'undo delete')
assert.strictEqual(mgr.getLayers().length, 2, 'delete undone, both layers back')
assert.ok(mgr.getLayer(b.id), 'deleted layer restored')

// --- duplicate records exactly one history entry ---
const beforeDup = mgr.getLayers().length
const dup = mgr.duplicateLayer(a.id)
assert.ok(dup, 'duplicate created')
assert.strictEqual(mgr.getLayers().length, beforeDup + 1, 'duplicate adds exactly one layer')
assert.strictEqual(mgr.undo(), true, 'undo duplicate')
assert.strictEqual(mgr.getLayers().length, beforeDup, 'undo duplicate removes exactly one layer')

// --- a new mutation truncates the redo tail ---
mgr.redo()
mgr.setLayerEnabled(a.id, false)
assert.strictEqual(mgr.getLayer(a.id)!.enabled, false, 'enable applied')
assert.strictEqual(mgr.canRedo(), false, 'new mutation clears the redo tail')

console.log('adjustment layer undo/redo: create/move/delete/duplicate/property undo-redo, redo-tail truncation and empty-history guards verified.')
