// Headless validation of the clone source slots in
// src/editor/tools/clone-stamp.ts: the preset export shape, the slot list,
// the clamped slot clear and the import rejection paths all run without an
// engine (window.dispatchEvent is guarded).
import assert from 'node:assert/strict'
import { exportCloneSourcePreset, getCloneSourceSlots, clearCloneSourceSlot, importCloneSourcePreset, cloneStampTool } from '../src/editor/tools/clone-stamp'

// The preset export is a well-formed zphoto-clone-source document.
const preset = exportCloneSourcePreset('test')
assert.strictEqual(preset.format, 'zphoto-clone-source', 'the preset format')
assert.strictEqual(preset.version, 1, 'the preset version')
assert.strictEqual(preset.name, 'test', 'the preset name')
assert.strictEqual(preset.slots.length, 5, 'five source slots')
assert.ok(preset.slots.every(s => s.point === null && s.sourcePng === null), 'no slot has a source headlessly')

// The slot list mirrors the preset: five slots, one active, none with a source.
const slots = getCloneSourceSlots()
assert.strictEqual(slots.length, 5, 'five slot infos')
assert.strictEqual(slots.filter(s => s.active).length, 1, 'exactly one active slot')
assert.ok(slots.every(s => !s.hasSource && s.point === null), 'no slot has a source headlessly')

// Clearing a slot clamps the index and is a no-op headlessly.
clearCloneSourceSlot(-3)
clearCloneSourceSlot(99)

// The import rejects malformed presets and refuses without a document.
await assert.rejects(importCloneSourcePreset(null), /Invalid Clone Source preset/)
await assert.rejects(importCloneSourcePreset({ format: 'wrong' }), /Unsupported Clone Source preset/)
await assert.rejects(importCloneSourcePreset({ format: 'zphoto-clone-source', version: 1, slots: [] }), /Open a document before loading Clone Source presets/)

assert.strictEqual(cloneStampTool.id, 'clone-stamp', 'the tool id')
assert.strictEqual(cloneStampTool.requiresLayer, true, 'requires a layer')
assert.strictEqual(cloneStampTool.cursor, 'none', 'the cursor')

console.log('clone-stamp: preset export shape, slot list, clamped clear and import rejections verified.')