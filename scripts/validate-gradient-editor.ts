// Headless validation of GradientEditor in
// src/editor/plugins/gimp-gradient-editor.ts — the editable-gradient machinery
// behind parity line 178 (the preset table is covered separately by
// validate-gimp-gradient-pattern-presets.ts): stop add/update/move/remove over the
// segment model, reverse, the undo/redo history, JSON export/import round trip,
// noise clamping and the type/angle/color-space setters. Pure state, headless.
import assert from 'node:assert/strict'
import { GradientEditor } from '../src/editor/plugins/gimp-gradient-editor'

// --- initial state + stop editing ---
const e1 = new GradientEditor()
assert.strictEqual(e1.getGradient().segments.length, 1, 'default gradient has one segment')
assert.strictEqual(e1.canUndo(), false, 'nothing to undo initially')
assert.strictEqual(e1.canRedo(), false, 'nothing to redo initially')
assert.strictEqual(e1.addStop(0.5, '#ff0000'), 1, 'addStop appends past the single segment')
assert.strictEqual(e1.getGradient().segments.length, 2, 'addStop grew the segment count')
assert.strictEqual(e1.canUndo(), true, 'addStop is undoable')
assert.strictEqual(e1.updateStop(0, { color: '#123456' }), true, 'updateStop succeeds')
assert.strictEqual(e1.getGradient().segments[0]!.leftStop.color, '#123456', 'stop color updated')
assert.strictEqual(e1.updateStop(9, { color: '#000000' }), false, 'updateStop out of range is false')
assert.strictEqual(e1.moveStop(0, 0.3), true, 'moveStop of the first stop is allowed')
assert.strictEqual(e1.getGradient().segments[0]!.leftStop.position, 0.3, 'first stop moved')
assert.strictEqual(e1.moveStop(0, 1.5), false, 'first stop cannot move past its right stop')
assert.strictEqual(e1.removeStop(0), true, 'removeStop merges segments')
assert.strictEqual(e1.getGradient().segments.length, 1, 'one segment remains')
assert.strictEqual(e1.removeStop(0), false, 'cannot remove the last segment stop')

// --- reverse mirrors stops ---
const e2 = new GradientEditor()
e2.reverse()
assert.strictEqual(e2.getGradient().segments[0]!.leftStop.color, '#ffffff', 'reverse swaps left to white')
assert.strictEqual(e2.getGradient().segments[0]!.rightStop.color, '#000000', 'reverse swaps right to black')

// --- undo/redo history ---
const e3 = new GradientEditor()
e3.addStop(0.5, '#ff0000')
assert.strictEqual(e3.canUndo(), true, 'undo available after a mutation')
assert.strictEqual(e3.canRedo(), false, 'no redo yet')
assert.strictEqual(e3.undo(), true, 'undo succeeds')
assert.strictEqual(e3.getGradient().segments.length, 1, 'undo restores the initial gradient')
assert.strictEqual(e3.canRedo(), true, 'redo available after undo')
assert.strictEqual(e3.redo(), true, 'redo succeeds')
assert.strictEqual(e3.getGradient().segments.length, 2, 'redo reapplies the mutation')
assert.strictEqual(e3.undo(), true, 'undo again')
assert.strictEqual(e3.undo(), false, 'undo at the start of history is false')

// --- JSON export/import round trip ---
const e4 = new GradientEditor()
e4.addStop(0.5, '#ff0000')
const json = e4.exportJSON()
const e5 = new GradientEditor()
assert.strictEqual(e5.importJSON(json), true, 'importJSON accepts the export')
assert.strictEqual(e5.getGradient().segments.length, e4.getGradient().segments.length, 'imported segment count matches')
assert.strictEqual(e5.getGradient().type, e4.getGradient().type, 'imported type matches')
assert.strictEqual(e5.importJSON('{not json'), false, 'importJSON rejects bad json')

// --- noise clamping + type/angle/color-space setters ---
const e6 = new GradientEditor()
e6.addNoise(50, 30)
assert.strictEqual(e6.getGradient().noise, 50, 'noise stored')
assert.strictEqual(e6.getGradient().roughness, 30, 'roughness stored')
e6.addNoise(200, -5)
assert.strictEqual(e6.getGradient().noise, 100, 'noise clamps to 100')
assert.strictEqual(e6.getGradient().roughness, 0, 'roughness clamps to 0')
e6.setType('radial')
assert.strictEqual(e6.getGradient().type, 'radial', 'type setter')
e6.setAngle(45)
assert.strictEqual(e6.getGradient().angle, 45, 'angle setter')
e6.setColorSpace('rgb')
assert.strictEqual(e6.getGradient().colorSpace, 'rgb', 'color-space setter')

// --- subscribe/notify ---
const e7 = new GradientEditor()
let count = 0
const unsub = e7.subscribe(() => { count++ })
e7.addStop(0.5, '#00ff00')
assert.ok(count > 0, 'addStop notifies')
const before = count
unsub()
e7.addStop(0.7, '#0000ff')
assert.strictEqual(count, before, 'unsubscribed listener is silent')

console.log('gradient editor: stop add/update/move/remove, reverse, undo/redo history, JSON round trip, noise clamping, type/angle/color-space setters and notify verified.')
