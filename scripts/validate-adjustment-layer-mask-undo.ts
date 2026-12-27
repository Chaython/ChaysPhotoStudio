// Headless validation of AdjustmentLayerManager mask-property setters and their
// undo/redo coverage in src/editor/plugins/gimp-adjustment-layers.ts — extends the
// layer-level undo (validate-adjustment-layer-undo.ts) to mask density/feather/invert.
// The history snapshot copies mask scalars (not the canvas), so mask pixel content is
// intentionally not reverted. A minimal document/canvas shim supplies the
// createElement('canvas') the manager needs for default masks.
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
const a = mgr.createLayer('levels', 'A')
const maskOf = () => mgr.getLayer(a.id)!.mask!

// --- default mask ---
assert.ok(a.mask, 'layer has a default mask')
assert.strictEqual(maskOf().density, 100, 'default mask density')
assert.strictEqual(maskOf().feather, 0, 'default mask feather')
assert.strictEqual(maskOf().invert, false, 'default mask not inverted')

// --- setters + clamping ---
assert.strictEqual(mgr.setMaskDensity(a.id, 50), true, 'setMaskDensity succeeds')
assert.strictEqual(maskOf().density, 50, 'density updated')
assert.strictEqual(mgr.setMaskDensity(a.id, 150), true, 'density clamps high')
assert.strictEqual(maskOf().density, 100, 'density clamped to 100')
assert.strictEqual(mgr.setMaskDensity(a.id, -10), true, 'density clamps low')
assert.strictEqual(maskOf().density, 0, 'density clamped to 0')
assert.strictEqual(mgr.setMaskFeather(a.id, 12), true, 'setMaskFeather succeeds')
assert.strictEqual(maskOf().feather, 12, 'feather updated')
assert.strictEqual(mgr.setMaskFeather(a.id, -5), true, 'feather clamps negative')
assert.strictEqual(maskOf().feather, 0, 'feather clamped to 0')
assert.strictEqual(mgr.setMaskInvert(a.id, true), true, 'setMaskInvert succeeds')
assert.strictEqual(maskOf().invert, true, 'invert toggled')

// --- guards ---
assert.strictEqual(mgr.setMaskDensity('nope', 50), false, 'missing layer is false')
assert.strictEqual(mgr.setMaskFeather('nope', 5), false, 'missing layer feather is false')
assert.strictEqual(mgr.setMaskInvert('nope', true), false, 'missing layer invert is false')

// --- undo/redo reverts a mask property edit ---
assert.strictEqual(mgr.setMaskDensity(a.id, 30), true, 'set density 30')
assert.strictEqual(maskOf().density, 30, 'density is 30')
assert.strictEqual(mgr.undo(), true, 'undo mask density edit')
assert.strictEqual(maskOf().density, 0, 'undo reverts density to the prior value')
assert.strictEqual(mgr.redo(), true, 'redo mask density edit')
assert.strictEqual(maskOf().density, 30, 'redo re-applies density 30')

// --- undo of an invert edit ---
assert.strictEqual(mgr.setMaskInvert(a.id, false), true, 'invert back to false')
assert.strictEqual(maskOf().invert, false, 'invert is false')
assert.strictEqual(mgr.undo(), true, 'undo invert edit')
assert.strictEqual(maskOf().invert, true, 'undo reverts invert to true')

console.log('adjustment layer mask undo: density/feather/invert setters with clamping, guards, and undo/redo reversion verified.')