// Headless validation of PerspectiveCloneTool in
// src/editor/plugins/gimp-perspective-clone.ts — the perspective clone-stroke
// state machine: plane/source-canvas/source-point accessors, the no-plane
// startClone guard, screen-to-plane UV mapping via the plane bounding rect,
// continue/end clone, and the notify-only brush/healing/alignment/correction
// setters. applyClone/getPreviewCanvas need live canvases and are out of scope.
import assert from 'node:assert/strict'
import { PerspectiveCloneTool } from '../src/editor/plugins/gimp-perspective-clone'
import { VanishingPointManager } from '../src/editor/plugins/gimp-vanishing-point'

const vpm = new VanishingPointManager()
const tool = new PerspectiveCloneTool(vpm)

// --- initial state ---
assert.strictEqual(tool.getPlane(), null, 'no plane initially')
assert.strictEqual(tool.getSourcePoint(), null, 'no source point initially')
assert.strictEqual(tool.getSourceCanvas(), null, 'no source canvas initially')
assert.strictEqual(tool.getPreviewCanvas(), null, 'no preview canvas initially')

// --- startClone without a plane is a no-op ---
tool.startClone(10, 10)
assert.strictEqual(tool.getSourcePoint(), null, 'startClone without a plane does nothing')

// --- setPlane/getPlane ---
const plane = vpm.createPlane([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }])
tool.setPlane(plane)
assert.strictEqual(tool.getPlane(), plane, 'plane stored and returned')

// --- setSourcePoint/getSourcePoint (z defaults to 0) ---
tool.setSourcePoint(1, 2)
assert.deepStrictEqual(tool.getSourcePoint(), { x: 1, y: 2, z: 0 }, 'source point uses default z')
tool.setSourcePoint(3, 4, 5)
assert.deepStrictEqual(tool.getSourcePoint(), { x: 3, y: 4, z: 5 }, 'source point keeps explicit z')

// --- startClone maps screen coords to plane UV via the bounding rect ---
tool.startClone(50, 25)
assert.deepStrictEqual(tool.getSourcePoint(), { x: 0.5, y: 0.25, z: 0 }, 'startClone sets the plane-UV source point')
tool.continueClone(75, 75)
assert.deepStrictEqual(tool.getSourcePoint(), { x: 0.5, y: 0.25, z: 0 }, 'continueClone updates current point, not the source')
tool.endClone()

// --- setSourceCanvas/getSourceCanvas ---
const fake = { width: 10, height: 10 } as HTMLCanvasElement
tool.setSourceCanvas(fake)
assert.strictEqual(tool.getSourceCanvas(), fake, 'source canvas stored and returned')

// --- notify-only setters fire the change channel ---
let count = 0
const unsub = tool.subscribe(() => { count++ })
tool.setBrushProperties({ size: 12 })
tool.setHealingMode(true)
tool.setAlignment('surface')
tool.setPerspectiveCorrection(true)
assert.ok(count >= 4, 'brush/healing/alignment/correction setters notify')
tool.setPlane(plane)
assert.ok(count >= 5, 'setPlane notifies')
const before = count
unsub()
tool.setSourcePoint(9, 9)
assert.strictEqual(count, before, 'unsubscribed listener is silent')

console.log('perspective clone tool: plane/source accessors, no-plane startClone guard, screen-to-plane UV mapping, continue/end clone, source canvas and notify-only setters verified.')
