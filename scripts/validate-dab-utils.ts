// Headless validation of two pure dab helpers in src/editor/tools/dab-utils.ts:
// pressureFlow (pen-pressure -> flow ramp) and sourcePointFor (clone-stamp
// source-point mapping with scale/rotation/mirror). The rest of the module
// (blurredCopy, frequencyHeal, growDisk) needs a canvas, so this covers the
// pure math surface.
import assert from 'node:assert/strict'
import { pressureFlow, sourcePointFor } from '../src/editor/tools/dab-utils'

function near(a: { x: number; y: number }, x: number, y: number, eps = 1e-9): boolean {
  return Math.abs(a.x - x) < eps && Math.abs(a.y - y) < eps
}

// pressureFlow: mouse/touch keeps full flow; pen scales flow by pressure.
assert.strictEqual(pressureFlow(0.5, false, 80), 80, 'a non-pen pointer keeps full flow')
assert.strictEqual(pressureFlow(0, true, 100), 35, 'pen at zero pressure gives 35% flow')
assert.strictEqual(pressureFlow(1, true, 100), 100, 'pen at full pressure gives full flow')
assert.ok(Math.abs(pressureFlow(0.5, true, 100) - 67.5) < 1e-9, 'pen at half pressure gives 67.5% flow')
assert.strictEqual(pressureFlow(2, true, 100), 100, 'pressure above 1 clamps to full flow')
assert.strictEqual(pressureFlow(-1, true, 100), 35, 'negative pressure clamps to the 35% floor')

// sourcePointFor: identity offset, scale, mirror, and 90-degree rotation.
assert.ok(near(sourcePointFor(10, 20, 5, 5, 100, 200, 0, false, 1), 105, 215), 'identity maps the offset from the reference')
assert.ok(near(sourcePointFor(10, 20, 5, 5, 0, 0, 0, false, 2), 2.5, 7.5), 'scale 2 halves the offset')
assert.ok(near(sourcePointFor(10, 20, 5, 5, 0, 0, 0, true, 1), -5, 15), 'mirroring negates dx')
assert.ok(near(sourcePointFor(10, 20, 5, 5, 0, 0, Math.PI / 2, false, 1), 15, -5), 'a 90-degree rotation swaps and negates')

console.log('dab utils: pressureFlow ramp and sourcePointFor scale/rotate/mirror verified.')
